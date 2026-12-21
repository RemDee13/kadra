import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { MediaInfo } from '../video/probe.ts';
import {
  INPUT_FORMAT_ARGS,
  inputPath,
  runTool,
  withInput,
  type MediaInput,
} from '../video/tools.ts';
import { clipGains, frameSample, tempoFilters, type SoundClip } from './sound-clips.ts';

export const SAMPLE_RATE = 48_000;
export const CHANNELS = 2;

export interface MixOptions {
  ffmpegPath: string;
  fps: number;
  /** Frames in the render. */
  frameCount: number;
  /** The file behind a URL the site serves. */
  resolveUrl(url: string): Promise<MediaInput | undefined>;
  probe(file: MediaInput): Promise<MediaInfo>;
  signal?: AbortSignal | undefined;
}

/**
 * The filters that put a source's sound on the render's clock and channels; the preview
 * plays it through the same ones.
 */
export function sourceFilters(channels: number | undefined): string[] {
  return [
    // ffmpeg would spread mono over two channels 3 dB quieter; a mono file plays at full level.
    ...(channels === 1 ? ['pan=stereo|c0=c0|c1=c0'] : []),
    // Pads a source that starts late, so its sound stays at the time the scene asked for.
    `aresample=${String(SAMPLE_RATE)}:async=1:first_pts=0`,
  ];
}

/** The ffmpeg arguments that decode the part of `file` a clip plays, as stereo float PCM. */
export function clipDecodeArgs(
  file: string,
  clip: SoundClip,
  fps: number,
  channels: number | undefined,
): string[] {
  const length = (clip.volumes.length / fps) * clip.speed;
  const filters = [
    ...sourceFilters(channels),
    `atrim=start=${String(clip.sourceTime)}:end=${String(clip.sourceTime + length)}`,
    'asetpts=PTS-STARTPTS',
    ...tempoFilters(clip.speed),
  ];
  return [
    '-hide_banner',
    '-nostdin',
    '-nostats',
    '-loglevel',
    'error',
    ...INPUT_FORMAT_ARGS,
    '-i',
    file,
    '-map',
    '0:a:0',
    '-af',
    filters.join(','),
    '-ac',
    String(CHANNELS),
    '-ar',
    String(SAMPLE_RATE),
    '-f',
    'f32le',
    'pipe:1',
  ];
}

/**
 * Mixes the clips into one stereo track of the render's length, as interleaved floats.
 * `undefined` when no clip has sound to play.
 */
export async function mixClips(
  clips: readonly SoundClip[],
  options: MixOptions,
): Promise<Float32Array | undefined> {
  const { fps } = options;
  const mix = new Float32Array(frameSample(options.frameCount, fps, SAMPLE_RATE) * CHANNELS);
  let audible = false;
  const info = new Map<string, Promise<MediaInfo>>();
  for (const clip of clips) {
    options.signal?.throwIfAborted();
    const file = await options.resolveUrl(clip.src);
    if (file === undefined) {
      throw new Error(
        `Sound ${clip.src} is not served by kadra: use assetUrl() or import the file`,
      );
    }
    let probed = info.get(inputPath(file));
    if (!probed) {
      probed = options.probe(file);
      info.set(inputPath(file), probed);
    }
    const { hasAudio, audioChannels } = await probed;
    // A video without a sound track plays nothing, like a muted one.
    if (!hasAudio) continue;
    const { code, stdout, stderr } = await withInput(file, (name, fd) =>
      runTool(
        options.ffmpegPath,
        'ffmpeg',
        'ffmpegPath',
        clipDecodeArgs(name, clip, fps, audioChannels),
        fd,
      ),
    );
    if (code !== 0) {
      throw new Error(
        `ffmpeg could not decode the sound of ${inputPath(file)}: ${stderr.trim() || `exit code ${String(code)}`}`,
      );
    }
    const samples = floats(stdout);
    const gains = clipGains(clip, fps, SAMPLE_RATE);
    const offset = frameSample(clip.start, fps, SAMPLE_RATE) * CHANNELS;
    // The decoded sound may run a few samples short of the clip, e.g. at the source's end.
    const count = Math.min(gains.length, Math.floor(samples.length / CHANNELS));
    for (let index = 0; index < count; index += 1) {
      const gain = gains[index] ?? 0;
      for (let channel = 0; channel < CHANNELS; channel += 1) {
        const at = offset + index * CHANNELS + channel;
        mix[at] = (mix[at] ?? 0) + (samples[index * CHANNELS + channel] ?? 0) * gain;
      }
    }
    if (count > 0) audible = true;
  }
  return audible ? mix : undefined;
}

/** Little-endian floats as ffmpeg wrote them; every platform kadra runs on is little-endian. */
function floats(bytes: Buffer): Float32Array {
  const count = Math.floor(bytes.byteLength / Float32Array.BYTES_PER_ELEMENT);
  // A small Buffer may sit in Node's shared pool at an offset floats cannot start at.
  if (bytes.byteOffset % Float32Array.BYTES_PER_ELEMENT === 0) {
    return new Float32Array(bytes.buffer, bytes.byteOffset, count);
  }
  return new Float32Array(new Uint8Array(bytes.subarray(0, count * 4)).buffer);
}

/** Writes the mix as raw floats for ffmpeg to read back. */
export async function writeMix(mix: Float32Array, dir: string): Promise<string> {
  const file = path.join(dir, 'mix.f32');
  await writeFile(file, new Uint8Array(mix.buffer, mix.byteOffset, mix.byteLength));
  return file;
}

/** ffmpeg input options for a mix written by writeMix. */
export function mixInputArgs(file: string): string[] {
  return ['-f', 'f32le', '-ar', String(SAMPLE_RATE), '-ac', String(CHANNELS), '-i', file];
}
