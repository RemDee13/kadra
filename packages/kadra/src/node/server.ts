import { randomUUID } from 'node:crypto';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import path from 'node:path';
import { pipeline } from 'node:stream/promises';
import { resolveFileInRoot, type OpenedFile, type ServedFile } from './files.ts';
import type { DecodedFrame } from './video/decoder.ts';
import type { MediaInput } from './video/tools.ts';

// Serves the bundle and the asset roots to Chrome. Bound to 127.0.0.1 on a random port,
// and every URL carries a random token, so no other page or machine can read the files.

/** Named folders whose files scenes may load, e.g. `{ media: '/data/footage' }`. */
export type AssetRoots = Readonly<Record<string, string>>;

/** Asset roots are served below this segment; Vite never emits a file name with `@`. */
export const ASSETS_SEGMENT = '@assets';
/**
 * Video frames: `@video?src=<path of the file below the site>&before=<seconds>`, as raw
 * RGBA.
 */
export const VIDEO_SEGMENT = '@video';
/** The sound of a source as WAV, for playback: `@sound?src=<path of the file below the site>`. */
export const SOUND_SEGMENT = '@sound';

/** Decodes video frames for the `@video` route. */
export interface VideoFrames {
  frame(file: MediaInput, before: number): Promise<DecodedFrame>;
}

/** Makes the WAV tracks of the `@sound` route; `undefined` for a source without sound. */
export interface SoundTrackSource {
  track(file: ServedFile): Promise<ServedFile | undefined>;
}

/** What a site serves below its base. */
export interface SiteFiles {
  /** The bundle: `index.html` and everything it loads. */
  readonly siteDir: string;
  readonly roots: AssetRoots;
  /** Without it, `@video` answers 404. */
  readonly videoFrames?: VideoFrames | undefined;
  /** Without it, `@sound` answers 404. */
  readonly soundTracks?: SoundTrackSource | undefined;
}

export interface SiteResponseOptions {
  /** Headers for HTML pages only. */
  readonly pageHeaders?: Readonly<Record<string, string>> | undefined;
  /** Answer 304 to a request for a file that has not changed since the browser got it. */
  readonly revalidate?: boolean | undefined;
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
  /** Without it, `@sound` answers 404. */
  soundTracks?: SoundTrackSource | undefined;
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
  const site: SiteFiles = {
    siteDir: options.siteDir,
    roots,
    videoFrames: options.videoFrames,
    soundTracks: options.soundTracks,
  };
  const token = randomUUID();
  // Known once the server listens, before any request can arrive.
  let origin = '';
  const server = createServer((request, response) => {
    handle(site, origin, token, request, response).catch(() => {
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
  site: SiteFiles,
  origin: string,
  token: string,
  request: IncomingMessage,
  response: ServerResponse,
): Promise<void> {
  response.setHeader('Cache-Control', 'no-store');
  if (!isRead(request, response)) return;
  const url = new URL(request.url ?? '/', origin);
  const segments = hasPlainPath(request.url ?? '/') ? decodeSegments(url.pathname) : undefined;
  if (segments?.[0] !== token) {
    response.writeHead(404).end();
    return;
  }
  await answerSiteRequest(site, request, response, url, segments.slice(1));
}

/** Answers 405 to anything but GET and HEAD; `true` for those. */
export function isRead(request: IncomingMessage, response: ServerResponse): boolean {
  if (request.method === 'GET' || request.method === 'HEAD') return true;
  response.writeHead(405, { Allow: 'GET, HEAD' }).end();
  return false;
}

/**
 * Answers a GET or HEAD for `rest`, the decoded path below the site's base: a file of
 * the bundle or of an asset root, a video frame or a sound track.
 */
export async function answerSiteRequest(
  site: SiteFiles,
  request: IncomingMessage,
  response: ServerResponse,
  url: URL,
  rest: readonly string[],
  options: SiteResponseOptions = {},
): Promise<void> {
  const resolve = (src: string) => resolveSiteSource(site, src);
  if (rest.length === 1 && rest[0] === VIDEO_SEGMENT && site.videoFrames) {
    await sendVideoFrame(url, site.videoFrames, response, resolve);
    return;
  }
  if (rest.length === 1 && rest[0] === SOUND_SEGMENT && site.soundTracks) {
    await sendSoundTrack(request, url, site.soundTracks, response, resolve);
    return;
  }
  const file = await resolveServedFile(site.siteDir, site.roots, rest);
  if (file && options.pageHeaders && path.extname(file.path).toLowerCase() === '.html') {
    for (const [name, value] of Object.entries(options.pageHeaders)) {
      response.setHeader(name, value);
    }
  }
  await sendFile(request, response, file, { revalidate: options.revalidate });
}

/**
 * Sends a file, or the byte range the request asks for; 404 without one. Done once the
 * file is closed again, whether the client got all of it or hung up.
 */
export async function sendFile(
  request: IncomingMessage,
  response: ServerResponse,
  file: ServedFile | undefined,
  options: { revalidate?: boolean | undefined } = {},
): Promise<void> {
  const opened = await file?.open();
  if (!file || !opened) {
    response.writeHead(404).end();
    return;
  }
  // Closed here whatever happens: Node 26 ends the process when it collects a file that
  // was left open.
  try {
    await sendOpened(request, response, file.path, opened, options.revalidate === true);
  } finally {
    await opened.handle.close();
  }
}

async function sendOpened(
  request: IncomingMessage,
  response: ServerResponse,
  name: string,
  { handle, size, modified: modifiedMs }: OpenedFile,
  revalidate: boolean,
): Promise<void> {
  const modified = new Date(Math.floor(modifiedMs / 1000) * 1000);
  const headers = {
    'Accept-Ranges': 'bytes',
    'Content-Type': CONTENT_TYPES[path.extname(name).toLowerCase()] ?? 'application/octet-stream',
    ...(revalidate ? { 'Last-Modified': modified.toUTCString() } : {}),
  };
  // A range request gets the bytes: a 304 would leave the browser without them.
  if (revalidate && request.headers.range === undefined) {
    const since = Date.parse(request.headers['if-modified-since'] ?? '');
    if (!Number.isNaN(since) && modified.getTime() <= since) {
      response.writeHead(304, headers).end();
      return;
    }
  }
  const range = parseRange(request.headers.range, size);
  if (range === 'unsatisfiable') {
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
    response.end();
    return;
  }
  // Reads the file that was opened and checked, not whatever its path leads to by now.
  // It fails when the client hangs up, which ends the response and needs no answer. For
  // one that already has, Node 26 fails without touching the file's stream.
  await pipeline(handle.createReadStream({ start, end }), response).catch(() => undefined);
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

/**
 * The path below the site of a file the page names relative to the site, as `@video` and
 * `@sound` take it: the page cannot know the path the site is served under, so it sends
 * none. `'foreign'` for an absolute URL, which names no file a site serves.
 */
export function siteSegments(src: string): string[] | 'foreign' | undefined {
  if (/^[A-Za-z][A-Za-z0-9+.-]*:/.test(src) || /^[\\/]/.test(src)) return 'foreign';
  if (!hasPlainPath(src)) return undefined;
  const end = src.search(/[?#]/);
  const segments = decodeSegments(end === -1 ? src : src.slice(0, end));
  return segments && segments.length > 0 ? segments : undefined;
}

/** The file a `src` of `@video` or `@sound` names, or `'foreign'`. */
async function resolveSiteSource(
  site: SiteFiles,
  src: string,
): Promise<ServedFile | 'foreign' | undefined> {
  const segments = siteSegments(src);
  if (segments === 'foreign' || segments === undefined) return segments;
  return resolveServedFile(site.siteDir, site.roots, segments);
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
 * Answers `@video?src=…&before=…`. `resolve` maps the page's path of the video to its
 * file, or to `'foreign'` for one the server does not serve.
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
  // The page sends the path it would load the file from; only files this server serves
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
 * Answers `@sound?src=…` with the track of the source the page names. `resolve` maps the
 * page's path of the source to its file, or to `'foreign'` for one the server does not
 * serve, so ffmpeg reads only files the site serves.
 */
export async function sendSoundTrack(
  request: IncomingMessage,
  url: URL,
  tracks: SoundTrackSource,
  response: ServerResponse,
  resolve: (src: string) => Promise<ServedFile | 'foreign' | undefined>,
): Promise<void> {
  const fail = (status: number, message: string): void => {
    response.writeHead(status, { 'Content-Type': 'text/plain; charset=utf-8' }).end(message);
  };
  const src = url.searchParams.get('src') ?? '';
  const file = await resolve(src);
  if (file === 'foreign') {
    fail(400, `${src} is not served by kadra`);
    return;
  }
  if (!file) {
    fail(404, `No file at ${src}`);
    return;
  }
  let track: ServedFile | undefined;
  try {
    track = await tracks.track(file);
  } catch (error) {
    fail(500, error instanceof Error ? error.message : String(error));
    return;
  }
  if (!track) {
    fail(404, `${src} has no sound`);
    return;
  }
  await sendFile(request, response, track);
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
