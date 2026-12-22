import { readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import { z } from 'zod';
import { installBrowser } from '../browser/install.ts';
import { launchBrowser, type Browser } from '../browser/launch.ts';
import { bundle, type Site } from '../bundle.ts';
import { listCompositions, renderStill, type CompositionProps } from '../render-still.ts';
import { startPreview } from '../preview/preview.ts';
import { renderVideo } from '../render-video.ts';
import type { AssetRoots } from '../server.ts';
import { buildSite, serveSite } from '../site.ts';
import { kadraVersion } from '../version.ts';
import {
  parseCommand,
  UsageError,
  type Command,
  type ProjectOptions,
  type PropsSource,
} from './args.ts';
import { helpText } from './help.ts';
import { duration, ProgressLine, type Terminal } from './progress.ts';

export interface CliIo {
  stdout: Terminal;
  stderr: Terminal;
  cwd: string;
  /** Aborted when the user asks to stop, e.g. with Ctrl+C. */
  signal: AbortSignal;
}

export const EXIT_FAILED = 1;
export const EXIT_USAGE = 2;
/** What shells report for a program stopped by Ctrl+C. */
export const EXIT_STOPPED = 130;

const Props = z.record(z.string(), z.unknown());

/** Runs one kadra command and returns its exit code. */
export async function runCli(argv: readonly string[], io: CliIo): Promise<number> {
  let command: Command | undefined;
  try {
    command = parseCommand(argv);
    await run(command, io);
    return 0;
  } catch (error) {
    if (io.signal.aborted) {
      io.stderr.write('Stopped.\n');
      return EXIT_STOPPED;
    }
    if (error instanceof UsageError) {
      const help = error.command === undefined ? 'kadra --help' : `kadra ${error.command} --help`;
      io.stderr.write(`kadra: ${error.message}\nRun "${help}" for the options.\n`);
      return EXIT_USAGE;
    }
    io.stderr.write(`kadra: ${message(error)}\n`);
    if (process.env.KADRA_DEBUG === '1' && error instanceof Error && error.stack) {
      io.stderr.write(`${error.stack}\n`);
    }
    return EXIT_FAILED;
  }
}

async function run(command: Command, io: CliIo): Promise<void> {
  switch (command.kind) {
    case 'help':
      io.stdout.write(`${helpText(command.topic)}\n`);
      return;
    case 'version':
      io.stdout.write(`${await kadraVersion()}\n`);
      return;
    case 'browser-install': {
      let shown = -1;
      const executable = await installBrowser({
        location: command.project ? 'project' : 'machine',
        projectDir: io.cwd,
        onProgress: (done, total) => {
          const percent = total > 0 ? Math.floor((done / total) * 100) : 0;
          if (percent === shown) return;
          shown = percent;
          if (io.stderr.isTTY === true) {
            io.stderr.write(`\r\x1b[2KDownloading Chrome Headless Shell: ${String(percent)}%`);
          }
        },
      });
      if (shown >= 0 && io.stderr.isTTY === true) io.stderr.write('\r\x1b[2K');
      io.stdout.write(`Chrome Headless Shell is at ${executable}\n`);
      return;
    }
    case 'preview': {
      const preview = await startPreview({
        entry: path.resolve(io.cwd, command.entry),
        assetRoots: resolveRoots(command.assetRoots, io.cwd),
        ffmpegPath: command.ffmpegPath,
        ffprobePath: command.ffprobePath,
        port: command.port,
      });
      try {
        io.stdout.write(
          `Preview of ${command.entry} at ${preview.url}\nSaving a scene file reloads it. Press Ctrl+C to stop.\n`,
        );
        // Stopping is how a preview ends, so it is not a failure.
        await new Promise<void>((resolve) => {
          if (io.signal.aborted) resolve();
          io.signal.addEventListener('abort', () => {
            resolve();
          });
        });
      } finally {
        await preview.close();
      }
      return;
    }
    case 'bundle': {
      const built = await buildSite({
        entry: path.resolve(io.cwd, command.entry),
        outDir: path.resolve(io.cwd, command.outDir),
      });
      io.stdout.write(`Built ${command.entry} into ${command.outDir} (kadra ${built.kadra})\n`);
      return;
    }
    case 'compositions':
      await withSite(command, io, async (site, browser) => {
        const list = await listCompositions(site, { browser });
        if (command.json) {
          io.stdout.write(`${JSON.stringify(list, null, 2)}\n`);
          return;
        }
        if (list.length === 0) {
          io.stdout.write('The project exports no compositions.\n');
          return;
        }
        const width = Math.max(...list.map(({ id }) => id.length));
        for (const { id, metadata } of list) {
          const { width: w, height, fps, durationInFrames } = metadata;
          io.stdout.write(
            `${id.padEnd(width)}  ${String(w)}×${String(height)}  ${String(fps)} fps  ` +
              `${String(durationInFrames)} frames (${(durationInFrames / fps).toFixed(2)} s)\n`,
          );
        }
      });
      return;
    case 'still': {
      const props = await readProps(command.props, io.cwd, 'still');
      await withSite(command, io, async (site, browser) => {
        await renderStill({
          site,
          browser,
          composition: command.composition,
          props,
          frame: command.frame,
          alpha: command.alpha,
          output: path.resolve(io.cwd, command.output),
        });
      });
      io.stdout.write(
        `${command.output}: frame ${String(command.frame)} of ${command.composition}\n`,
      );
      return;
    }
    case 'render': {
      const props = await readProps(command.props, io.cwd, 'render');
      const started = performance.now();
      const progress = new ProgressLine(io.stderr, command.composition);
      const result = await withSite(command, io, async (site, browser) => {
        try {
          return await renderVideo({
            site,
            browser,
            composition: command.composition,
            props,
            output: path.resolve(io.cwd, command.output),
            codec: command.codec,
            alpha: command.alpha,
            crf: command.crf,
            imageFormat: command.imageFormat,
            jpegQuality: command.jpegQuality,
            concurrency: command.concurrency,
            range:
              command.from === undefined && command.duration === undefined
                ? undefined
                : { from: command.from, duration: command.duration },
            muted: command.muted,
            onProgress: (p) => {
              progress.update(p);
            },
            signal: io.signal,
          });
        } finally {
          progress.finish();
        }
      });
      const { width, height, fps } = result.metadata;
      const seconds = Math.round((performance.now() - started) / 1000);
      io.stdout.write(
        `${command.output}: ${String(result.frames)} frames, ${String(width)}×${String(height)}, ` +
          `${String(fps)} fps, ${result.hasAudio ? 'with sound' : 'no sound'}, in ${duration(seconds)}\n`,
      );
      return;
    }
  }
}

/**
 * Bundles the project and starts Chrome for `work`. Stopping closes Chrome, which fails
 * whatever is waiting on it; a video render also stops itself and deletes its file.
 */
async function withSite<T>(
  options: ProjectOptions,
  io: CliIo,
  work: (site: Site, browser: Browser) => Promise<T>,
): Promise<T> {
  const entry = path.resolve(io.cwd, options.entry);
  const media = {
    assetRoots: resolveRoots(options.assetRoots, io.cwd),
    ffmpegPath: options.ffmpegPath,
    ffprobePath: options.ffprobePath,
  };
  // A folder is a site built by kadra bundle, which renders without building again.
  const isFolder = (await stat(entry).catch(() => undefined))?.isDirectory() === true;
  const site = isFolder
    ? await serveSite({ dir: entry, ...media })
    : await bundle({ entry, ...media });
  try {
    io.signal.throwIfAborted();
    const browser = await launchBrowser({
      executablePath: options.chromePath,
      projectDir: io.cwd,
      network: options.network,
    });
    const stop = () => {
      void browser.close();
    };
    io.signal.addEventListener('abort', stop, { once: true });
    try {
      io.signal.throwIfAborted();
      return await work(site, browser);
    } finally {
      io.signal.removeEventListener('abort', stop);
      await browser.close();
    }
  } finally {
    await site.dispose();
  }
}

function resolveRoots(roots: AssetRoots, cwd: string): AssetRoots {
  return Object.fromEntries(
    Object.entries(roots).map(([name, dir]) => [name, path.resolve(cwd, dir)]),
  );
}

async function readProps(
  source: PropsSource,
  cwd: string,
  command: string,
): Promise<CompositionProps> {
  if (source === undefined) return {};
  let text: string;
  let where: string;
  if ('file' in source) {
    where = source.file;
    try {
      text = await readFile(path.resolve(cwd, source.file), 'utf8');
    } catch (error) {
      throw new Error(`Could not read the props file ${source.file}: ${message(error)}`, {
        cause: error,
      });
    }
  } else {
    where = '--props';
    text = source.json;
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch (error) {
    throw new UsageError(`${where} is not JSON: ${message(error)}`, command);
  }
  const props = Props.safeParse(parsed);
  if (!props.success || Array.isArray(parsed)) {
    throw new UsageError(`${where} must be a JSON object, like {"title":"Hello"}`, command);
  }
  return props.data;
}

function message(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
