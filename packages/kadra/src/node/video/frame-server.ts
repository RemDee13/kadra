import { Decoder, type DecodedFrame } from './decoder.ts';
import { probeMedia, type MediaInfo } from './probe.ts';

export interface FrameServerOptions {
  /** Default: `ffmpeg` on the PATH. */
  ffmpegPath?: string | undefined;
  /** Default: `ffprobe` on the PATH. */
  ffprobePath?: string | undefined;
  /** ffmpeg processes kept open at once, across all sources. Default: 4. */
  maxDecoders?: number | undefined;
}

// Reading on is cheaper than a new seek up to about this far ahead.
const MAX_READ_AHEAD_S = 3;
// ffmpeg drops the frames before the seek point, so the decoder starts a little earlier
// to keep the frame still on screen at the wanted time.
const SEEK_MARGIN_S = 1;

/**
 * Video frames for the render page. ffmpeg decodes each source forwards, and open
 * decoders are reused, so frames in order cost one decode each.
 */
export class FrameServer {
  readonly #ffmpegPath: string;
  readonly #ffprobePath: string;
  readonly #maxDecoders: number;
  readonly #probes = new Map<string, Promise<MediaInfo>>();
  // One request per file at a time: a decoder only moves forwards, so two requests
  // sharing it must not interleave.
  readonly #locks = new Map<string, Promise<unknown>>();
  #decoders: Decoder[] = [];
  #closed = false;

  constructor(options: FrameServerOptions = {}) {
    this.#ffmpegPath = options.ffmpegPath ?? 'ffmpeg';
    this.#ffprobePath = options.ffprobePath ?? 'ffprobe';
    this.#maxDecoders = options.maxDecoders ?? 4;
  }

  probe(file: string): Promise<MediaInfo> {
    let probe = this.#probes.get(file);
    if (!probe) {
      probe = probeMedia(file, this.#ffprobePath);
      this.#probes.set(file, probe);
      probe.catch(() => this.#probes.delete(file));
    }
    return probe;
  }

  /** The frame of `file` on screen just before `before` seconds of it. */
  frame(file: string, before: number): Promise<DecodedFrame> {
    if (!Number.isFinite(before) || before <= 0) {
      return Promise.reject(new RangeError(`Frame time must be above 0, got ${String(before)}`));
    }
    const result = (this.#locks.get(file) ?? Promise.resolve()).then(() =>
      this.#frame(file, before),
    );
    const settled = result.catch(() => undefined);
    this.#locks.set(file, settled);
    void settled.then(() => {
      if (this.#locks.get(file) === settled) this.#locks.delete(file);
    });
    return result;
  }

  async close(): Promise<void> {
    this.#closed = true;
    const decoders = this.#decoders;
    this.#decoders = [];
    await Promise.all(decoders.map((decoder) => decoder.close()));
  }

  async #frame(file: string, before: number): Promise<DecodedFrame> {
    if (this.#closed) throw new Error('The frame server is closed');
    const { video, duration } = await this.probe(file);
    if (!video) throw new Error(`${file} has no video stream`);
    let decoder = this.#reuse(file, before);
    let start = Math.max(0, Math.min(before, duration ?? before) - SEEK_MARGIN_S);
    for (;;) {
      if (!decoder) {
        const from = start;
        decoder = await this.#open(() => Decoder.open(file, video, from, this.#ffmpegPath));
      }
      decoder.lastUsed = performance.now();
      decoder.busy += 1;
      let frame;
      try {
        frame = await decoder.frameBefore(before);
      } catch (error) {
        await this.#drop(decoder);
        throw error;
      } finally {
        decoder.busy -= 1;
      }
      if (frame) return frame;
      // Nothing after the seek point: the source is shorter than it said. Look earlier.
      await this.#drop(decoder);
      decoder = undefined;
      if (start === 0) throw new Error(`ffmpeg decoded no frame of ${file}`);
      start = Math.max(0, start - 10);
    }
  }

  #reuse(file: string, before: number): Decoder | undefined {
    let best: Decoder | undefined;
    for (const decoder of this.#decoders) {
      if (decoder.file !== file || !decoder.canReach(before)) continue;
      const distance = decoder.distanceTo(before);
      if (distance > MAX_READ_AHEAD_S) continue;
      if (!best || distance < best.distanceTo(before)) best = decoder;
    }
    return best;
  }

  async #open(open: () => Promise<Decoder>): Promise<Decoder> {
    for (;;) {
      const idle = this.#decoders.filter((decoder) => decoder.busy === 0);
      if (this.#decoders.length < this.#maxDecoders || idle.length === 0) break;
      await this.#drop(idle.reduce((a, b) => (a.lastUsed <= b.lastUsed ? a : b)));
    }
    const decoder = await open();
    if (this.#closed) {
      await decoder.close();
      throw new Error('The frame server is closed');
    }
    this.#decoders.push(decoder);
    return decoder;
  }

  async #drop(decoder: Decoder): Promise<void> {
    this.#decoders = this.#decoders.filter((other) => other !== decoder);
    await decoder.close();
  }
}
