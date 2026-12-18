import { statfsSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { Duplex, Readable } from 'node:stream';
import { finished } from 'node:stream/promises';
import { z } from 'zod';
import { startProcess, type ExitStatus, type RunningProcess } from '../process.ts';
import { CdpConnection, NoResult, PipeTransport } from './cdp.ts';
import { resolveBrowser, type ResolveBrowserOptions } from './install.ts';
import { openPage, type Page, type PageSize } from './page.ts';

export interface LaunchBrowserOptions extends ResolveBrowserOptions {
  /** Chrome's sandbox. Turn it off only where it cannot work, e.g. as root in a container. */
  sandbox?: boolean | undefined;
  /** More Chrome flags, added after kadra's own. */
  args?: readonly string[] | undefined;
  /** How long one DevTools command may take. Default: 60 s. */
  commandTimeoutMs?: number | undefined;
}

export interface Browser {
  /** Chrome's product string, e.g. `HeadlessChrome/159.0.8154.107`. */
  readonly version: string;
  newPage(size: PageSize): Promise<Page>;
  /** Closes Chrome and deletes its temporary profile. Safe to call more than once. */
  close(): Promise<void>;
}

const STARTUP_TIMEOUT_MS = 30_000;
const EXIT_GRACE_MS = 5_000;
const STDERR_TAIL_BYTES = 8_192;

const Version = z.object({ product: z.string() });

/**
 * Docker gives a container 64 MB of /dev/shm, where Chrome keeps the shared memory of its
 * tabs; large frames then crash them. Below this size, Chrome uses its temp folder instead.
 */
const MIN_SHARED_MEMORY_BYTES = 512 * 1024 * 1024;

export interface ChromeArgsOptions extends Pick<LaunchBrowserOptions, 'sandbox' | 'args'> {
  /** Size of /dev/shm on Linux; `null` when there is none. Unused on other systems. */
  sharedMemoryBytes?: number | null | undefined;
}

/** The flags kadra starts Chrome with. */
export function chromeArgs(
  profileDir: string,
  { sandbox = true, args = [], sharedMemoryBytes }: ChromeArgsOptions = {},
): string[] {
  return [
    '--remote-debugging-pipe',
    `--user-data-dir=${profileDir}`,
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-background-networking',
    '--disable-component-update',
    '--disable-default-apps',
    '--disable-extensions',
    '--disable-sync',
    // A tab that renders frames is never in front; Chrome must not slow it down.
    '--disable-background-timer-throttling',
    '--disable-backgrounding-occluded-windows',
    '--disable-renderer-backgrounding',
    // The same pixels on every machine: fixed color space and hinting, WebGL in software.
    '--force-color-profile=srgb',
    '--font-render-hinting=none',
    '--use-angle=swiftshader',
    '--enable-unsafe-swiftshader',
    '--hide-scrollbars',
    '--mute-audio',
    ...(sharedMemoryBytes === null ||
    (sharedMemoryBytes !== undefined && sharedMemoryBytes < MIN_SHARED_MEMORY_BYTES)
      ? ['--disable-dev-shm-usage']
      : []),
    ...(sandbox ? [] : ['--no-sandbox']),
    ...args,
  ];
}

/** The size of /dev/shm on Linux, `null` if there is none, `undefined` on other systems. */
export function sharedMemorySize(): number | null | undefined {
  if (process.platform !== 'linux') return undefined;
  try {
    const { blocks, bsize } = statfsSync('/dev/shm');
    return blocks * bsize;
  } catch {
    return null;
  }
}

/** Starts Chrome Headless Shell with a fresh temporary profile. */
export function launchBrowser(options: LaunchBrowserOptions = {}): Promise<Browser> {
  return launchChrome(options);
}

/** {@link launchBrowser} with the process details that tests check. */
export async function launchChrome(options: LaunchBrowserOptions = {}): Promise<ChromeBrowser> {
  const executablePath = resolveBrowser(options);
  const profileDir = await mkdtemp(path.join(tmpdir(), 'kadra-chrome-'));
  let chrome: RunningProcess | undefined;
  try {
    const args = chromeArgs(profileDir, { ...options, sharedMemoryBytes: sharedMemorySize() });
    chrome = await startProcess(executablePath, args, {
      stdio: ['ignore', 'ignore', 'pipe', 'pipe', 'pipe'],
    });
    const stderrStream = streamAt(chrome, 2, Readable);
    const stderr = keepTail(stderrStream);
    const connection = new CdpConnection(
      new PipeTransport(streamAt(chrome, 3, Duplex), streamAt(chrome, 4, Duplex)),
      { timeoutMs: options.commandTimeoutMs },
    );
    let product: string;
    try {
      ({ product } = await connection.send('Browser.getVersion', {}, Version, {
        timeoutMs: STARTUP_TIMEOUT_MS,
      }));
    } catch (error) {
      // A dying Chrome closes its pipe before Node sees the exit; wait for both to name the cause.
      if (await settlesWithin(chrome.exited, EXIT_GRACE_MS)) {
        await settlesWithin(finished(stderrStream), EXIT_GRACE_MS);
        const status = describeExit(await chrome.exited);
        throw new Error(`Chrome exited while starting (${status})${stderr()}`, { cause: error });
      }
      throw new Error(`Chrome did not start${stderr()}`, { cause: error });
    }
    return new ChromeBrowser(chrome, connection, profileDir, product);
  } catch (error) {
    await chrome?.stop(EXIT_GRACE_MS);
    await removeProfile(profileDir);
    throw error;
  }
}

export class ChromeBrowser implements Browser {
  readonly version: string;
  readonly pid: number;
  readonly profileDir: string;
  readonly #chrome: RunningProcess;
  readonly #connection: CdpConnection;
  #closing: Promise<void> | undefined;

  constructor(
    chrome: RunningProcess,
    connection: CdpConnection,
    profileDir: string,
    version: string,
  ) {
    this.#chrome = chrome;
    this.#connection = connection;
    this.pid = chrome.pid;
    this.profileDir = profileDir;
    this.version = version;
  }

  newPage(size: PageSize): Promise<Page> {
    if (this.#closing) return Promise.reject(new Error('Browser is closed'));
    return openPage(this.#connection, size);
  }

  close(): Promise<void> {
    this.#closing ??= this.#shutDown();
    return this.#closing;
  }

  async #shutDown(): Promise<void> {
    try {
      if (!this.#chrome.hasExited) {
        // Browser.close lets Chrome end cleanly; it may drop the connection before answering.
        await this.#connection
          .send('Browser.close', {}, NoResult, { timeoutMs: EXIT_GRACE_MS })
          .catch(() => undefined);
        if (!(await settlesWithin(this.#chrome.exited, EXIT_GRACE_MS))) {
          await this.#chrome.stop(EXIT_GRACE_MS);
        }
      }
    } finally {
      this.#connection.close();
      await removeProfile(this.profileDir);
    }
  }
}

function streamAt<T>(
  chrome: RunningProcess,
  fd: number,
  type: abstract new (...args: never[]) => T,
): T {
  const stream: unknown = chrome.stdio[fd];
  if (!(stream instanceof type)) throw new Error(`Chrome has no pipe on fd ${String(fd)}`);
  return stream;
}

/** Reads the stream so Chrome never blocks on it, and keeps its end for error messages. */
function keepTail(stream: Readable): () => string {
  let tail = Buffer.alloc(0);
  stream.on('data', (chunk: Buffer) => {
    tail = Buffer.concat([tail, chunk]);
    if (tail.length > STDERR_TAIL_BYTES) tail = tail.subarray(tail.length - STDERR_TAIL_BYTES);
  });
  return () => {
    const text = tail.toString('utf8').trim();
    return text ? `:\n${text}` : '';
  };
}

function describeExit({ code, signal }: ExitStatus): string {
  return signal ? `signal ${signal}` : `exit code ${String(code)}`;
}

/** Whether `promise` settles, either way, within `ms`. */
async function settlesWithin(promise: Promise<unknown>, ms: number): Promise<boolean> {
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<false>((resolve) => {
    timer = setTimeout(resolve, ms, false);
  });
  try {
    return await Promise.race([promise.then(settled, settled), timeout]);
  } finally {
    clearTimeout(timer);
  }
}

const settled = (): true => true;

// Chrome may still be writing to the profile for a moment after its process has exited.
async function removeProfile(dir: string): Promise<void> {
  await rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
}
