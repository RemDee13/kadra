import { randomBytes } from 'node:crypto';
import { mkdir, mkdtemp, rename, rm } from 'node:fs/promises';
import { availableParallelism, tmpdir } from 'node:os';
import path from 'node:path';
import type { Page } from './browser/page.ts';
import { siteInternals, type Site } from './bundle.ts';
import { availableMemory, defaultConcurrency } from './render/concurrency.ts';
import {
  checkOutput,
  startEncoder,
  startGifEncoder,
  startPngSequence,
  type Codec,
  type FrameSink,
} from './render/encoder.ts';
import { mixClips, mixInputArgs, writeMix } from './render/mix.ts';
import { FrameScheduler } from './render/scheduler.ts';
import {
  checkHoldTimeout,
  compositionMetadata,
  openSitePage,
  showFrame,
  toJsonData,
  withBrowser,
  type BrowserChoice,
  type CompositionMetadata,
  type CompositionProps,
  type FrameSound,
} from './render/site-page.ts';
import { soundClips } from './render/sound-clips.ts';
import { runTool } from './video/tools.ts';

export type { Codec } from './render/encoder.ts';

export interface RenderVideoOptions extends BrowserChoice {
  site: Site;
  composition: string;
  /** Merged over the composition's default props. */
  props?: CompositionProps | undefined;
  /**
   * The file to write: `.mp4`, `.mov` or `.mkv` for H.264, `.mov` for ProRes, `.webm` for
   * VP9, `.gif` for GIF. For a PNG sequence, the folder to write `frame-000000.png` files to.
   */
  output: string;
  /** Default: `'h264'`. */
  codec?: Codec | undefined;
  /**
   * Keep transparency: ProRes 4444, VP9, GIF and PNG only. GIF pixels are either clear or
   * opaque. Default: false, frames are on white.
   */
  alpha?: boolean | undefined;
  /** H.264 and VP9 quality: lower is better and bigger. Default: 18 for H.264, 30 for VP9. */
  crf?: number | undefined;
  /**
   * How frames leave Chrome. PNG is lossless; JPEG may be faster but loses a little detail
   * before the video codec loses more. Default: `'png'`.
   */
  imageFormat?: 'png' | 'jpeg' | undefined;
  /** JPEG quality, 0 to 100. Default: 90. */
  jpegQuality?: number | undefined;
  /**
   * Tabs drawing frames at once. Default: half the CPU cores, fewer when free memory is
   * short, at most 8.
   */
  concurrency?: number | undefined;
  /** Render only part of the composition. Default: all of it. */
  range?: { from?: number | undefined; duration?: number | undefined } | undefined;
  /** Leave the sound out. */
  muted?: boolean | undefined;
  /** How long one hold may keep a frame. Default: 30 s. */
  holdTimeoutMs?: number | undefined;
  onProgress?: ((progress: RenderProgress) => void) | undefined;
  /** Stops the render and deletes what it wrote. */
  signal?: AbortSignal | undefined;
}

export interface RenderProgress {
  stage: 'frames' | 'audio' | 'done';
  /** Frames Chrome has drawn. */
  renderedFrames: number;
  /** Frames written to the output. */
  encodedFrames: number;
  totalFrames: number;
}

export interface RenderVideoResult {
  output: string;
  metadata: CompositionMetadata;
  /** The first frame rendered and how many. */
  from: number;
  frames: number;
  /** Whether the output has a sound track (for a PNG sequence: an `audio.wav`). */
  hasAudio: boolean;
}

interface Drawn {
  image: Buffer;
  sounds: FrameSound[];
}

/** Renders a composition, or part of it, to a video file or a PNG sequence. */
export async function renderVideo(options: RenderVideoOptions): Promise<RenderVideoResult> {
  const { site, composition, signal } = options;
  const codec = options.codec ?? 'h264';
  const alpha = options.alpha === true;
  const imageFormat = options.imageFormat ?? 'png';
  const props = toJsonData(options.props ?? {});
  const holdTimeoutMs = checkHoldTimeout(options.holdTimeoutMs);
  checkOutput(codec, options.output, alpha, imageFormat);
  if (options.concurrency !== undefined) checkCount('concurrency', options.concurrency, 1);
  const internals = siteInternals(site);
  signal?.throwIfAborted();

  return withBrowser(options, async (browser) => {
    const pages: Page[] = [];
    const temporary: string[] = [];
    let sink: FrameSink | undefined;
    let succeeded = false;
    try {
      const first = await openSitePage(site, browser);
      pages.push(first);
      const metadata = await compositionMetadata(first, composition, props);
      const { from, count } = frameRange(options.range, metadata.durationInFrames);
      const concurrency = Math.min(
        options.concurrency ?? defaultConcurrency(availableParallelism(), await availableMemory()),
        count,
      );
      const more = await Promise.allSettled(
        Array.from({ length: concurrency - 1 }, () => openSitePage(site, browser)),
      );
      for (const opened of more) if (opened.status === 'fulfilled') pages.push(opened.value);
      const failed = more.find((opened) => opened.status === 'rejected');
      if (failed) throw failed.reason;
      await Promise.all(pages.map((page) => page.setSize(metadata)));
      signal?.throwIfAborted();

      const output = path.resolve(options.output);
      const video = codec === 'png' ? output : partialPath(output);
      if (codec !== 'png') {
        await mkdir(path.dirname(output), { recursive: true });
        temporary.push(video);
      }
      const settings = { codec, fps: metadata.fps, alpha, imageFormat, crf: options.crf };
      sink =
        codec === 'png'
          ? await startPngSequence(output)
          : codec === 'gif'
            ? await startGifEncoder(internals.ffmpegPath, settings, video)
            : await startEncoder(internals.ffmpegPath, settings, video);

      const progress: RenderProgress = {
        stage: 'frames',
        renderedFrames: 0,
        encodedFrames: 0,
        totalFrames: count,
      };
      const report = () => options.onProgress?.({ ...progress });
      // Each tab may run this far ahead of the encoder; more only costs memory.
      const scheduler = new FrameScheduler<Drawn>(count, concurrency * 2);
      const stop = () => {
        scheduler.fail(signal?.reason ?? new Error('The render was stopped'));
      };
      signal?.addEventListener('abort', stop, { once: true });
      const draw = async (page: Page) => {
        try {
          for (let position = await scheduler.take(); position !== undefined;) {
            const frame = from + position;
            const sounds = await showFrame(page, composition, props, frame, holdTimeoutMs);
            const image = await page.screenshot({
              alpha,
              format: imageFormat,
              quality: options.jpegQuality,
              // A PNG sequence is the delivered file, so it is worth compressing well.
              fast: codec !== 'png',
            });
            scheduler.put(position, { image, sounds });
            progress.renderedFrames += 1;
            report();
            position = await scheduler.take();
          }
        } catch (error) {
          scheduler.fail(error);
        }
      };
      const drawing = pages.map((page) => draw(page));
      const sounds: FrameSound[][] = [];
      try {
        let position = 0;
        for await (const drawn of scheduler.ordered()) {
          await sink.write(from + position, drawn.image);
          sounds.push(drawn.sounds);
          position += 1;
          progress.encodedFrames += 1;
          report();
        }
        await Promise.all(drawing);
      } catch (error) {
        scheduler.fail(error);
        throw error;
      } finally {
        signal?.removeEventListener('abort', stop);
      }
      await sink.finish();
      signal?.throwIfAborted();

      let hasAudio = false;
      // A GIF has no sound track.
      const clips =
        options.muted === true || codec === 'gif' ? [] : soundClips(sounds, metadata.fps);
      if (clips.length > 0) {
        progress.stage = 'audio';
        report();
        const mix = await mixClips(clips, {
          ffmpegPath: internals.ffmpegPath,
          fps: metadata.fps,
          frameCount: count,
          resolveUrl: (url) => internals.resolveUrl(url),
          probe: (file) => internals.frames.probe(file),
          signal,
        });
        if (mix) {
          const dir = await mkdtemp(path.join(tmpdir(), 'kadra-mix-'));
          temporary.push(dir);
          const mixFile = await writeMix(mix, dir);
          signal?.throwIfAborted();
          if (codec === 'png') {
            await ffmpeg(internals.ffmpegPath, [
              ...mixInputArgs(mixFile),
              '-c:a',
              'pcm_s24le',
              path.join(output, 'audio.wav'),
            ]);
          } else {
            const muxed = partialPath(output);
            temporary.push(muxed);
            await ffmpeg(internals.ffmpegPath, [
              '-i',
              video,
              ...mixInputArgs(mixFile),
              '-map',
              '0:v:0',
              '-map',
              '1:a:0',
              '-c:v',
              'copy',
              ...audioCodecArgs(output),
              ...(path.extname(output).toLowerCase() === '.mp4' ? ['-movflags', '+faststart'] : []),
              muxed,
            ]);
            await rename(muxed, output);
          }
          hasAudio = true;
        }
      }
      if (codec !== 'png' && !hasAudio) await rename(video, output);
      progress.stage = 'done';
      report();
      succeeded = true;
      return { output, metadata, from, frames: count, hasAudio };
    } finally {
      // Closing the tabs first fails any frame still waiting in Chrome.
      await Promise.all(pages.map((page) => page.close().catch(() => undefined)));
      if (!succeeded) await sink?.abort().catch(() => undefined);
      await Promise.all(temporary.map((file) => rm(file, { recursive: true, force: true })));
    }
  });
}

function checkCount(name: string, value: number, min: number): void {
  if (!Number.isInteger(value) || value < min) {
    throw new RangeError(
      `${name} must be an integer of ${String(min)} or more, got ${String(value)}`,
    );
  }
}

function frameRange(
  range: RenderVideoOptions['range'],
  durationInFrames: number,
): { from: number; count: number } {
  const from = range?.from ?? 0;
  checkCount('range.from', from, 0);
  const count = range?.duration ?? durationInFrames - from;
  checkCount('range.duration', count, 1);
  if (from + count > durationInFrames) {
    throw new RangeError(
      `range ends at frame ${String(from + count)}, after the composition's ${String(durationInFrames)} frames`,
    );
  }
  return { from, count };
}

/** A hidden file beside `output`, so the finished file can be renamed into place. */
function partialPath(output: string): string {
  const extension = path.extname(output);
  const name = path.basename(output, extension);
  return path.join(
    path.dirname(output),
    `.${name}.${randomBytes(4).toString('hex')}.partial${extension}`,
  );
}

/** Sound as each container is usually delivered: PCM next to ProRes, Opus in WebM. */
function audioCodecArgs(output: string): string[] {
  switch (path.extname(output).toLowerCase()) {
    case '.mov':
      return ['-c:a', 'pcm_s24le'];
    case '.webm':
      return ['-c:a', 'libopus', '-b:a', '192k'];
    default:
      return ['-c:a', 'aac', '-b:a', '320k'];
  }
}

async function ffmpeg(command: string, args: readonly string[]): Promise<void> {
  const { code, stderr } = await runTool(command, 'ffmpeg', 'ffmpegPath', [
    '-hide_banner',
    '-nostdin',
    '-nostats',
    '-loglevel',
    'error',
    '-y',
    ...args,
  ]);
  if (code !== 0) {
    throw new Error(`ffmpeg failed (exit code ${String(code)}): ${stderr.trim() || 'no message'}`);
  }
}
