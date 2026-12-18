import { randomUUID } from 'node:crypto';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import path from 'node:path';
import { pipeline } from 'node:stream';
import { resolveFileInRoot, type ServedFile } from './files.ts';
import type { DecodedFrame } from './video/decoder.ts';
import type { MediaInput } from './video/tools.ts';

// Serves the bundle and the asset roots to Chrome. Bound to 127.0.0.1 on a random port,
// and every URL carries a random token, so no other page or machine can read the files.

/** Named folders whose files scenes may load, e.g. `{ media: '/data/footage' }`. */
export type AssetRoots = Readonly<Record<string, string>>;

/** Asset roots are served below this segment; Vite never emits a file name with `@`. */
export const ASSETS_SEGMENT = '@assets';
/** Video frames: `@video?src=<url of the file>&before=<seconds>`, as raw RGBA. */
export const VIDEO_SEGMENT = '@video';

/** Decodes video frames for the `@video` route. */
export interface VideoFrames {
  frame(file: MediaInput, before: number): Promise<DecodedFrame>;
}

const ROOT_NAME = /^[A-Za-z0-9_-]+$/;

const CONTENT_TYPES: Readonly<Record<string, string>> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.map': 'application/json',
  '.json': 'application/json',
  '.txt': 'text/plain; charset=utf-8',
  '.cube': 'text/plain; charset=utf-8',
  '.mp4': 'video/mp4',
  '.m4v': 'video/mp4',
  '.mov': 'video/quicktime',
  '.webm': 'video/webm',
  '.mkv': 'video/x-matroska',
  '.mp3': 'audio/mpeg',
  '.m4a': 'audio/mp4',
  '.aac': 'audio/aac',
  '.wav': 'audio/wav',
  '.flac': 'audio/flac',
  '.ogg': 'audio/ogg',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.avif': 'image/avif',
  '.gif': 'image/gif',
  '.svg': 'image/svg+xml',
  '.ttf': 'font/ttf',
  '.otf': 'font/otf',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
};

export interface ServerOptions {
  /** The bundle: `index.html` and everything it loads. */
  siteDir: string;
  assetRoots?: AssetRoots | undefined;
  /** Without it, `@video` answers 404. */
  videoFrames?: VideoFrames | undefined;
}

export interface Server {
  /** `http://127.0.0.1:<port>/<token>/`, which serves `index.html`. */
  readonly url: string;
  /** The file behind a URL this server serves; `undefined` for any other URL. */
  resolveUrl(url: string): Promise<ServedFile | undefined>;
  close(): Promise<void>;
}

type Range = { start: number; end: number } | 'unsatisfiable' | undefined;

export function parseRange(header: string | undefined, size: number): Range {
  if (header === undefined) return undefined;
  const match = /^bytes=(\d*)-(\d*)$/.exec(header.trim());
  if (!match) return undefined;
  const [, from = '', to = ''] = match;
  if (from === '' && to === '') return undefined;
  let start: number;
  let end: number;
  if (from === '') {
    // Suffix range: the last N bytes.
    const length = Number(to);
    if (length === 0) return 'unsatisfiable';
    start = Math.max(0, size - length);
    end = size - 1;
  } else {
    start = Number(from);
    end = to === '' ? size - 1 : Math.min(Number(to), size - 1);
  }
  if (start >= size || start > end) return 'unsatisfiable';
  return { start, end };
}

/** Throws for a root name that `assetUrl()` could not produce. */
export function checkAssetRoots(roots: AssetRoots): void {
  for (const name of Object.keys(roots)) {
    if (!ROOT_NAME.test(name)) {
      throw new RangeError(`Asset root name "${name}" may only use letters, digits, "-" and "_"`);
    }
  }
}

export async function startServer(options: ServerOptions): Promise<Server> {
  const roots = options.assetRoots ?? {};
  checkAssetRoots(roots);
  const token = randomUUID();
  // Known once the server listens, before any request can arrive.
  let origin = '';
  const server = createServer((request, response) => {
    handle(options, roots, origin, token, request, response).catch(() => {
      if (!response.headersSent) response.writeHead(500);
      response.end();
    });
  });
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      server.off('error', reject);
      resolve();
    });
  });
  const address = server.address();
  if (address === null || typeof address === 'string') throw new Error('Server has no port');
  origin = `http://127.0.0.1:${String(address.port)}`;
  const resolveUrl = async (url: string) => {
    const file = await resolveOwnUrl(options.siteDir, roots, origin, token, url);
    return file === 'foreign' ? undefined : file;
  };
  return {
    url: `${origin}/${token}/`,
    resolveUrl,
    close: () =>
      new Promise<void>((resolve, reject) => {
        server.closeAllConnections();
        server.close((error) => {
          if (error) reject(error);
          else resolve();
        });
      }),
  };
}

async function handle(
  options: ServerOptions,
  roots: AssetRoots,
  origin: string,
  token: string,
  request: IncomingMessage,
  response: ServerResponse,
): Promise<void> {
  response.setHeader('Cache-Control', 'no-store');
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    response.writeHead(405, { Allow: 'GET, HEAD' }).end();
    return;
  }
  const url = new URL(request.url ?? '/', origin);
  const segments = hasPlainPath(request.url ?? '/') ? decodeSegments(url.pathname) : undefined;
  if (segments?.[0] !== token) {
    response.writeHead(404).end();
    return;
  }
  if (segments.length === 2 && segments[1] === VIDEO_SEGMENT && options.videoFrames) {
    await sendVideoFrame(url, options.videoFrames, response, (src) =>
      resolveOwnUrl(options.siteDir, roots, url.origin, token, src),
    );
    return;
  }
  const file = await resolveServedFile(options.siteDir, roots, segments.slice(1));
  await sendFile(request, response, file);
}

/** Sends a file, or the byte range the request asks for; 404 without one. */
export async function sendFile(
  request: IncomingMessage,
  response: ServerResponse,
  file: ServedFile | undefined,
): Promise<void> {
  const opened = await file?.open();
  if (!file || !opened) {
    response.writeHead(404).end();
    return;
  }
  const { handle, size } = opened;
  const headers = {
    'Accept-Ranges': 'bytes',
    'Content-Type':
      CONTENT_TYPES[path.extname(file.path).toLowerCase()] ?? 'application/octet-stream',
  };
  const range = parseRange(request.headers.range, size);
  if (range === 'unsatisfiable') {
    await handle.close();
    response.writeHead(416, { ...headers, 'Content-Range': `bytes */${String(size)}` }).end();
    return;
  }
  const { start, end } = range ?? { start: 0, end: size - 1 };
  response.writeHead(range ? 206 : 200, {
    ...headers,
    'Content-Length': String(Math.max(0, end - start + 1)),
    ...(range ? { 'Content-Range': `bytes ${String(start)}-${String(end)}/${String(size)}` } : {}),
  });
  if (request.method === 'HEAD' || size === 0) {
    await handle.close();
    response.end();
    return;
  }
  // Reads the file that was opened and checked, not whatever its path leads to by now.
  pipeline(handle.createReadStream({ start, end }), response, () => undefined);
}

/** The file behind a path below the token: a bundle file or one in an asset root. */
export async function resolveServedFile(
  siteDir: string,
  roots: AssetRoots,
  rest: readonly string[],
): Promise<ServedFile | undefined> {
  if (rest[0] === ASSETS_SEGMENT) {
    const [, rootName = '', ...relative] = rest;
    const rootDir = Object.hasOwn(roots, rootName) ? roots[rootName] : undefined;
    return rootDir === undefined ? undefined : resolveFileInRoot(rootDir, relative);
  }
  return resolveFileInRoot(siteDir, rest.length === 0 ? ['index.html'] : rest);
}

/** The file behind a URL of this server, or `'foreign'` for a URL it does not serve. */
async function resolveOwnUrl(
  siteDir: string,
  roots: AssetRoots,
  origin: string,
  token: string,
  src: string,
): Promise<ServedFile | 'foreign' | undefined> {
  let source: URL;
  try {
    source = new URL(src);
  } catch {
    return 'foreign';
  }
  const segments = source.origin === origin ? decodeSegments(source.pathname) : undefined;
  if (segments?.[0] !== token) return 'foreign';
  if (!hasPlainPath(src)) return undefined;
  return resolveServedFile(siteDir, roots, segments.slice(1));
}

/**
 * Answers `@video?src=…&before=…`. `resolve` maps the page's URL of the video to its file,
 * or to `'foreign'` for a URL the server does not serve.
 */
export async function sendVideoFrame(
  url: URL,
  frames: VideoFrames,
  response: ServerResponse,
  resolve: (src: string) => Promise<ServedFile | 'foreign' | undefined>,
): Promise<void> {
  const fail = (status: number, message: string) => {
    response.writeHead(status, { 'Content-Type': 'text/plain; charset=utf-8' }).end(message);
  };
  const src = url.searchParams.get('src') ?? '';
  const before = Number(url.searchParams.get('before'));
  // The page sends the URL it would load the file from; only files this server serves
  // can be decoded, so a scene cannot make ffmpeg read anything else.
  const file = await resolve(src);
  if (file === 'foreign') {
    fail(400, `${src} is not served by kadra: use assetUrl() or import the file`);
    return;
  }
  if (!file) {
    fail(404, `No file at ${src}`);
    return;
  }
  let frame;
  try {
    frame = await frames.frame(file, before);
  } catch (error) {
    fail(500, error instanceof Error ? error.message : String(error));
    return;
  }
  response.writeHead(200, {
    'Content-Type': 'application/octet-stream',
    'Content-Length': String(frame.data.length),
    'X-Kadra-Width': String(frame.width),
    'X-Kadra-Height': String(frame.height),
    'X-Kadra-Time': String(frame.time),
  });
  response.end(frame.data);
}

/**
 * Whether URL parsing keeps the path of a raw URL as written. It drops `.` and `..`
 * segments, percent-encoded ones too, reads `\` as `/` and removes tabs and newlines, so
 * such a URL could name a file other than the one its path shows. Browsers never send one.
 */
export function hasPlainPath(url: string): boolean {
  const end = url.search(/[?#]/);
  const raw = end === -1 ? url : url.slice(0, end);
  return !/[\\\t\n\r]/.test(raw) && raw.split('/').every((s) => !/^(?:\.|%2e){1,2}$/i.test(s));
}

export function decodeSegments(pathname: string): string[] | undefined {
  try {
    return pathname.split('/').filter(Boolean).map(decodeURIComponent);
  } catch {
    return undefined;
  }
}
