import { execFileSync } from 'node:child_process';
import { access, mkdtemp, readFile, realpath, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { fileAt, type ServedFile } from '../files.ts';
import { probeMedia } from '../video/probe.ts';
import { SoundTracks } from './sound-tracks.ts';

let dir: string;
let tracks: SoundTracks;

function ffmpeg(...args: string[]): void {
  execFileSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', ...args]);
}

async function served(name: string): Promise<ServedFile> {
  const file = await fileAt(path.join(dir, name));
  if (!file) throw new Error(`No file ${name}`);
  return file;
}

/** Channels, sample rate and the 16-bit samples of a plain PCM WAV file. */
function readWav(bytes: Buffer): { channels: number; rate: number; samples: Int16Array } {
  let at = 12;
  let channels = 0;
  let rate = 0;
  while (at + 8 <= bytes.length) {
    const id = bytes.toString('ascii', at, at + 4);
    const size = bytes.readUInt32LE(at + 4);
    if (id === 'fmt ') {
      channels = bytes.readUInt16LE(at + 10);
      rate = bytes.readUInt32LE(at + 12);
    }
    if (id === 'data') {
      const data = bytes.subarray(at + 8, at + 8 + size);
      const samples = new Int16Array(data.length / 2);
      for (let i = 0; i < samples.length; i++) samples[i] = data.readInt16LE(i * 2);
      return { channels, rate, samples };
    }
    at += 8 + size;
  }
  throw new Error('No data in the WAV file');
}

beforeAll(async () => {
  dir = await realpath(await mkdtemp(path.join(tmpdir(), 'kadra-sound-tracks-')));
  ffmpeg(
    '-f',
    'lavfi',
    '-i',
    'sine=frequency=440:sample_rate=44100:duration=1',
    path.join(dir, 'mono.wav'),
  );
  ffmpeg(
    '-f',
    'lavfi',
    '-i',
    'testsrc2=size=64x36:rate=10:duration=1',
    '-pix_fmt',
    'yuv420p',
    path.join(dir, 'silent.mp4'),
  );
  tracks = new SoundTracks({ probe: (file) => probeMedia(file, 'ffprobe') });
});

afterAll(async () => {
  await tracks.close();
  await rm(dir, { recursive: true, force: true });
});

describe('SoundTracks', () => {
  it('plays mono at full level on both channels, at the render rate', async () => {
    const track = await tracks.track(await served('mono.wav'));
    if (!track) throw new Error('No track');
    // The preview sends a track as a served file, which opens through no link.
    const opened = await track.open();
    expect(opened).toBeDefined();
    await opened?.handle.close();
    const { channels, rate, samples } = readWav(await readFile(track.path));
    expect(channels).toBe(2);
    expect(rate).toBe(48_000);
    expect(samples.length / 2).toBeGreaterThan(47_000);
    expect(samples.length / 2).toBeLessThan(49_000);
    let peak = 0;
    for (let i = 0; i < samples.length; i += 2) {
      expect(samples[i]).toBe(samples[i + 1]);
      peak = Math.max(peak, Math.abs(samples[i] ?? 0));
    }
    // ffmpeg's sine is at 1/8 of full scale; spreading mono 3 dB down would give about 2900.
    expect(peak).toBeGreaterThan(3_900);
  });

  it('makes a track once, and again after the source changes', async () => {
    const first = await tracks.track(await served('mono.wav'));
    const again = await tracks.track(await served('mono.wav'));
    expect(again?.path).toBe(first?.path);
    await new Promise((resolve) => setTimeout(resolve, 20));
    ffmpeg(
      '-f',
      'lavfi',
      '-i',
      'sine=frequency=220:sample_rate=44100:duration=0.5',
      path.join(dir, 'mono.wav'),
    );
    const changed = await tracks.track(await served('mono.wav'));
    expect(changed?.path).not.toBe(first?.path);
  });

  it('has no track for a video without sound', async () => {
    await expect(tracks.track(await served('silent.mp4'))).resolves.toBeUndefined();
  });

  it('removes its tracks on close', async () => {
    const own = new SoundTracks({ probe: (file) => probeMedia(file, 'ffprobe') });
    const track = await own.track(await served('mono.wav'));
    if (!track) throw new Error('No track');
    await own.close();
    await expect(access(track.path)).rejects.toThrow();
    await expect(own.track(await served('mono.wav'))).rejects.toThrow('closed');
  });
});
