import type { Readable } from 'node:stream';
import { createInterface } from 'node:readline';
import type { RunningProcess } from '../process.ts';
import { INPUT_FORMAT_ARGS, inputPath, startTool, withInput, type MediaInput } from './tools.ts';
import type { VideoStreamInfo } from './probe.ts';

export interface DecodedFrame {
  /** Seconds from the start of the source. */
  time: number;
  width: number;
  height: number;
  /** RGBA, four bytes per pixel, rows top to bottom. */
  data: Buffer;
}

interface FrameInfo {
  pts: number;
  width: number;
  height: number;
}

const TIME_BASE = /config in time_base: (\d+)\/(\d+)/;
const FRAME = /\bn:\s*\d+\s+pts:\s*(-?\d+)\s.*?\bs:(\d+)x(\d+)/;
const STDERR_LINES_KEPT = 20;
// ffmpeg's fps filter gives a frame that starts exactly halfway through an output frame
// to the next one. Times here are sums of floats, so "exactly" needs some slack.
const SAME_TIME_S = 1e-6;

/**
 * HDR to SDR: linear light, BT.709 primaries, the hable curve without desaturation, then
 * BT.709 TV-range YUV at 10 bits, which `scale` then reads like any SDR source.
 */
export function toneMapFilters(alpha: boolean): string[] {
  return [
    'zscale=t=linear:npl=100',
    `format=${alpha ? 'gbrapf32le' : 'gbrpf32le'}`,
    'zscale=p=bt709',
    'tonemap=hable:desat=0',
    'zscale=t=bt709:m=bt709:r=tv',
    `format=${alpha ? 'yuva444p10le' : 'yuv444p10le'}`,
  ];
}

/** The ffmpeg arguments that decode `file` from `start` seconds to RGBA on stdout. */
export function decoderArgs(file: string, video: VideoStreamInfo, start: number): string[] {
  const { matrix, range } = video.color;
  // The same conversion as a plain ffmpeg render: scale to planar RGB first, so the
  // values match it byte for byte, then repack as RGBA for the canvas.
  const filters = [
    'showinfo',
    ...(video.hdr === 'tone-map' ? toneMapFilters(video.alpha) : []),
    `scale=in_color_matrix=${matrix}:in_range=${range}:flags=accurate_rnd+full_chroma_int`,
    `format=${video.alpha ? 'gbrap' : 'gbrp'}`,
    'format=rgba',
  ];
  return [
    '-hide_banner',
    '-nostdin',
    '-nostats',
    '-loglevel',
    'info',
    ...INPUT_FORMAT_ARGS,
    // Some files cannot seek even to their own start (FLV without an index), and then
    // ffmpeg gives no frames at all; from the start, there is nothing to seek.
    ...(start > 0 ? ['-ss', start.toFixed(6)] : []),
    ...video.inputOptions,
    '-i',
    file,
    '-map',
    '0:v:0',
    '-an',
    '-sn',
    '-dn',
    '-vf',
    filters.join(','),
    '-fps_mode',
    'passthrough',
    '-f',
    'rawvideo',
    'pipe:1',
  ];
}

/** Parses showinfo's lines into frame timestamps and sizes, in order. */
export class ShowinfoParser {
  #timeBase: number | undefined;
  readonly frames: FrameInfo[] = [];

  /** Returns true when the line was showinfo's. */
  push(line: string): boolean {
    if (!line.includes('Parsed_showinfo')) return false;
    const base = TIME_BASE.exec(line);
    if (base) {
      this.#timeBase = Number(base[1]) / Number(base[2]);
      return true;
    }
    const frame = FRAME.exec(line);
    if (frame && this.#timeBase !== undefined) {
      this.frames.push({
        pts: Number(frame[1]) * this.#timeBase,
        width: Number(frame[2]),
        height: Number(frame[3]),
      });
    }
    return true;
  }
}

/**
 * One ffmpeg process that decodes a source forwards from `start`. It reads ahead by one
 * frame, so it knows when the frame it holds stops being the current one.
 */
export class Decoder {
  readonly file: string;
  readonly start: number;
  lastUsed = 0;
  /** Requests using the decoder now; it is not closed to make room while in use. */
  busy = 0;
  readonly #process: RunningProcess;
  readonly #frames: AsyncGenerator<DecodedFrame>;
  #current: DecodedFrame | undefined;
  #next: DecodedFrame | undefined;
  #ended = false;

  private constructor(
    file: string,
    start: number,
    process: RunningProcess,
    frames: AsyncGenerator<DecodedFrame>,
  ) {
    this.file = file;
    this.start = start;
    this.#process = process;
    this.#frames = frames;
  }

  static async open(
    file: MediaInput,
    video: VideoStreamInfo,
    start: number,
    ffmpegPath: string,
  ): Promise<Decoder> {
    const child = await withInput(file, (name, fd) =>
      startTool(ffmpegPath, 'ffmpeg', 'ffmpegPath', decoderArgs(name, video, start), [
        'ignore',
        'pipe',
        'pipe',
        ...(fd === undefined ? [] : [fd]),
      ]),
    );
    const [, stdout, stderr] = child.stdio;
    if (!stdout || !stderr) throw new Error('ffmpeg: no output streams');
    return new Decoder(inputPath(file), start, child, readFrames(start, stdout, stderr));
  }

  /** Whether the frame for `before` is still ahead of this decoder, or the one it holds. */
  canReach(before: number): boolean {
    return this.#current === undefined
      ? this.start < before
      : this.#current.time < before - SAME_TIME_S;
  }

  /** How far the decoder would have to read to reach `before`, in seconds. */
  distanceTo(before: number): number {
    return before - (this.#current?.time ?? this.start);
  }

  /**
   * The last frame that starts before `before`: the source frame on screen at that
   * moment. After the end of the source it is the last frame. `undefined` if the decoder
   * gave no frame at all. Calls must not overlap.
   */
  async frameBefore(before: number): Promise<DecodedFrame | undefined> {
    if (this.#current === undefined) this.#current = await this.#read();
    this.#next ??= await this.#read();
    while (this.#next && this.#next.time < before - SAME_TIME_S) {
      this.#current = this.#next;
      this.#next = await this.#read();
    }
    return this.#current;
  }

  async close(): Promise<void> {
    await this.#frames.return(undefined).catch(() => undefined);
    await this.#process.stop(1_000);
  }

  async #read(): Promise<DecodedFrame | undefined> {
    if (this.#ended) return undefined;
    const result = await this.#frames.next();
    if (result.done) {
      this.#ended = true;
      const status = await this.#process.exited;
      if (status.code !== 0 && status.signal === null) {
        throw new Error(`ffmpeg could not decode ${this.file} (exit code ${String(status.code)})`);
      }
      return undefined;
    }
    return result.value;
  }
}

async function* readFrames(
  start: number,
  stdout: Readable,
  stderr: Readable,
): AsyncGenerator<DecodedFrame> {
  const parser = new ShowinfoParser();
  const messages: string[] = [];
  let wake: (() => void) | undefined;
  let stderrEnded = false;
  const lines = createInterface({ input: stderr, crlfDelay: Infinity });
  lines.on('line', (line) => {
    if (!parser.push(line)) {
      messages.push(line);
      if (messages.length > STDERR_LINES_KEPT) messages.shift();
    }
    wake?.();
  });
  lines.on('close', () => {
    stderrEnded = true;
    wake?.();
  });

  const infoFor = async (index: number): Promise<FrameInfo> => {
    for (;;) {
      const info = parser.frames[index];
      if (info) return info;
      if (stderrEnded) {
        throw new Error(`ffmpeg gave a frame without its timestamp: ${messages.join('\n')}`);
      }
      await new Promise<void>((resolve) => {
        wake = resolve;
      });
    }
  };

  const stderrClosed = async (): Promise<void> => {
    while (!stderrEnded) {
      await new Promise<void>((resolve) => {
        wake = resolve;
      });
    }
  };

  let index = 0;
  let info: FrameInfo | undefined;
  let frame: Buffer | undefined;
  let filled = 0;
  for await (const received of stdout) {
    let chunk = received as Buffer;
    while (chunk.length > 0) {
      if (!frame || !info) {
        info = await infoFor(index);
        frame = Buffer.allocUnsafe(info.width * info.height * 4);
        filled = 0;
      }
      const count = Math.min(chunk.length, frame.length - filled);
      chunk.copy(frame, filled, 0, count);
      filled += count;
      chunk = chunk.subarray(count);
      if (filled === frame.length) {
        yield { time: start + info.pts, width: info.width, height: info.height, data: frame };
        frame = undefined;
        index += 1;
      }
    }
  }
  if (frame) throw new Error('ffmpeg stopped in the middle of a frame');
  if (index === 0) {
    // ffmpeg's last words may still be on their way when stdout ends.
    await stderrClosed();
    const error = decodeError(messages);
    if (error) throw error;
  }
}

/** Why ffmpeg gave no frame, from the last lines it wrote; `undefined` if they don't say. */
export function decodeError(messages: readonly string[]): Error | undefined {
  if (messages.some((line) => line.includes("No such filter: 'zscale'"))) {
    return new Error(
      'This ffmpeg has no zscale filter, which kadra needs to turn HDR video into SDR. ' +
        'Use an ffmpeg built with zimg (--enable-libzimg)',
    );
  }
  const errors = messages.filter((line) => /error|invalid|no such|not/i.test(line));
  return errors.length > 0 ? new Error(errors.join('\n')) : undefined;
}
