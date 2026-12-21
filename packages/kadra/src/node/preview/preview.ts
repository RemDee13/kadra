import { randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import { realpath } from 'node:fs/promises';
import {
  createServer as createHttpServer,
  type IncomingMessage,
  type Server as HttpServer,
  type ServerResponse,
} from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  createServer as createViteServer,
  isFileLoadingAllowed,
  normalizePath,
  type ViteDevServer,
} from 'vite';
import { checkEntry, ENTRY_ID, renderPageShell, sceneConfig } from '../bundle.ts';
import { fileAt, isInside, resolveFileInRoot, type ServedFile } from '../files.ts';
import {
  ASSETS_SEGMENT,
  checkAssetRoots,
  decodeSegments,
  hasPlainPath,
  sendFile,
  sendVideoFrame,
  VIDEO_SEGMENT,
  type AssetRoots,
} from '../server.ts';
import { FrameServer } from '../video/frame-server.ts';
import { holdViteEnv } from '../vite-env.ts';
import { previewPageHtml } from './page-html.ts';
import { sendSoundTrack, SoundTracks } from './sound-tracks.ts';

export interface PreviewOptions {
  /** The file whose default export is the project's compositions. */
  entry: string;
  /** Folders that scenes may load files from, by name. */
  assetRoots?: AssetRoots | undefined;
  /** ffmpeg for video frames. Default: `ffmpeg` on the PATH. */
  ffmpegPath?: string | undefined;
  /** ffprobe for media info. Default: `ffprobe` on the PATH. */
  ffprobePath?: string | undefined;
  /**
   * The port on 127.0.0.1. Default: 4100, or the next free one after it; 0 takes any
   * free port.
   */
  port?: number | undefined;
}

export interface Preview {
  /** The preview, to open in a browser. */
  readonly url: string;
  /** The render page the preview shows its frames on. */
  readonly renderUrl: string;
  /**
   * Stops the servers and any ffmpeg they started, and removes the sound tracks made for
   * playback. Safe to call more than once.
   */
  close(): Promise<void>;
}

export const DEFAULT_PREVIEW_PORT = 4100;
const PORT_TRIES = 20;
const RENDER_SEGMENT = 'render';
// The preview page asks for the sound of a source here, below the render page.
const SOUND_SEGMENT = '@sound';
// Imported by kadra's optional modules. kadra is served as it is, so Vite would not find
// them; react-three-fiber needs converting from CommonJS in part.
const OPTIONAL_DEPENDENCIES = ['three', '@react-three/fiber'];
const UI_FILE = /^[a-z-]+\.js(\.map)?$/;
// The preview page is plain browser code that tsc builds into dist/preview; dist/node/preview
// and src/node/preview are both three folders below the package.
const UI_DIR = fileURLToPath(new URL('../../../dist/preview/', import.meta.url));

/**
 * Serves a project for editing: the preview page, and the render page that it shows in a
 * frame, built by Vite's dev server so that a change to a scene reloads it.
 */
export async function startPreview(options: PreviewOptions): Promise<Preview> {
  const entry = await checkEntry(options.entry);
  const roots = options.assetRoots ?? {};
  checkAssetRoots(roots);
  const token = randomUUID();
  const base = `/${token}/${RENDER_SEGMENT}/`;
  const frames = new FrameServer({
    ffmpegPath: options.ffmpegPath,
    ffprobePath: options.ffprobePath,
  });
  const sounds = new SoundTracks({
    ffmpegPath: options.ffmpegPath,
    probe: (file) => frames.probe(file),
  });
  const http = createHttpServer();
  // The dev server reads NODE_ENV as it serves, so it stays set until the preview closes.
  const releaseEnv = holdViteEnv();
  let vite: ViteDevServer | undefined;
  try {
    vite = await createViteServer({
      ...sceneConfig(entry),
      base,
      mode: 'development',
      // Errors in a scene still reach the terminal; the page reports them too.
      logLevel: 'error',
      // Clearing the terminal would take the preview's address with it.
      clearScreen: false,
      appType: 'custom',
      server: { middlewareMode: true, hmr: { server: http, overlay: false } },
      optimizeDeps: {
        entries: [entry],
        include: [
          'react',
          'react/jsx-runtime',
          'react/jsx-dev-runtime',
          'react-dom',
          'react-dom/client',
          ...installed(entry, OPTIONAL_DEPENDENCIES),
        ],
        // One copy of kadra for the scenes and the page that sets their frame.
        exclude: ['kadra-video'],
      },
    });
    await dependenciesReady(vite);
    const dev = vite;
    let origin = '';
    http.on('request', (request: IncomingMessage, response: ServerResponse) => {
      const context = { token, origin, roots, frames, sounds, vite: dev, entry };
      handle(context, request, response).catch((error: unknown) => {
        if (!response.headersSent) {
          response.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
        }
        response.end(error instanceof Error ? error.message : String(error));
      });
    });
    const port = await listen(http, options.port);
    origin = `http://127.0.0.1:${String(port)}`;
    let closing: Promise<void> | undefined;
    return {
      url: `${origin}/${token}/`,
      renderUrl: `${origin}${base}`,
      close() {
        closing ??= Promise.allSettled([dev.close(), frames.close(), sounds.close()])
          .then(() => closeHttp(http))
          .finally(releaseEnv);
        return closing;
      },
    };
  } catch (error) {
    await Promise.allSettled([vite?.close(), frames.close(), sounds.close(), closeHttp(http)]);
    releaseEnv();
    throw error;
  }
}

interface Context {
  token: string;
  origin: string;
  roots: AssetRoots;
  frames: FrameServer;
  sounds: SoundTracks;
  vite: ViteDevServer;
  entry: string;
}

async function handle(
  context: Context,
  request: IncomingMessage,
  response: ServerResponse,
): Promise<void> {
  const url = new URL(request.url ?? '/', context.origin);
  const segments = hasPlainPath(request.url ?? '/') ? decodeSegments(url.pathname) : undefined;
  if (segments?.[0] !== context.token) {
    response.writeHead(404).end();
    return;
  }
  const [, first, second, ...more] = segments;
  const isRead = request.method === 'GET' || request.method === 'HEAD';
  // The pages load the rest by relative URLs, which need the trailing slash.
  if ((first === undefined || (first === RENDER_SEGMENT && second === undefined)) && isRead) {
    if (!url.pathname.endsWith('/')) {
      response.writeHead(308, { Location: `${url.pathname}/${url.search}` }).end();
      return;
    }
  }
  if (first === undefined) {
    if (!isRead) return void response.writeHead(405).end();
    sendHtml(response, previewPageHtml(path.basename(context.entry)));
    return;
  }
  if (first !== RENDER_SEGMENT) {
    const file =
      UI_FILE.test(first) && second === undefined && isRead
        ? await resolveFileInRoot(UI_DIR, [first])
        : undefined;
    response.setHeader('Cache-Control', 'no-store');
    await sendFile(request, response, file);
    return;
  }
  if (isRead && (second === undefined || (second === 'index.html' && more.length === 0))) {
    const shell = renderPageShell(
      '',
      `<script type="module">
      // A scene that does not compile fails the import with a bare "Failed to fetch";
      // Vite sends the compiler's message on its own channel.
      import.meta.hot?.on('vite:error', ({ err }) => {
        window.__kadraBuildError = [err.message, err.frame].filter(Boolean).join('\\n\\n');
      });
      import(${JSON.stringify(ENTRY_ID)}).catch((error) => {
        window.__kadraStartupError ??= error instanceof Error ? error.message : String(error);
      });
    </script>`,
    );
    sendHtml(response, await context.vite.transformIndexHtml(url.pathname, shell));
    return;
  }
  if (isRead && second === VIDEO_SEGMENT && more.length === 0) {
    response.setHeader('Cache-Control', 'no-store');
    await sendVideoFrame(url, context.frames, response, (src) => resolveDevUrl(context, src));
    return;
  }
  if (isRead && second === SOUND_SEGMENT && more.length === 0) {
    response.setHeader('Cache-Control', 'no-store');
    await sendSoundTrack(request, url, context.sounds, response, (src) =>
      resolveDevUrl(context, src),
    );
    return;
  }
  if (isRead && second === ASSETS_SEGMENT) {
    response.setHeader('Cache-Control', 'no-store');
    await sendFile(request, response, await resolveAsset(context.roots, more));
    return;
  }
  if (namesHiddenFile(context, segments.slice(2))) return void response.writeHead(404).end();
  context.vite.middlewares(request, response, (error?: unknown) => {
    if (!response.headersSent) {
      response.writeHead(error === undefined ? 404 : 500, {
        'Content-Type': 'text/plain; charset=utf-8',
      });
    }
    response.end(error instanceof Error ? error.message : undefined);
  });
}

/** The packages of `names` that the project of `entry` has installed. */
function installed(entry: string, names: readonly string[]): string[] {
  const require = createRequire(entry);
  return names.filter((name) => {
    try {
      require.resolve(name);
      return true;
    } catch {
      return false;
    }
  });
}

/**
 * Waits for Vite's first bundling of the project's dependencies: the page is quicker to
 * open after it, and closing the server during it makes esbuild print an error.
 */
async function dependenciesReady(vite: ViteDevServer): Promise<void> {
  const optimizer = vite.environments.client.depsOptimizer;
  if (!optimizer) return;
  await optimizer.scanProcessing;
  await Promise.all(
    Object.values(optimizer.metadata.discovered).flatMap((info) =>
      info.processing ? [info.processing] : [],
    ),
  );
}

function sendHtml(response: ServerResponse, html: string): void {
  response.writeHead(200, {
    'Content-Type': 'text/html; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  response.end(html);
}

function resolveAsset(roots: AssetRoots, rest: readonly string[]) {
  const [rootName = '', ...relative] = rest;
  const rootDir = Object.hasOwn(roots, rootName) ? roots[rootName] : undefined;
  return rootDir === undefined ? Promise.resolve(undefined) : resolveFileInRoot(rootDir, relative);
}

/**
 * The file behind a URL of the render page: a file of an asset root, or one that Vite
 * serves, which it allows only inside the project and its workspace.
 */
async function resolveDevUrl(
  context: Context,
  src: string,
): Promise<ServedFile | 'foreign' | undefined> {
  let source: URL;
  try {
    source = new URL(src);
  } catch {
    return 'foreign';
  }
  const segments = source.origin === context.origin ? decodeSegments(source.pathname) : undefined;
  if (segments?.[0] !== context.token || segments[1] !== RENDER_SEGMENT) return 'foreign';
  if (!hasPlainPath(src)) return undefined;
  const rest = segments.slice(2);
  if (rest[0] === ASSETS_SEGMENT) return resolveAsset(context.roots, rest.slice(1));
  if (rest.length === 0 || rest.some((s) => s === '' || s === '.' || s === '..')) {
    return undefined;
  }
  if (namesHiddenFile(context, rest)) return undefined;
  const real = await realpath(devFilePath(context, rest)).catch(() => undefined);
  if (real === undefined) return undefined;
  if (!isFileLoadingAllowed(context.vite.config, normalizePath(real))) return 'foreign';
  return fileAt(real);
}

/** The file Vite reads for a path below the render page. */
function devFilePath(context: Context, rest: readonly string[]): string {
  if (rest[0] !== '@fs') return path.join(context.vite.config.root, ...rest);
  const joined = rest.slice(1).join('/');
  return path.isAbsolute(joined) ? joined : `/${joined}`;
}

/**
 * Whether a path below the render page names a hidden file or folder of the project or
 * its workspace, such as `.npmrc`, which Vite would serve. Only the part below the
 * nearest such folder counts, so a project may sit in a hidden folder; `.vite` and
 * `.pnpm` right in `node_modules` hold the dependencies, so they stay served.
 */
function namesHiddenFile(context: Context, rest: readonly string[]): boolean {
  const file = devFilePath(context, rest);
  const { root, server } = context.vite.config;
  const nearest = [root, ...server.fs.allow]
    .filter((dir) => isInside(dir, file))
    .sort((a, b) => b.length - a.length)[0];
  if (nearest === undefined) return false;
  const parts = path.relative(nearest, file).split(path.sep);
  return parts.some((part, i) => part.startsWith('.') && parts[i - 1] !== 'node_modules');
}

async function listen(http: HttpServer, port: number | undefined): Promise<number> {
  const first = port ?? DEFAULT_PREVIEW_PORT;
  const tries = port === undefined ? PORT_TRIES : 1;
  for (let attempt = 0; ; attempt += 1) {
    const wanted = first + attempt;
    try {
      await new Promise<void>((resolve, reject) => {
        http.once('error', reject);
        http.listen(wanted, '127.0.0.1', () => {
          http.off('error', reject);
          resolve();
        });
      });
      const address = http.address();
      if (address === null || typeof address === 'string')
        throw new Error('The server has no port');
      return address.port;
    } catch (error) {
      const inUse = error instanceof Error && 'code' in error && error.code === 'EADDRINUSE';
      if (!inUse) throw error;
      if (attempt + 1 >= tries) {
        throw new Error(
          port === undefined
            ? `Ports ${String(first)} to ${String(wanted)} are in use; pass another port`
            : `Port ${String(wanted)} is in use; pass another port`,
          { cause: error },
        );
      }
    }
  }
}

function closeHttp(http: HttpServer): Promise<void> {
  if (!http.listening) return Promise.resolve();
  return new Promise((resolve) => {
    http.closeAllConnections();
    http.close(() => {
      resolve();
    });
  });
}
