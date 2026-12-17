import type { Readable, Writable } from 'node:stream';
import { z } from 'zod';

export const DEFAULT_COMMAND_TIMEOUT_MS = 60_000;
const MAX_TIMER_MS = 2_147_483_647;

/** Carries whole protocol messages to Chrome and back. */
export interface CdpTransport {
  send(message: string): void;
  /** Called once per message, then `onClose` once when the channel is gone. */
  listen(onMessage: (message: string) => void, onClose: (error?: Error) => void): void;
  close(): void;
}

/**
 * The channel of `--remote-debugging-pipe`: JSON messages, each followed by a zero byte,
 * written to Chrome's fd 3 and read from its fd 4.
 */
export class PipeTransport implements CdpTransport {
  readonly #input: Writable;
  readonly #output: Readable;
  #pending: Buffer[] = [];
  #closed = false;

  constructor(input: Writable, output: Readable) {
    this.#input = input;
    this.#output = output;
    // A closed pipe is reported through the output stream; this keeps a write after
    // Chrome has gone from crashing the process.
    this.#input.on('error', () => undefined);
  }

  send(message: string): void {
    if (this.#closed) return;
    this.#input.write(`${message}\0`);
  }

  listen(onMessage: (message: string) => void, onClose: (error?: Error) => void): void {
    let closed = false;
    const finish = (error?: Error) => {
      if (closed) return;
      closed = true;
      onClose(error);
    };
    this.#output.on('data', (chunk: Buffer) => {
      // Split on bytes, not characters: a zero byte never occurs inside a UTF-8 sequence,
      // but a chunk may end in the middle of one.
      let start = 0;
      for (let end = chunk.indexOf(0); end !== -1; end = chunk.indexOf(0, start)) {
        this.#pending.push(chunk.subarray(start, end));
        const message = Buffer.concat(this.#pending).toString('utf8');
        this.#pending = [];
        start = end + 1;
        onMessage(message);
      }
      if (start < chunk.length) this.#pending.push(chunk.subarray(start));
    });
    this.#output.on('error', (error) => {
      finish(error);
    });
    this.#output.on('close', () => {
      finish();
    });
    this.#output.on('end', () => {
      finish();
    });
  }

  close(): void {
    if (this.#closed) return;
    this.#closed = true;
    this.#input.end();
  }
}

export class CdpError extends Error {
  readonly method: string;
  readonly code: number | undefined;

  constructor(method: string, message: string, code?: number, options?: ErrorOptions) {
    super(`CDP ${method}: ${message}`, options);
    this.name = 'CdpError';
    this.method = method;
    this.code = code;
  }
}

const IncomingMessage = z.union([
  z.object({
    id: z.number().int(),
    sessionId: z.string().optional(),
    result: z.unknown().optional(),
    error: z
      .object({ code: z.number(), message: z.string(), data: z.string().optional() })
      .optional(),
  }),
  z.object({
    method: z.string(),
    sessionId: z.string().optional(),
    params: z.unknown().optional(),
  }),
]);

type EventListener = (params: unknown, sessionId: string | undefined) => void;

interface PendingCommand {
  method: string;
  sessionId: string | undefined;
  resolve: (result: unknown) => void;
  reject: (error: Error) => void;
  timer: NodeJS.Timeout | undefined;
}

export interface CdpConnectionOptions {
  /** How long one command may take before it fails. */
  timeoutMs?: number | undefined;
}

export interface CommandOptions {
  sessionId?: string | undefined;
  timeoutMs?: number | undefined;
}

/** Commands and events of the Chrome DevTools Protocol over one transport. */
export class CdpConnection {
  readonly #transport: CdpTransport;
  readonly #timeoutMs: number;
  readonly #pending = new Map<number, PendingCommand>();
  readonly #listeners = new Map<string, Set<EventListener>>();
  #nextId = 1;
  #closeReason: Error | undefined;
  readonly closed: Promise<Error | undefined>;

  constructor(transport: CdpTransport, options: CdpConnectionOptions = {}) {
    this.#transport = transport;
    this.#timeoutMs = options.timeoutMs ?? DEFAULT_COMMAND_TIMEOUT_MS;
    let markClosed: (reason: Error | undefined) => void = () => undefined;
    this.closed = new Promise((resolve) => {
      markClosed = resolve;
    });
    transport.listen(
      (message) => {
        this.#receive(message);
      },
      (error) => {
        this.#shutDown(
          new Error('Chrome closed the DevTools connection', error ? { cause: error } : {}),
        );
        markClosed(error);
      },
    );
  }

  /**
   * Sends a command and checks its result against `schema`: Chrome is a separate program,
   * and a changed protocol must fail here rather than deep in the render.
   */
  send<T>(
    method: string,
    params: object,
    schema: z.ZodType<T>,
    options: CommandOptions = {},
  ): Promise<T> {
    if (this.#closeReason) {
      return Promise.reject(new CdpError(method, this.#closeReason.message));
    }
    const id = this.#nextId;
    this.#nextId += 1;
    const timeoutMs = options.timeoutMs ?? this.#timeoutMs;
    return new Promise<unknown>((resolve, reject) => {
      // Node fires a timer longer than 2^31 - 1 ms at once, so an endless wait has none.
      const timer = Number.isFinite(timeoutMs)
        ? setTimeout(
            () => {
              this.#pending.delete(id);
              reject(new CdpError(method, `no answer within ${String(timeoutMs)} ms`));
            },
            Math.min(timeoutMs, MAX_TIMER_MS),
          )
        : undefined;
      this.#pending.set(id, { method, sessionId: options.sessionId, resolve, reject, timer });
      this.#transport.send(
        JSON.stringify({
          id,
          method,
          params,
          ...(options.sessionId === undefined ? {} : { sessionId: options.sessionId }),
        }),
      );
    }).then((result) => {
      const parsed = schema.safeParse(result);
      if (!parsed.success) {
        throw new CdpError(method, `unexpected result: ${z.prettifyError(parsed.error)}`);
      }
      return parsed.data;
    });
  }

  /** Fails the commands still waiting for an answer from one session, e.g. a closing tab. */
  cancelSession(sessionId: string, reason: string): void {
    for (const [id, pending] of this.#pending) {
      if (pending.sessionId !== sessionId) continue;
      this.#pending.delete(id);
      clearTimeout(pending.timer);
      pending.reject(new CdpError(pending.method, reason));
    }
  }

  /** Calls `listener` for each `method` event until the returned function is called. */
  on(method: string, listener: EventListener): () => void {
    let listeners = this.#listeners.get(method);
    if (!listeners) {
      listeners = new Set();
      this.#listeners.set(method, listeners);
    }
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  }

  close(): void {
    this.#shutDown(new Error('The DevTools connection was closed'));
    this.#transport.close();
  }

  #receive(raw: string): void {
    let json: unknown;
    try {
      json = JSON.parse(raw);
    } catch {
      this.#fail(new Error(`Chrome sent a message that is not JSON: ${raw.slice(0, 200)}`));
      return;
    }
    const parsed = IncomingMessage.safeParse(json);
    if (!parsed.success) {
      this.#fail(new Error(`Chrome sent an unknown message: ${raw.slice(0, 200)}`));
      return;
    }
    const message = parsed.data;
    if ('id' in message) {
      const pending = this.#pending.get(message.id);
      if (!pending) return;
      this.#pending.delete(message.id);
      clearTimeout(pending.timer);
      if (message.error) {
        const { code, message: text, data } = message.error;
        pending.reject(new CdpError(pending.method, data ? `${text} (${data})` : text, code));
      } else {
        pending.resolve(message.result ?? {});
      }
      return;
    }
    const listeners = this.#listeners.get(message.method);
    if (!listeners) return;
    for (const listener of [...listeners]) listener(message.params, message.sessionId);
  }

  // A message that cannot be read breaks the protocol for every waiting command.
  #fail(error: Error): void {
    this.#shutDown(error);
    this.#transport.close();
  }

  #shutDown(reason: Error): void {
    if (this.#closeReason) return;
    this.#closeReason = reason;
    for (const pending of this.#pending.values()) {
      clearTimeout(pending.timer);
      pending.reject(new CdpError(pending.method, reason.message, undefined, { cause: reason }));
    }
    this.#pending.clear();
    this.#listeners.clear();
  }
}

/** Schema for commands whose result is not used. */
export const NoResult = z.unknown();
