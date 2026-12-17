import { randomUUID } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import path from 'node:path';
import { resolveFileInRoot } from './files.ts';

// Serves the bundle and the asset roots to Chrome. Bound to 127.0.0.1 on a random port,
// and every URL carries a random token, so no other page or machine can read the files.

/** Named folders whose files scenes may load, e.g. `{ media: '/data/footage' }`. */
export type AssetRoots = Readonly<Record<string, string>>;

/** Asset roots are served below this segment; Vite never emits a file name with `@`. */
export const ASSETS_SEGMENT = '@assets';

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
}

export interface Server {
  /** `http://127.0.0.1:<port>/<token>/`, which serves `index.html`. */
  readonly url: string;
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

export async function startServer(options: ServerOptions): Promise<Server> {
  const roots = options.assetRoots ?? {};
  for (const name of Object.keys(roots)) {
    if (!ROOT_NAME.test(name)) {
      throw new RangeError(`Asset root name "${name}" may only use letters, digits, "-" and "_"`);
    }
  }
  const token = randomUUID();
  const server = createServer((request, response) => {
    handle(options.siteDir, roots, token, request, response).catch(() => {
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
  return {
    url: `http://127.0.0.1:${String(address.port)}/${token}/`,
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
  siteDir: string,
  roots: AssetRoots,
  token: string,
  request: IncomingMessage,
  response: ServerResponse,
): Promise<void> {
  response.setHeader('Cache-Control', 'no-store');
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    response.writeHead(405, { Allow: 'GET, HEAD' }).end();
    return;
  }
  const { pathname } = new URL(request.url ?? '/', 'http://127.0.0.1');
  const segments = decodeSegments(pathname);
  if (segments?.[0] !== token) {
    response.writeHead(404).end();
    return;
  }
  const rest = segments.slice(1);
  let file;
  if (rest[0] === ASSETS_SEGMENT) {
    const [, rootName = '', ...relative] = rest;
    const rootDir = Object.hasOwn(roots, rootName) ? roots[rootName] : undefined;
    file = rootDir === undefined ? undefined : await resolveFileInRoot(rootDir, relative);
  } else {
    file = await resolveFileInRoot(siteDir, rest.length === 0 ? ['index.html'] : rest);
  }
  if (!file) {
    response.writeHead(404).end();
    return;
  }

  const headers = {
    'Accept-Ranges': 'bytes',
    'Content-Type':
      CONTENT_TYPES[path.extname(file.path).toLowerCase()] ?? 'application/octet-stream',
  };
  const range = parseRange(request.headers.range, file.size);
  if (range === 'unsatisfiable') {
    response.writeHead(416, { ...headers, 'Content-Range': `bytes */${String(file.size)}` }).end();
    return;
  }
  const { start, end } = range ?? { start: 0, end: file.size - 1 };
  response.writeHead(range ? 206 : 200, {
    ...headers,
    'Content-Length': String(Math.max(0, end - start + 1)),
    ...(range
      ? { 'Content-Range': `bytes ${String(start)}-${String(end)}/${String(file.size)}` }
      : {}),
  });
  if (request.method === 'HEAD' || file.size === 0) {
    response.end();
    return;
  }
  const stream = createReadStream(file.path, { start, end });
  stream.on('error', () => response.destroy());
  stream.pipe(response);
}

function decodeSegments(pathname: string): string[] | undefined {
  try {
    return pathname.split('/').filter(Boolean).map(decodeURIComponent);
  } catch {
    return undefined;
  }
}
