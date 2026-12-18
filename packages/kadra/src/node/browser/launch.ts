import { statfsSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { createServer, type Server } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { Duplex, Readable } from 'node:stream';
import { finished } from 'node:stream/promises';
import { z } from 'zod';
import { startProcess, type ExitStatus, type RunningProcess } from '../process.ts';
import { CdpConnection, NoResult, PipeTransport } from './cdp.ts';
import { resolveBrowser, type ResolveBrowserOptions } from './install.ts';
import { openPage, type Page, type PageProxy, type PageSize } from './page.ts';

export interface LaunchBrowserOptions extends ResolveBrowserOptions {
  /** Chrome's sandbox. Turn it off only where it cannot work, e.g. as root in a container. */
  sandbox?: boolean | undefined;
  /** More Chrome flags, added after kadra's own. */
  args?: readonly string[] | undefined;
  /** How long one DevTools command may take. Default: 60 s. */
  commandTimeoutMs?: number | undefined;
  /**
   * What pages may reach. `'all'` (the default): anything the machine can. `'local'`: a
   * render page reaches only the kadra server of its own site; the internet, the local
   * network, cloud metadata addresses, DNS and the other ports of this machine fail to
   * load. Use it when scenes or props come from people you do not trust.
   */
  network?: NetworkAccess | undefined;
}

export type NetworkAccess = 'all' | 'local';

export interface NewPageOptions {
  /**
   * With `network: 'local'`, the one origin the page may load from, on 127.0.0.1, e.g.
   * a site's server; without it the page reaches no network at all.
   */
  origin?: string | undefined;
}

export interface Browser {
  /** Chrome's product string, e.g. `HeadlessChrome/159.0.8154.107`. */
  readonly version: string;
  newPage(size: PageSize, options?: NewPageOptions): Promise<Page>;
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
  /** With `network: 'local'`: a port on 127.0.0.1 that drops every connection. */
  blockingProxyPort?: number | undefined;
}

/** The flags kadra starts Chrome with. */
export function chromeArgs(
  profileDir: string,
  { sandbox = true, args = [], sharedMemoryBytes, blockingProxyPort }: ChromeArgsOptions = {},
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
    ...(blockingProxyPort === undefined ? [] : localNetworkArgs(blockingProxyPort)),
    ...(sandbox ? [] : ['--no-sandbox']),
    ...args,
  ];
}

/**
 * Every connection, whatever the protocol, goes to a proxy that drops it. A page that may
 * reach one origin gets a browser context whose proxy lets that host and port through.
 */
function localNetworkArgs(proxyPort: number): string[] {
  return [
    `--proxy-server=${blockingProxyUrl(proxyPort)}`,
    // Without <-loopback>, Chrome would connect to localhost and 127.0.0.1 directly.
    '--proxy-bypass-list=<-loopback>',
    // No DNS lookups either: a lookup alone can carry data out.
    '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1',
    '--force-webrtc-ip-handling-policy=disable_non_proxied_udp',
  ];
}

function blockingProxyUrl(port: number): string {
  return `http://127.0.0.1:${String(port)}`;
}

/** The proxy of a page that may reach only `origin`, under `network: 'local'`. */
export function pageProxy(proxyPort: number, origin: string): PageProxy {
  const url = new URL(origin);
  if (url.protocol !== 'http:' || url.hostname !== '127.0.0.1' || url.port === '') {
    throw new Error(
      `With network: 'local', a page may load only from http://127.0.0.1:<port>, got ${origin}`,
    );
  }
  return {
    server: blockingProxyUrl(proxyPort),
    bypassList: `<-loopback>;127.0.0.1:${url.port}`,
  };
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
  // Checked at run time too: a JavaScript caller could pass a typo and get no protection.
  const network: unknown = options.network ?? 'all';
  if (network !== 'all' && network !== 'local') {
    throw new TypeError(`network must be 'all' or 'local', got ${JSON.stringify(network)}`);
  }
  const executablePath = resolveBrowser(options);
  const profileDir = await mkdtemp(path.join(tmpdir(), 'kadra-chrome-'));
  let chrome: RunningProcess | undefined;
  let proxy: BlockingProxy | undefined;
  try {
    proxy = network === 'local' ? await startBlockingProxy() : undefined;
    const args = chromeArgs(profileDir, {
      ...options,
      sharedMemoryBytes: sharedMemorySize(),
      blockingProxyPort: proxy?.port,
    });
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
    return new ChromeBrowser(chrome, connection, profileDir, product, proxy);
  } catch (error) {
    await chrome?.stop(EXIT_GRACE_MS);
    await proxy?.close();
    await removeProfile(profileDir);
    throw error;
  }
}

interface BlockingProxy {
  readonly port: number;
  close(): Promise<void>;
}

/** A port on 127.0.0.1 that accepts connections and drops them at once. */
async function startBlockingProxy(): Promise<BlockingProxy> {
  const server: Server = createServer((socket) => {
    socket.on('error', () => undefined);
    socket.destroy();
  });
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      server.off('error', reject);
      resolve();
    });
  });
  const address = server.address();
  if (address === null || typeof address === 'string') {
    server.close();
    throw new Error('Could not start the blocking proxy for network: local');
  }
  return {
    port: address.port,
    close: () =>
      new Promise<void>((resolve) => {
        server.close(() => {
          resolve();
        });
      }),
  };
}

export class ChromeBrowser implements Browser {
  readonly version: string;
  readonly network: NetworkAccess;
  readonly pid: number;
  readonly profileDir: string;
  readonly #chrome: RunningProcess;
  readonly #connection: CdpConnection;
  readonly #proxy: BlockingProxy | undefined;
  #closing: Promise<void> | undefined;

  constructor(
    chrome: RunningProcess,
    connection: CdpConnection,
    profileDir: string,
    version: string,
    proxy?: BlockingProxy,
  ) {
    this.#chrome = chrome;
    this.#connection = connection;
    this.#proxy = proxy;
    this.pid = chrome.pid;
    this.profileDir = profileDir;
    this.version = version;
    this.network = proxy ? 'local' : 'all';
  }

  async newPage(size: PageSize, options: NewPageOptions = {}): Promise<Page> {
    if (this.#closing) throw new Error('Browser is closed');
    const proxy =
      this.#proxy && options.origin !== undefined
        ? pageProxy(this.#proxy.port, options.origin)
        : undefined;
    return openPage(this.#connection, size, proxy);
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
      await this.#proxy?.close();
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
