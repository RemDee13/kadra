import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { launchBrowser, type Browser } from './browser/launch.ts';
import { bundle, type Site } from './bundle.ts';
import { renderStill } from './render-still.ts';
import { renderVideo, type RenderProgress, type RenderVideoOptions } from './render-video.ts';
import { decodeFrames, decodeSound, makeSound, probeStreams } from './testing/ffmpeg.ts';
import { decodePng, pixelAt, type DecodedImage } from './testing/png.ts';
import { ssim } from './testing/ssim.ts';

const examples = path.resolve(import.meta.dirname, '../../../../examples');
const RATE = 48_000;

const Streams = z.object({
  streams: z.array(
    z.object({
      codec_type: z.string(),
      codec_name: z.string(),
      profile: z.string().optional(),
      pix_fmt: z.string().optional(),
      color_range: z.string().optional(),
      color_space: z.string().optional(),
      color_transfer: z.string().optional(),
      color_primaries: z.string().optional(),
      nb_frames: z.string().optional(),
      sample_rate: z.string().optional(),
      tags: z.record(z.string(), z.string()).optional(),
    }),
  ),
});

const streams = (file: string) => Streams.parse(probeStreams(file)).streams;

/** The frame number a Counter frame shows in its bars. */
function counterValue(rgba: Uint8Array, width: number): number {
  let value = 0;
  for (let bit = 0; bit < 8; bit++) {
    const x = 8 + bit * 16;
    value = value * 2 + ((rgba[(16 * width + x) * 4] ?? 0) > 128 ? 1 : 0);
  }
  return value;
}

const image = (rgba: Buffer, width: number, height: number): DecodedImage => ({
  width,
  height,
  rgba,
});

/** Sample number of the loudest sample in the left channel. */
function peak(samples: Float32Array, from = 0, to = samples.length / 2): number {
  let best = from;
  for (let index = from; index < to; index++) {
    if (Math.abs(samples[index * 2] ?? 0) > Math.abs(samples[best * 2] ?? 0)) best = index;
  }
  return best;
}

function rms(samples: Float32Array, from: number, count: number): number {
  let sum = 0;
  for (let index = from; index < from + count; index++) sum += (samples[index * 2] ?? 0) ** 2;
  return Math.sqrt(sum / count);
}

describe('renderVideo', () => {
  let site: Site;
  let browser: Browser;
  let out: string;
  let sounds: string;

  beforeAll(async () => {
    out = await mkdtemp(path.join(tmpdir(), 'kadra-video-'));
    sounds = await mkdtemp(path.join(tmpdir(), 'kadra-sounds-'));
    makeSound(path.join(sounds, 'click.wav'), 'if(eq(n\\,0)\\,1\\,0)', 2);
    makeSound(path.join(sounds, 'clicks.wav'), 'if(eq(n\\,48000)+eq(n\\,72000)\\,1\\,0)', 3);
    makeSound(path.join(sounds, 'tone.wav'), '0.5*sin(2*PI*440*n/48000)', 3);
    site = await bundle({
      entry: path.join(examples, 'fixtures', 'video.tsx'),
      assetRoots: { sounds },
    });
    browser = await launchBrowser();
  });

  afterAll(async () => {
    await browser.close();
    await site.dispose();
    await rm(out, { recursive: true, force: true });
    await rm(sounds, { recursive: true, force: true });
  });

  const render = (options: Omit<RenderVideoOptions, 'site' | 'browser'>) =>
    renderVideo({ site, browser, concurrency: 2, ...options });

  it('writes a PNG sequence in order, equal to single frames', async () => {
    const output = path.join(out, 'counter-png');
    const result = await render({ composition: 'counter', output, codec: 'png' });
    expect(result).toMatchObject({ frames: 30, from: 0, hasAudio: false });
    const files = (await readdir(output)).sort();
    expect(files).toHaveLength(30);
    expect(files[0]).toBe('frame-000000.png');
    for (const [frame, file] of files.entries()) {
      const decoded = decodePng(await readFile(path.join(output, file)));
      expect(counterValue(decoded.rgba, 128), file).toBe(frame);
    }
    const still = decodePng(await renderStill({ site, browser, composition: 'counter', frame: 7 }));
    const seventh = decodePng(await readFile(path.join(output, 'frame-000007.png')));
    expect(Buffer.from(seventh.rgba).equals(Buffer.from(still.rgba))).toBe(true);
  });

  it('encodes H.264 with BT.709 tags, every frame in its place', async () => {
    const output = path.join(out, 'counter.mp4');
    const progress: RenderProgress[] = [];
    await render({
      composition: 'counter',
      output,
      onProgress: (p) => progress.push(p),
    });
    const [video, ...others] = streams(output);
    expect(others).toEqual([]);
    expect(video).toMatchObject({
      codec_name: 'h264',
      pix_fmt: 'yuv420p',
      color_range: 'tv',
      color_space: 'bt709',
      color_transfer: 'bt709',
      color_primaries: 'bt709',
    });
    const frames = decodeFrames(output, 128, 64);
    expect(frames.map((rgba) => counterValue(rgba, 128))).toEqual(
      Array.from({ length: 30 }, (_, frame) => frame),
    );
    const still = decodePng(
      await renderStill({ site, browser, composition: 'counter', frame: 12 }),
    );
    const similarity = ssim(image(frames[12] ?? Buffer.alloc(0), 128, 64), still);
    expect(similarity.mean).toBeGreaterThan(0.95);

    const last = progress.at(-1);
    expect(last).toEqual({ stage: 'done', renderedFrames: 30, encodedFrames: 30, totalFrames: 30 });
    const encoded = progress.map((p) => p.encodedFrames);
    expect(encoded).toEqual([...encoded].sort((a, b) => a - b));
  });

  it('renders part of a composition', async () => {
    const output = path.join(out, 'part.mov');
    const result = await render({
      composition: 'counter',
      output,
      codec: 'prores',
      range: { from: 10, duration: 5 },
    });
    expect(result).toMatchObject({ from: 10, frames: 5 });
    expect(streams(output)[0]).toMatchObject({
      codec_name: 'prores',
      profile: 'HQ',
      pix_fmt: 'yuv422p10le',
      color_space: 'bt709',
    });
    expect(decodeFrames(output, 128, 64).map((rgba) => counterValue(rgba, 128))).toEqual([
      10, 11, 12, 13, 14,
    ]);
  });

  it('keeps alpha in ProRes 4444 and VP9', async () => {
    const prores = path.join(out, 'alpha.mov');
    await render({ composition: 'see-through', output: prores, codec: 'prores-4444', alpha: true });
    expect(streams(prores)[0]).toMatchObject({ profile: '4444' });
    // ffmpeg decodes ProRes 4444 as 12 bits, whatever was encoded.
    expect(streams(prores)[0]?.pix_fmt).toMatch(/^yuva444p1[02]le$/);
    const [proresFrame] = decodeFrames(prores, 64, 48);
    const webm = path.join(out, 'alpha.webm');
    await render({ composition: 'see-through', output: webm, codec: 'vp9', alpha: true });
    expect(streams(webm)[0]).toMatchObject({ codec_name: 'vp9', tags: { alpha_mode: '1' } });
    const [vp9Frame] = decodeFrames(webm, 64, 48, ['-c:v', 'libvpx-vp9']);
    for (const [name, frame] of [
      ['prores', proresFrame],
      ['vp9', vp9Frame],
    ] as const) {
      const decoded = image(frame ?? Buffer.alloc(0), 64, 48);
      const [r, g, b, a] = pixelAt(decoded, 16, 24);
      expect(a, name).toBeGreaterThan(120);
      expect(a, name).toBeLessThan(136);
      expect(b, name).toBeGreaterThan(240);
      expect((r ?? 0) + (g ?? 0), name).toBeLessThan(16);
      expect(pixelAt(decoded, 48, 24)[3], name).toBeLessThan(4);
    }
  });

  it('writes a GIF with every frame in its place, and clear pixels with alpha', async () => {
    const output = path.join(out, 'counter.gif');
    const result = await render({ composition: 'counter', output, codec: 'gif' });
    expect(result.hasAudio).toBe(false);
    expect(streams(output)[0]).toMatchObject({ codec_name: 'gif' });
    const frames = decodeFrames(output, 128, 64);
    expect(frames.map((rgba) => counterValue(rgba, 128))).toEqual(
      Array.from({ length: 30 }, (_, frame) => frame),
    );
    const clear = path.join(out, 'alpha.gif');
    await render({ composition: 'see-through', output: clear, codec: 'gif', alpha: true });
    const decoded = image(decodeFrames(clear, 64, 48)[0] ?? Buffer.alloc(0), 64, 48);
    expect(pixelAt(decoded, 48, 24)[3]).toBe(0);
  });

  it('refuses outputs that cannot work before starting Chrome', async () => {
    await expect(
      render({ composition: 'counter', output: path.join(out, 'x.mp4'), alpha: true }),
    ).rejects.toThrow('h264 has no alpha channel: use prores-4444, vp9, gif or png');
    await expect(
      render({ composition: 'counter', output: path.join(out, 'x.mp4'), codec: 'prores' }),
    ).rejects.toThrow('A prores video goes in a .mov file, not "x.mp4"');
    await expect(
      render({
        composition: 'counter',
        output: path.join(out, 'x.mov'),
        range: { from: 28, duration: 5 },
      }),
    ).rejects.toThrow("range ends at frame 33, after the composition's 30 frames");
  });

  it('stops when a frame fails and leaves nothing behind', async () => {
    const dir = await mkdtemp(path.join(out, 'fail-'));
    await expect(
      render({ composition: 'throws', output: path.join(dir, 'throws.mp4') }),
    ).rejects.toThrow('Composition "throws", frame 3: Broken at frame 3');
    expect(await readdir(dir)).toEqual([]);
  });

  it('stops when asked and leaves nothing behind', async () => {
    const dir = await mkdtemp(path.join(out, 'abort-'));
    const controller = new AbortController();
    await expect(
      render({
        composition: 'counter',
        output: path.join(dir, 'stopped.mp4'),
        signal: controller.signal,
        onProgress: ({ encodedFrames }) => {
          if (encodedFrames === 5) controller.abort(new Error('Stopped by the test'));
        },
      }),
    ).rejects.toThrow('Stopped by the test');
    expect(await readdir(dir)).toEqual([]);
    // The browser is still fine for the next render.
    const still = await renderStill({ site, browser, composition: 'counter', frame: 3 });
    expect(counterValue(decodePng(still).rgba, 128)).toBe(3);
  });

  describe('sound', () => {
    const renderSound = async (name: string, props: Record<string, unknown>) => {
      const output = path.join(out, `${name}.mov`);
      const result = await render({ composition: 'sound', output, props });
      expect(result.hasAudio).toBe(true);
      const audio = streams(output).find((stream) => stream.codec_type === 'audio');
      expect(audio).toMatchObject({ codec_name: 'pcm_s24le', sample_rate: '48000' });
      return decodeSound(output);
    };

    it('starts a sound at its frame, to the sample', async () => {
      const samples = await renderSound('click', { from: 15, volume: 0.5 });
      expect(samples.length / 2).toBe(2 * RATE);
      expect(peak(samples)).toBe(RATE / 2);
      expect(samples[RATE]).toBeCloseTo(0.5, 4);
      expect(samples[RATE + 1]).toBeCloseTo(0.5, 4);
    });

    it('skips the trimmed start and plays faster', async () => {
      const trimmed = await renderSound('trimmed', { name: 'clicks.wav', trimStart: 15 });
      expect(peak(trimmed, 0, RATE)).toBe(RATE / 2);
      expect(peak(trimmed, RATE / 2 + 100)).toBe(RATE);
      const fast = await renderSound('fast', { name: 'clicks.wav', trimStart: 15, speed: 2 });
      // ffmpeg's tempo change keeps the pitch and moves a click by about 12 ms at most.
      expect(Math.abs(peak(fast, 0, (RATE * 3) / 8) - RATE / 4)).toBeLessThan(RATE / 50);
      expect(Math.abs(peak(fast, (RATE * 3) / 8, RATE) - RATE / 2)).toBeLessThan(RATE / 50);
    });

    it('fades by frame and adds sounds together', async () => {
      const faded = await renderSound('fade', { name: 'tone.wav', fade: true });
      const tone = 0.5 / Math.SQRT2;
      // Frame 3 is at a tenth of full volume, frame 29 on is at full volume.
      expect(rms(faded, (3 * RATE) / 30, RATE / 30) / tone).toBeCloseTo(0.12, 1);
      expect(rms(faded, RATE, RATE / 2) / tone).toBeCloseTo(1, 2);
      const twice = await renderSound('twice', { name: 'tone.wav', volume: 0.5, twice: true });
      expect(rms(twice, RATE / 2, RATE / 2) / tone).toBeCloseTo(1, 2);
    });

    it('leaves the sound out when muted', async () => {
      const output = path.join(out, 'muted.mp4');
      const result = await render({ composition: 'sound', output, muted: true });
      expect(result.hasAudio).toBe(false);
      expect(streams(output).map((stream) => stream.codec_type)).toEqual(['video']);
    });

    it('writes the sound beside a PNG sequence, and as AAC in MP4', async () => {
      const folder = path.join(out, 'sound-png');
      await render({ composition: 'sound', output: folder, codec: 'png', props: { from: 15 } });
      expect(peak(decodeSound(path.join(folder, 'audio.wav')))).toBe(RATE / 2);
      const mp4 = path.join(out, 'sound.mp4');
      await render({ composition: 'sound', output: mp4, props: { name: 'tone.wav' } });
      expect(streams(mp4).map((stream) => stream.codec_name)).toEqual(['h264', 'aac']);
    });
  });
});
