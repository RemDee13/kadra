import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { RunningProcess } from '../process.ts';
import { runTool, startTool } from '../video/tools.ts';

export type Codec = 'h264' | 'prores' | 'prores-4444' | 'vp9' | 'gif' | 'png';

export interface EncoderSettings {
  codec: Codec;
  fps: number;
  /** Keep the alpha channel; only ProRes 4444, VP9, GIF and PNG have one. */
  alpha: boolean;
  /** The format of the frames coming in. */
  imageFormat: 'png' | 'jpeg';
  /** Quality for H.264 and VP9: lower is better. */
  crf: number | undefined;
}

const CODECS: Readonly<Record<Codec, { extensions: readonly string[]; alpha: boolean }>> = {
  h264: { extensions: ['.mp4', '.mov', '.mkv'], alpha: false },
  prores: { extensions: ['.mov'], alpha: false },
  'prores-4444': { extensions: ['.mov'], alpha: true },
  vp9: { extensions: ['.webm'], alpha: true },
  gif: { extensions: ['.gif'], alpha: true },
  png: { extensions: [], alpha: true },
};

export const CODEC_NAMES = Object.keys(CODECS) as Codec[];

const COLOR_TAGS = [
  '-color_primaries',
  'bt709',
  '-color_trc',
  'bt709',
  '-colorspace',
  'bt709',
  '-color_range',
  'tv',
];

/** Throws when the codec, the output name and the alpha setting do not go together. */
export function checkOutput(
  codec: Codec,
  output: string,
  alpha: boolean,
  imageFormat: 'png' | 'jpeg',
): void {
  const spec = Object.hasOwn(CODECS, codec) ? CODECS[codec] : undefined;
  if (!spec) {
    throw new RangeError(`Unknown codec "${codec}"; kadra has ${CODEC_NAMES.join(', ')}`);
  }
  if (alpha && !spec.alpha) {
    throw new RangeError(`${codec} has no alpha channel: use prores-4444, vp9, gif or png`);
  }
  if (alpha && imageFormat === 'jpeg') {
    throw new RangeError('JPEG frames have no alpha channel: use imageFormat "png"');
  }
  const extension = path.extname(output).toLowerCase();
  if (spec.extensions.length > 0 && !spec.extensions.includes(extension)) {
    throw new RangeError(
      `A ${codec} video goes in a ${spec.extensions.join(', ')} file, not "${path.basename(output)}"`,
    );
  }
}

/** Video encoding options after the input: the codec, its pixel format and colour tags. */
export function videoCodecArgs(settings: EncoderSettings): string[] {
  const { codec, alpha, crf } = settings;
  // RGB from Chrome to BT.709, limited range, as players expect.
  const toYuv = (format: string) => [
    '-vf',
    'scale=out_color_matrix=bt709:out_range=tv:flags=accurate_rnd+full_chroma_int,' +
      `format=${format},` +
      'setparams=range=tv:color_primaries=bt709:color_trc=bt709:colorspace=bt709',
  ];
  switch (codec) {
    case 'h264':
      return [
        ...toYuv('yuv420p'),
        '-c:v',
        'libx264',
        '-preset',
        'medium',
        '-crf',
        String(crf ?? 18),
        ...COLOR_TAGS,
      ];
    case 'prores':
      return [
        ...toYuv('yuv422p10le'),
        '-c:v',
        'prores_ks',
        '-profile:v',
        '3',
        '-vendor',
        'apl0',
        ...COLOR_TAGS,
      ];
    case 'prores-4444':
      return [
        ...toYuv(alpha ? 'yuva444p10le' : 'yuv444p10le'),
        '-c:v',
        'prores_ks',
        '-profile:v',
        '4',
        '-vendor',
        'apl0',
        ...(alpha ? ['-alpha_bits', '16'] : []),
        ...COLOR_TAGS,
      ];
    case 'vp9':
      return [
        ...toYuv(alpha ? 'yuva420p' : 'yuv420p'),
        '-c:v',
        'libvpx-vp9',
        '-crf',
        String(crf ?? 30),
        '-b:v',
        '0',
        '-row-mt',
        '1',
        // libvpx cannot keep alpha with alternate reference frames.
        ...(alpha ? ['-auto-alt-ref', '0'] : []),
        ...COLOR_TAGS,
      ];
    case 'gif':
      // GIF frames go to a lossless file first: the palette is built from all of them.
      return ['-c:v', 'ffv1', '-pix_fmt', 'bgra'];
    case 'png':
      return [];
  }
}

// Browsers stretch a GIF frame shorter than 2/100 s to 1/10 s, so faster video plays slow.
const GIF_MAX_FPS = 50;

/**
 * The two ffmpeg commands that turn the lossless `frames` file into a GIF: one builds a
 * palette from every frame, the other maps the frames onto it. One palette for the whole
 * GIF keeps colours from flickering between frames.
 */
export function gifArgs(
  settings: Pick<EncoderSettings, 'fps' | 'alpha'>,
  frames: string,
  palette: string,
  output: string,
): { palette: string[]; gif: string[] } {
  const { fps, alpha } = settings;
  const step = Math.ceil(fps / GIF_MAX_FPS);
  const rate = step > 1 ? `fps=${String(fps)}/${String(step)},` : '';
  const quiet = ['-hide_banner', '-nostdin', '-nostats', '-loglevel', 'error', '-y'];
  return {
    palette: [
      ...quiet,
      '-i',
      frames,
      '-vf',
      `${rate}palettegen=stats_mode=diff:reserve_transparent=${alpha ? '1' : '0'}`,
      '-frames:v',
      '1',
      '-update',
      '1',
      palette,
    ],
    gif: [
      ...quiet,
      '-i',
      frames,
      '-i',
      palette,
      '-lavfi',
      `[0:v]${rate}null[v];[v][1:v]paletteuse=dither=sierra2_4a:diff_mode=rectangle`,
      '-loop',
      '0',
      output,
    ],
  };
}

/** The whole ffmpeg command that reads frames from stdin and writes the video. */
export function encoderArgs(settings: EncoderSettings, output: string): string[] {
  return [
    '-hide_banner',
    '-nostdin',
    '-nostats',
    '-loglevel',
    'error',
    '-y',
    '-f',
    'image2pipe',
    '-framerate',
    String(settings.fps),
    '-c:v',
    settings.imageFormat === 'jpeg' ? 'mjpeg' : 'png',
    '-i',
    'pipe:0',
    ...videoCodecArgs(settings),
    ...(path.extname(output).toLowerCase() === '.mp4' ? ['-movflags', '+faststart'] : []),
    '-an',
    output,
  ];
}

/** Takes frames in order and turns them into a file. */
export interface FrameSink {
  write(frame: number, image: Buffer): Promise<void>;
  /** Waits until the output is complete. */
  finish(): Promise<void>;
  /** Stops at once and deletes what was written. */
  abort(): Promise<void>;
}

const STDERR_KEPT = 4_096;

/** One ffmpeg process that encodes the frames written to it. */
export async function startEncoder(
  ffmpegPath: string,
  settings: EncoderSettings,
  output: string,
): Promise<FrameSink> {
  const child: RunningProcess = await startTool(
    ffmpegPath,
    'ffmpeg',
    'ffmpegPath',
    encoderArgs(settings, output),
    ['pipe', 'ignore', 'pipe'],
  );
  const [stdin, , stderr] = child.stdio;
  if (!stdin || !stderr) throw new Error('ffmpeg: no input stream');
  let errors = '';
  stderr.on('data', (chunk: Buffer) => {
    errors = (errors + chunk.toString('utf8')).slice(-STDERR_KEPT);
  });
  // Writes to a closed pipe fail; the exit status below says why.
  stdin.on('error', () => undefined);
  const failure = async () => {
    const status = await child.exited;
    return new Error(
      `ffmpeg could not encode ${output} (exit code ${String(status.code)}): ${errors.trim() || 'no message'}`,
    );
  };
  return {
    async write(_frame, image) {
      if (child.hasExited || stdin.destroyed) throw await failure();
      if (!stdin.write(image)) {
        await new Promise<void>((resolve) => {
          const done = () => {
            stdin.off('drain', done);
            stdin.off('close', done);
            resolve();
          };
          stdin.on('drain', done);
          stdin.on('close', done);
        });
      }
    },
    async finish() {
      stdin.end();
      const status = await child.exited;
      if (status.code !== 0) throw await failure();
    },
    async abort() {
      stdin.destroy();
      await child.stop(1_000);
      await rm(output, { force: true });
    },
  };
}

/** Encodes the frames to a lossless file, then turns that into a GIF at `output`. */
export async function startGifEncoder(
  ffmpegPath: string,
  settings: EncoderSettings,
  output: string,
): Promise<FrameSink> {
  const dir = await mkdtemp(path.join(tmpdir(), 'kadra-gif-'));
  const frames = path.join(dir, 'frames.mkv');
  const removeDir = () => rm(dir, { recursive: true, force: true });
  let encoder: FrameSink;
  try {
    encoder = await startEncoder(ffmpegPath, settings, frames);
  } catch (error) {
    await removeDir();
    throw error;
  }
  return {
    write: (frame, image) => encoder.write(frame, image),
    async finish() {
      try {
        await encoder.finish();
        const args = gifArgs(settings, frames, path.join(dir, 'palette.png'), output);
        for (const pass of [args.palette, args.gif]) {
          const { code, stderr } = await runTool(ffmpegPath, 'ffmpeg', 'ffmpegPath', pass);
          if (code !== 0) {
            throw new Error(
              `ffmpeg could not write ${output} (exit code ${String(code)}): ${stderr.trim() || 'no message'}`,
            );
          }
        }
      } finally {
        await removeDir();
      }
    },
    async abort() {
      await encoder.abort();
      await removeDir();
      await rm(output, { force: true });
    },
  };
}

/** Writes each frame as `frame-000123.png` in the `output` folder. */
export async function startPngSequence(output: string): Promise<FrameSink> {
  await mkdir(output, { recursive: true });
  const written: string[] = [];
  return {
    async write(frame, image) {
      const file = path.join(output, `frame-${String(frame).padStart(6, '0')}.png`);
      await writeFile(file, image);
      written.push(file);
    },
    finish: () => Promise.resolve(),
    async abort() {
      await Promise.all(written.map((file) => rm(file, { force: true })));
    },
  };
}
