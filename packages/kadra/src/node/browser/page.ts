import { z } from 'zod';
import { NoResult, type CdpConnection } from './cdp.ts';

export interface PageSize {
  width: number;
  height: number;
}

export interface ScreenshotOptions {
  /** Transparent where the page has no background; otherwise the page is on white. */
  alpha?: boolean | undefined;
  /** Default: `'png'`. JPEG is lossy and has no alpha. */
  format?: 'png' | 'jpeg' | undefined;
  /** JPEG quality, 0 to 100. Default: 90. */
  quality?: number | undefined;
  /** Compress faster and less, for frames that are decoded again at once. */
  fast?: boolean | undefined;
}

/** One tab, sized to one frame. */
export interface Page {
  /** Changes the page size, e.g. to a composition's once it is known. */
  setSize(size: PageSize): Promise<void>;
  /** Replaces the document and resolves once it has loaded. */
  setContent(html: string): Promise<void>;
  /** Opens `url` and resolves once it has loaded. */
  goto(url: string): Promise<void>;
  /** Runs `expression` in the page, awaits it, and returns the result as JSON data. */
  evaluate(expression: string, options?: EvaluateOptions): Promise<unknown>;
  /** The whole page as a PNG, or a JPEG if asked, of exactly the page size. */
  screenshot(options?: ScreenshotOptions): Promise<Buffer>;
  close(): Promise<void>;
}

export interface EvaluateOptions {
  /** How long to wait for the result. Default: the browser's command timeout. */
  timeoutMs?: number | undefined;
}

const LOAD_TIMEOUT_MS = 30_000;

const TargetCreated = z.object({ targetId: z.string() });
const Attached = z.object({ sessionId: z.string() });
const FrameTree = z.object({ frameTree: z.object({ frame: z.object({ id: z.string() }) }) });
const Navigated = z.object({ loaderId: z.string().optional(), errorText: z.string().optional() });
const Evaluated = z.object({
  result: z.object({ value: z.unknown().optional() }),
  exceptionDetails: z
    .object({
      text: z.string(),
      exception: z.object({ description: z.string().optional() }).optional(),
    })
    .optional(),
});
const Captured = z.object({ data: z.string() });

export function assertPageSize({ width, height }: PageSize): void {
  for (const [name, value] of [
    ['width', width],
    ['height', height],
  ] as const) {
    if (!Number.isInteger(value) || value <= 0) {
      throw new RangeError(`Page ${name} must be a positive integer, got ${String(value)}`);
    }
  }
}

export async function openPage(connection: CdpConnection, size: PageSize): Promise<Page> {
  assertPageSize(size);
  const { targetId } = await connection.send(
    'Target.createTarget',
    { url: 'about:blank' },
    TargetCreated,
  );
  const { sessionId } = await connection.send(
    'Target.attachToTarget',
    { targetId, flatten: true },
    Attached,
  );
  const page = new ChromePage(connection, targetId, sessionId);
  await page.init(size);
  return page;
}

class ChromePage implements Page {
  readonly #connection: CdpConnection;
  readonly #targetId: string;
  readonly #sessionId: string;
  #transparent = false;
  #closed = false;

  constructor(connection: CdpConnection, targetId: string, sessionId: string) {
    this.#connection = connection;
    this.#targetId = targetId;
    this.#sessionId = sessionId;
  }

  async init(size: PageSize): Promise<void> {
    await this.#send('Page.enable', {});
    await this.setSize(size);
  }

  async setSize(size: PageSize): Promise<void> {
    assertPageSize(size);
    await this.#send('Emulation.setDeviceMetricsOverride', {
      width: size.width,
      height: size.height,
      deviceScaleFactor: 1,
      mobile: false,
    });
  }

  async setContent(html: string): Promise<void> {
    const { frameTree } = await this.#send('Page.getFrameTree', {}, FrameTree);
    await this.#send('Page.setDocumentContent', { frameId: frameTree.frame.id, html });
    await this.evaluate(
      `document.readyState === 'complete' || new Promise((resolve) => addEventListener('load', resolve, { once: true }))`,
    );
  }

  async goto(url: string): Promise<void> {
    let stopListening: () => void = () => undefined;
    let timer: NodeJS.Timeout | undefined;
    // Listen before navigating: the load event may arrive before Page.navigate returns.
    const loaded = new Promise<void>((resolve, reject) => {
      timer = setTimeout(() => {
        reject(new Error(`${url} did not load within ${String(LOAD_TIMEOUT_MS)} ms`));
      }, LOAD_TIMEOUT_MS);
      stopListening = this.#connection.on('Page.loadEventFired', (_params, sessionId) => {
        if (sessionId === this.#sessionId) resolve();
      });
    });
    try {
      const { loaderId, errorText } = await this.#send('Page.navigate', { url }, Navigated);
      if (errorText) throw new Error(`Could not open ${url}: ${errorText}`);
      // Without a loader Chrome stayed in the same document, so no load event follows.
      if (loaderId === undefined) return;
      await loaded;
    } finally {
      clearTimeout(timer);
      stopListening();
    }
  }

  async evaluate(expression: string, options: EvaluateOptions = {}): Promise<unknown> {
    const { result, exceptionDetails } = await this.#send(
      'Runtime.evaluate',
      { expression, returnByValue: true, awaitPromise: true },
      Evaluated,
      options.timeoutMs,
    );
    if (exceptionDetails) {
      throw new Error(
        `Script failed in the page: ${exceptionDetails.exception?.description ?? exceptionDetails.text}`,
      );
    }
    return result.value;
  }

  async screenshot(options: ScreenshotOptions = {}): Promise<Buffer> {
    const transparent = options.alpha === true;
    if (transparent !== this.#transparent) {
      await this.#send(
        'Emulation.setDefaultBackgroundColorOverride',
        transparent ? { color: { r: 0, g: 0, b: 0, a: 0 } } : {},
      );
      this.#transparent = transparent;
    }
    const format = options.format ?? 'png';
    const { data } = await this.#send(
      'Page.captureScreenshot',
      {
        format,
        ...(format === 'jpeg' ? { quality: options.quality ?? 90 } : {}),
        ...(options.fast === true ? { optimizeForSpeed: true } : {}),
        fromSurface: true,
        captureBeyondViewport: false,
      },
      Captured,
    );
    return Buffer.from(data, 'base64');
  }

  async close(): Promise<void> {
    if (this.#closed) return;
    this.#closed = true;
    // A frame waiting on a hold would otherwise keep its caller waiting until it times out.
    this.#connection.cancelSession(this.#sessionId, 'the page was closed');
    await this.#connection.send('Target.closeTarget', { targetId: this.#targetId }, NoResult);
  }

  #send(method: string, params: object): Promise<unknown>;
  #send<T>(method: string, params: object, schema: z.ZodType<T>, timeoutMs?: number): Promise<T>;
  #send(
    method: string,
    params: object,
    schema: z.ZodType = NoResult,
    timeoutMs?: number,
  ): Promise<unknown> {
    if (this.#closed) return Promise.reject(new Error(`Page is closed (${method})`));
    return this.#connection.send(method, params, schema, {
      sessionId: this.#sessionId,
      timeoutMs,
    });
  }
}
