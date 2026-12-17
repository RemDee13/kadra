import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { build, normalizePath, type Plugin } from 'vite';
import { startServer, type AssetRoots, type Server } from './server.ts';

export interface BundleOptions {
  /** The file whose default export is the project's compositions. */
  entry: string;
  /** Folders that scenes may load files from, by name. */
  assetRoots?: AssetRoots | undefined;
}

/** A built project, served to Chrome until `dispose()`. */
export interface Site {
  /** The render page. */
  readonly url: string;
  /** The folder with the built files. */
  readonly dir: string;
  /** Stops the server and deletes the built files. Safe to call more than once. */
  dispose(): Promise<void>;
}

const ENTRY_ID = 'kadra:entry';
const RESOLVED_ENTRY_ID = `\0${ENTRY_ID}`;
const ENTRY_FILE = 'entry.js';

/** Builds the project with Vite into a temporary folder and serves it on 127.0.0.1. */
export async function bundle(options: BundleOptions): Promise<Site> {
  const entry = path.resolve(options.entry);
  const dir = await mkdtemp(path.join(tmpdir(), 'kadra-site-'));
  let server: Server | undefined;
  try {
    const css = await buildBundle(entry, dir);
    await writeFile(path.join(dir, 'index.html'), renderPageHtml(css));
    server = await startServer({ siteDir: dir, assetRoots: options.assetRoots });
  } catch (error) {
    await rm(dir, { recursive: true, force: true });
    throw error;
  }
  const running = server;
  let disposing: Promise<void> | undefined;
  return {
    url: running.url,
    dir,
    dispose() {
      disposing ??= running.close().finally(() => rm(dir, { recursive: true, force: true }));
      return disposing;
    },
  };
}

/** Returns the CSS files the entry needs, relative to `outDir`. */
async function buildBundle(entry: string, outDir: string): Promise<string[]> {
  let output;
  try {
    output = await build({
      configFile: false,
      root: path.dirname(entry),
      base: './',
      publicDir: false,
      logLevel: 'silent',
      mode: 'production',
      plugins: [entryPlugin(entry)],
      esbuild: { jsx: 'automatic' },
      // The render page and the scenes must share one React and one kadra, or the
      // scenes would not see the frame the page sets.
      resolve: { dedupe: ['react', 'react-dom', 'kadra'] },
      build: {
        outDir,
        emptyOutDir: false,
        target: 'esnext',
        modulePreload: false,
        reportCompressedSize: false,
        rollupOptions: {
          input: ENTRY_ID,
          output: { entryFileNames: ENTRY_FILE },
        },
      },
    });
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
        `import { startRenderPage } from 'kadra/internal/page';`,
        `startRenderPage(compositions);`,
      ].join('\n');
    },
  };
}

function renderPageHtml(css: readonly string[]): string {
  const links = css
    .map((file) => `<link rel="stylesheet" href="./${encodeURI(file)}">`)
    .join('\n    ');
  return `<!doctype html>
<html>
  <head>
    <meta charset="utf-8">
    <style>html, body { margin: 0; padding: 0; overflow: hidden; background: transparent; }</style>
    ${links}
    <script>
      // A module that fails to load reports nothing to Node; keep the reason for it.
      addEventListener('error', (event) => {
        window.__kadraStartupError ??= event.error instanceof Error ? event.error.message : event.message;
      });
    </script>
    <script type="module" src="./${ENTRY_FILE}" onerror="window.__kadraStartupError ??= 'Could not load ${ENTRY_FILE}'"></script>
  </head>
  <body><div id="root"></div></body>
</html>
`;
}
