import { execFileSync } from 'node:child_process';
import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { checkOutput, gifArgs, startGifEncoder, type EncoderSettings } from './encoder.ts';

const ffmpeg = 'ffmpeg';
const ffprobe = 'ffprobe';
let dir = '';

beforeEach(async () => {
  dir = await mkdtemp(path.join(tmpdir(), 'kadra-encoder-test-'));
});

afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

/** PNG frames as Chrome sends them: a box moving over a clear or white background. */
function frames(count: number, alpha: boolean): Buffer[] {
  const background = alpha ? 'black@0.0' : 'white';
  return Array.from({ length: count }, (_, n) =>
    execFileSync(ffmpeg, [
      ...['-v', 'error', '-f', 'lavfi', '-i'],
      `color=c=${background}:size=64x48,format=rgba,` +
        `drawbox=x=${String(n * 4)}:y=14:w=20:h=20:color=0x2050d0@1:t=fill:replace=1`,
      ...['-frames:v', '1', '-f', 'image2pipe', '-c:v', 'png', 'pipe:1'],
    ]),
  );
}

const Probe = z.object({
  streams: z.array(z.object({ codec_name: z.string() })),
  format: z.object({ duration: z.string() }),
});

function probe(file: string) {
  return Probe.parse(
    JSON.parse(
      execFileSync(ffprobe, [
        ...['-v', 'error', '-show_entries', 'stream=codec_name:format=duration'],
        ...['-of', 'json', file],
      ]).toString('utf8'),
    ),
  );
}

/** The RGBA bytes of one pixel of the first frame. */
function pixel(file: string, x: number, y: number, width: number): number[] {
  const rgba = execFileSync(ffmpeg, [
    ...['-v', 'error', '-i', file, '-vf', 'format=rgba', '-frames:v', '1'],
    ...['-f', 'rawvideo', 'pipe:1'],
  ]);
  const at = (y * width + x) * 4;
  return [...rgba.subarray(at, at + 4)];
}

const settings = (fps: number, alpha: boolean): EncoderSettings => ({
  codec: 'gif',
  fps,
  alpha,
  imageFormat: 'png',
  crf: undefined,
});

describe('GIF', () => {
  it('goes in a .gif file and may keep alpha', () => {
    expect(() => {
      checkOutput('gif', 'out/intro.gif', true, 'png');
    }).not.toThrow();
    expect(() => {
      checkOutput('gif', 'out/intro.mp4', false, 'png');
    }).toThrow('A gif video goes in a .gif file, not "intro.mp4"');
  });

  it('keeps every frame up to 50 fps and drops some above, as browsers slow short frames', () => {
    const at = (fps: number) => gifArgs({ fps, alpha: false }, 'f.mkv', 'p.png', 'o.gif');
    expect(at(30).gif.join(' ')).toContain('[0:v]null[v]');
    expect(at(50).gif.join(' ')).toContain('[0:v]null[v]');
    expect(at(60).gif.join(' ')).toContain('[0:v]fps=60/2,null[v]');
    expect(at(120).palette.join(' ')).toContain('fps=120/3,palettegen');
  });

  it('turns frames into a looping GIF with one palette', async () => {
    const output = path.join(dir, 'box.gif');
    const sink = await startGifEncoder(ffmpeg, settings(25, false), output);
    for (const [n, image] of frames(10, false).entries()) await sink.write(n, image);
    await sink.finish();

    const info = probe(output);
    expect(info.streams[0]?.codec_name).toBe('gif');
    expect(Number(info.format.duration)).toBeCloseTo(0.4, 2);
    expect(pixel(output, 1, 1, 64)).toEqual([255, 255, 255, 255]);
    const blue = pixel(output, 10, 24, 64);
    expect(blue[2]).toBeGreaterThan(180);
    expect(blue[3]).toBe(255);
  });

  it('keeps clear pixels clear with alpha, at half the frames for 60 fps', async () => {
    const output = path.join(dir, 'clear.gif');
    const sink = await startGifEncoder(ffmpeg, settings(60, true), output);
    for (const [n, image] of frames(12, true).entries()) await sink.write(n, image);
    await sink.finish();

    expect(Number(probe(output).format.duration)).toBeCloseTo(0.2, 2);
    expect(pixel(output, 1, 1, 64)[3]).toBe(0);
    expect(pixel(output, 10, 24, 64)[3]).toBe(255);
  });

  it('leaves nothing behind when stopped', async () => {
    const before = await readdir(tmpdir());
    const output = path.join(dir, 'stopped.gif');
    const sink = await startGifEncoder(ffmpeg, settings(25, false), output);
    await sink.write(0, frames(1, false)[0] ?? Buffer.alloc(0));
    await sink.abort();
    expect(await readdir(dir)).toEqual([]);
    const left = (await readdir(tmpdir())).filter(
      (name) => name.startsWith('kadra-gif-') && !before.includes(name),
    );
    expect(left).toEqual([]);
  });
});
