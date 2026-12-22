import { mkdtemp, realpath, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { build, normalizePath, type InlineConfig, type Plugin } from 'vite';
import type { ServedFile } from './files.ts';
import { startServer, type AssetRoots, type Server } from './server.ts';
import { kadraVersion } from './version.ts';
import { FrameServer } from './video/frame-server.ts';
import { withViteEnv } from './vite-env.ts';
import { removePath } from './remove.ts';

export interface BundleOptions extends SiteServeOptions {
  /** The file whose default export is the project's compositions. */
  entry: string;
}

/** What renders need from a site beyond its public face. */
export interface SiteInternals {
  readonly ffmpegPath: string;
  readonly frames: FrameServer;
  resolveUrl(url: string): Promise<ServedFile | undefined>;
}

const internals = new WeakMap<Site, SiteInternals>();

export function siteInternals(site: Site): SiteInternals {
  const found = internals.get(site);
  if (!found) throw new TypeError('Not a site made by bundle()');
  return found;
}

/** A built project, served to Chrome until `dispose()`. */
export interface Site {
  /** The render page. */
  readonly url: string;
  /** The folder with the built files. */
  readonly dir: string;
  /**
   * Stops the server; a site made by `bundle()` also deletes its built files. Safe to call
   * more than once.
   */
  dispose(): Promise<void>;
}

/** Where to find ffmpeg and the files scenes load, for a site being served. */
export interface SiteServeOptions {
  /** Folders that scenes may load files from, by name. */
  assetRoots?: AssetRoots | undefined;
  /** ffmpeg for video frames. Default: `ffmpeg` on the PATH. */
  ffmpegPath?: string | undefined;
  /** ffprobe for media info. Default: `ffprobe` on the PATH. */
  ffprobePath?: string | undefined;
}

/** The file in a built site that names the kadra version that built it. */
export const SITE_MANIFEST = 'kadra-site.json';

export const ENTRY_ID = 'kadra:entry';
const RESOLVED_ENTRY_ID = `\0${ENTRY_ID}`;
const ENTRY_FILE = 'entry.js';
const MEDIA_FILE = /\.(mp4|m4v|mov|webm|mkv|gif|mp3|m4a|aac|wav|flac|ogg|opus)$/i;

/** Builds the project with Vite into a temporary folder and serves it on 127.0.0.1. */
export async function bundle(options: BundleOptions): Promise<Site> {
  const entry = await checkEntry(options.entry);
  const dir = await mkdtemp(path.join(tmpdir(), 'kadra-site-'));
  try {
    await writeSite(entry, dir);
    return await startSite(dir, options, () => removePath(dir));
  } catch (error) {
    await removePath(dir);
    throw error;
  }
}

/** Builds the project of `entry` into `dir`: the render page, what it loads, the manifest. */
export async function writeSite(entry: string, dir: string): Promise<void> {
  const css = await buildBundle(entry, dir);
  await writeFile(path.join(dir, 'index.html'), renderPageHtml(css));
  const manifest = { kadra: await kadraVersion() };
  await writeFile(path.join(dir, SITE_MANIFEST), `${JSON.stringify(manifest, null, 2)}\n`);
}

/** Serves the built site in `dir` on 127.0.0.1; `cleanup` runs once it has stopped. */
export async function startSite(
  dir: string,
  options: SiteServeOptions,
  cleanup?: () => Promise<void>,
): Promise<Site> {
  // Starts no ffmpeg until a scene asks for a video frame.
  const videoFrames = new FrameServer({
    ffmpegPath: options.ffmpegPath,
    ffprobePath: options.ffprobePath,
  });
  let running: Server;
  try {
    running = await startServer({ siteDir: dir, assetRoots: options.assetRoots, videoFrames });
  } catch (error) {
    await videoFrames.close();
    throw error;
  }
  let disposing: Promise<void> | undefined;
  const site: Site = {
    url: running.url,
    dir,
    dispose() {
      disposing ??= Promise.allSettled([running.close(), videoFrames.close()]).then(() =>
        cleanup?.(),
      );
      return disposing;
    },
  };
  internals.set(site, {
    ffmpegPath: options.ffmpegPath ?? 'ffmpeg',
    frames: videoFrames,
    resolveUrl: (url) => running.resolveUrl(url),
  });
  return site;
}

/** The entry's absolute path, once it is known to be a file. */
export async function checkEntry(file: string): Promise<string> {
  const entry = path.resolve(file);
  // Vite would report a missing entry as an import it cannot resolve.
  const found = await stat(entry).catch(() => undefined);
  if (!found?.isFile()) throw new Error(`No project entry file at ${entry}`);
  return path.join(await fullNames(path.dirname(entry)), path.basename(entry));
}

/**
 * On Windows, `dir` with short names such as `RUNNER~1` written out. Vite keeps them until
 * a command it runs in the background ends, and writes them out from then on: a build in
 * which that happens would hold kadra twice, and its scenes would not see their frame.
 * A network drive keeps its letter, as it does in Vite.
 */
async function fullNames(dir: string): Promise<string> {
  if (process.platform !== 'win32') return dir;
  const real = await realpath(dir).catch(() => dir);
  return real.startsWith('\\\\') ? dir : real;
}

/** The Vite settings that the render bundle and the preview share, so both draw alike. */
export function sceneConfig(entry: string): InlineConfig {
  return {
    configFile: false,
    root: path.dirname(entry),
    publicDir: false,
    plugins: [entryPlugin(entry)],
    esbuild: { jsx: 'automatic' },
    // The render page and the scenes must share one React and one kadra, or the
    // scenes would not see the frame the page sets; and kadra-video/three must draw with
    // the scenes' own three.js and react-three-fiber.
    resolve: { dedupe: ['react', 'react-dom', 'kadra-video', 'three', '@react-three/fiber'] },
  };
}

/** Returns the CSS files the entry needs, relative to `outDir`. */
async function buildBundle(entry: string, outDir: string): Promise<string[]> {
  let output;
  try {
    output = await withViteEnv(() =>
      build({
        ...sceneConfig(entry),
        base: './',
        logLevel: 'silent',
        mode: 'production',
        build: {
          outDir,
          emptyOutDir: false,
          target: 'esnext',
          modulePreload: false,
          reportCompressedSize: false,
          // ffmpeg reads video and audio from the server, so they must stay files; small
          // images and fonts may still be inlined.
          assetsInlineLimit: (file) => (MEDIA_FILE.test(file) ? false : undefined),
          rollupOptions: {
            input: ENTRY_ID,
            output: { entryFileNames: ENTRY_FILE },
          },
        },
      }),
    );
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    throw new Error(`Could not bundle ${entry}: ${message}`, { cause: error });
  }
  const results = Array.isArray(output) ? output : [output];
  const css = new Set<string>();
  for (const result of results) {
    if (!('output' in result)) continue;
    for (const item of result.output) {
      if (item.type === 'chunk' && item.isEntry) {
        for (const file of item.viteMetadata?.importedCss ?? []) css.add(file);
      }
    }
  }
  return [...css];
}

function entryPlugin(entry: string): Plugin {
  return {
    name: 'kadra:entry',
    resolveId(id) {
      return id === ENTRY_ID ? RESOLVED_ENTRY_ID : undefined;
    },
    load(id) {
      if (id !== RESOLVED_ENTRY_ID) return undefined;
      return [
        `import compositions from ${JSON.stringify(normalizePath(entry))};`,
        `import { startRenderPage } from 'kadra-video/internal/page';`,
        `startRenderPage(compositions);`,
      ].join('\n');
    },
  };
}

function renderPageHtml(css: readonly string[]): string {
  const links = css
    .map((file) => `<link rel="stylesheet" href="./${encodeURI(file)}">`)
    .join('\n    ');
  // A listener and not an `onerror` attribute: a Content Security Policy can allow an inline
  // script by its hash, but blocks attributes. A failed load does not bubble, hence `true`.
  return renderPageShell(
    links,
    `<script>
      addEventListener('error', ({ target }) => {
        if (target.getAttribute?.('src') !== './${ENTRY_FILE}') return;
        window.__kadraStartupError ??= 'Could not load ${ENTRY_FILE}';
      }, true);
    </script>
    <script type="module" src="./${ENTRY_FILE}"></script>`,
  );
}

/** The render page around the script that starts it; the preview uses it too. */
export function renderPageShell(head: string, script: string): string {
  return `<!doctype html>
<html>
  <head>
    <meta charset="utf-8">
    <style>html, body { margin: 0; padding: 0; overflow: hidden; background: transparent; }</style>
    ${head}
    <script>
      // A module that fails to load reports nothing to Node; keep the reason for it.
      addEventListener('error', (event) => {
        window.__kadraStartupError ??= event.error instanceof Error ? event.error.message : event.message;
      });
      // A player asks until the page answers; a page that failed to start says why.
      addEventListener('message', (event) => {
        const port = event.ports[0];
        if (event.source !== parent || window.__kadra || !port) return;
        if (event.data?.kadra !== 'player' || window.__kadraStartupError === undefined) return;
        port.postMessage({ type: 'error', message: window.__kadraStartupError, fatal: true });
      });
    </script>
    ${script}
  </head>
  <body><div id="root"></div></body>
</html>
`;
}
