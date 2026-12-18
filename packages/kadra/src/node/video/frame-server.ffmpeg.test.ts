import { copyFile, mkdir, mkdtemp, rename, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { resolveFileInRoot } from '../files.ts';
import { makeClip, referenceFrames } from '../testing/ffmpeg.ts';
import { FrameServer } from './frame-server.ts';

// kadra's frames must be the ones a plain ffmpeg render of the same source gives, byte
// for byte, in order, after jumps and at other speeds and rates.

let dir: string;
let server: FrameServer;
const hd = () => path.join(dir, 'hd709.mp4');
const sd = () => path.join(dir, 'sd25.mp4');

beforeAll(async () => {
  dir = await mkdtemp(path.join(tmpdir(), 'kadra-frames-'));
  makeClip(hd(), 'testsrc2=size=320x180:rate=30:duration=3', [
    '-g',
    '45',
    '-colorspace',
    'bt709',
    '-color_range',
    'tv',
  ]);
  // Untagged and below 720 lines: decoded as BT.601, at 25 fps into a 30 fps composition.
  makeClip(sd(), 'testsrc2=size=256x144:rate=25:duration=3', ['-g', '50']);
  server = new FrameServer({ maxDecoders: 2 });
});

afterAll(async () => {
  await server.close();
  await rm(dir, { recursive: true, force: true });
});

const cases = [
  {
    name: 'BT.709, in order, then back and forth',
    file: hd,
    matrix: 'bt709',
    size: [320, 180],
    speed: 1,
    trimStart: 0,
    frames: [0, 1, 2, 3, 4, 40, 39, 5, 80, 89],
  },
  {
    name: 'BT.601 at 25 fps into 30 fps',
    file: sd,
    matrix: 'bt601',
    size: [256, 144],
    speed: 1,
    trimStart: 0,
    frames: [0, 1, 2, 3, 4, 5, 6, 7, 60, 61, 89],
  },
  {
    name: 'twice as fast',
    file: hd,
    matrix: 'bt709',
    size: [320, 180],
    speed: 2,
    trimStart: 0,
    frames: [0, 1, 2, 20, 44],
  },
  {
    name: 'one and a half times as fast, at 25 fps',
    file: sd,
    matrix: 'bt601',
    size: [256, 144],
    speed: 1.5,
    trimStart: 0,
    frames: [0, 1, 2, 3, 30, 59],
  },
  {
    name: 'trimmed and twice as fast, so frames start exactly halfway',
    file: hd,
    matrix: 'bt709',
    size: [320, 180],
    speed: 2,
    trimStart: 10,
    frames: [0, 1, 2, 20, 39],
  },
  {
    name: 'trimmed by 45 frames',
    file: hd,
    matrix: 'bt709',
    size: [320, 180],
    speed: 1,
    trimStart: 45,
    frames: [0, 1, 2, 30, 44],
  },
] as const;

describe.each(cases)('$name', ({ file, matrix, size, speed, trimStart, frames }) => {
  it('gives the frames of a plain ffmpeg render', async () => {
    const [width, height] = size;
    const expected = referenceFrames({
      file: file(),
      matrix,
      fps: 30,
      speed,
      trimStart,
      width,
      height,
    });
    for (const n of frames) {
      const frame = await server.frame(file(), (trimStart + (n + 0.5) * speed) / 30);
      expect(frame.width).toBe(width);
      expect(frame.height).toBe(height);
      expect(frame.data.equals(expected[n] ?? Buffer.alloc(0)), `frame ${String(n)}`).toBe(true);
    }
  });
});

it('holds the last frame after the end of the source', async () => {
  const last = await server.frame(hd(), 2.99);
  const after = await server.frame(hd(), 10);
  expect(after.time).toBe(last.time);
  expect(after.data.equals(last.data)).toBe(true);
});

it('reads a served file through the descriptor it checked', async () => {
  const served = await resolveFileInRoot(dir, ['hd709.mp4']);
  if (!served) throw new Error('hd709.mp4 is not served');
  const fresh = new FrameServer();
  try {
    const frame = await fresh.frame(served, 1.5);
    expect(frame.data.equals((await server.frame(hd(), 1.5)).data)).toBe(true);
  } finally {
    await fresh.close();
  }
});

it('decodes no file that a folder swapped for a link leads to', async () => {
  await mkdir(path.join(dir, 'clips'));
  await mkdir(path.join(dir, 'outside'));
  await copyFile(sd(), path.join(dir, 'clips', 'clip.mp4'));
  await copyFile(hd(), path.join(dir, 'outside', 'clip.mp4'));
  const served = await resolveFileInRoot(dir, ['clips', 'clip.mp4']);
  if (!served) throw new Error('clips/clip.mp4 is not served');
  await rename(path.join(dir, 'clips'), path.join(dir, 'clips-moved'));
  await symlink(path.join(dir, 'outside'), path.join(dir, 'clips'));
  const fresh = new FrameServer();
  try {
    await expect(fresh.frame(served, 0.5)).rejects.toThrow(
      `${served.path} is no longer a file kadra serves`,
    );
  } finally {
    await fresh.close();
  }
});

it('opens no playlist or list that could lead ffmpeg on to other files', async () => {
  // Both would play without the format list: the segment sits beside them.
  makeClip(path.join(dir, 'segment.ts'), 'testsrc2=size=64x64:rate=10:duration=1');
  const playlist = path.join(dir, 'playlist.m3u8');
  await writeFile(
    playlist,
    '#EXTM3U\n#EXT-X-TARGETDURATION:1\n#EXTINF:1,\nsegment.ts\n#EXT-X-ENDLIST\n',
  );
  const list = path.join(dir, 'list.ffconcat');
  await writeFile(list, 'ffconcat version 1.0\nfile segment.ts\n');
  for (const file of [playlist, list]) {
    await expect(server.frame(file, 0.5)).rejects.toThrow(`${file} is not in a format kadra reads`);
  }
});

it('names the file it cannot read, and a missing ffmpeg', async () => {
  const broken = path.join(dir, 'broken.mp4');
  await writeFile(broken, 'not a video');
  await expect(server.frame(broken, 0.5)).rejects.toThrow(`ffprobe could not read ${broken}`);
  const missing = new FrameServer({ ffprobePath: path.join(dir, 'no-ffprobe') });
  await expect(missing.frame(hd(), 0.5)).rejects.toThrow(
    `ffprobe was not found at "${path.join(dir, 'no-ffprobe')}". Install ffmpeg`,
  );
  await missing.close();
});
