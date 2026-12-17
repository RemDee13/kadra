import { copyFile, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { launchBrowser, type Browser } from './browser/launch.ts';
import { bundle, type Site } from './bundle.ts';
import { renderStill } from './render-still.ts';
import { makeImage, referenceFrames } from './testing/ffmpeg.ts';
import { decodePng, pixelAt } from './testing/png.ts';

const examples = path.resolve(import.meta.dirname, '../../../../examples');
const green = [0, 255, 0, 255];

describe('media in scenes', () => {
  let site: Site;
  let browser: Browser;
  let media: string;
  const clip = () => path.join(media, 'clip.mp4');

  beforeAll(async () => {
    media = await mkdtemp(path.join(tmpdir(), 'kadra-media-'));
    makeImage(path.join(media, 'dot.png'), 'color=c=0x00ff00:size=4x4,format=rgb24');
    await writeFile(path.join(media, 'broken.png'), 'not an image');
    await copyFile(path.join(examples, 'video-with-title', 'clip.mp4'), clip());
    site = await bundle({
      entry: path.join(examples, 'fixtures', 'media.tsx'),
      assetRoots: { media },
    });
    browser = await launchBrowser();
  });

  afterAll(async () => {
    await browser.close();
    await site.dispose();
    await rm(media, { recursive: true, force: true });
  });

  const render = (composition: string, frame = 0, props: Record<string, unknown> = {}) =>
    renderStill({ site, browser, composition, frame, props });

  it('waits for an image and shows it', async () => {
    for (const composition of ['image', 'image-canvas']) {
      const image = decodePng(await render(composition));
      expect(pixelAt(image, 32, 24), composition).toEqual(green);
    }
  });

  it('fails the frame on an image that does not load', async () => {
    await expect(render('image', 2, { name: 'nope.png' })).rejects.toThrow(
      'Composition "image", frame 2: Could not load image ./@assets/media/nope.png',
    );
    await expect(render('image-canvas', 0, { name: 'broken.png' })).rejects.toThrow(
      'Composition "image-canvas", frame 0: Could not load image ./@assets/media/broken.png',
    );
  });

  it('waits for fonts', async () => {
    expect(pixelAt(decodePng(await render('font')), 32, 24)).toEqual(green);
  });

  it('fails the frame on a font that does not load', async () => {
    await expect(render('font', 0, { src: './@assets/media/nope.ttf' })).rejects.toThrow(
      'Composition "font", frame 0: Could not load font "Test Slab" from ./@assets/media/nope.ttf',
    );
  });

  it('draws the video frames ffmpeg gives, byte for byte', async () => {
    const expected = referenceFrames({
      file: clip(),
      matrix: 'bt709',
      fps: 30,
      width: 640,
      height: 360,
    });
    // In order, back, and past the end of the 90-frame clip, where the last frame stays.
    for (const [frame, source] of [
      [0, 0],
      [1, 1],
      [45, 45],
      [44, 44],
      [120, 89],
    ] as const) {
      const image = decodePng(await render('video', frame));
      expect(
        Buffer.from(image.rgba).equals(expected[source] ?? Buffer.alloc(0)),
        `frame ${String(frame)}`,
      ).toBe(true);
    }
  });

  it('trims and speeds up the video', async () => {
    const expected = referenceFrames({
      file: clip(),
      matrix: 'bt709',
      fps: 30,
      speed: 2,
      trimStart: 10,
      width: 640,
      height: 360,
    });
    const image = decodePng(await render('video', 20, { trimStart: 10, speed: 2 }));
    expect(Buffer.from(image.rgba).equals(expected[20] ?? Buffer.alloc(0))).toBe(true);
  });

  it('gives useVideoFrame a frame before the scene is captured', async () => {
    expect(pixelAt(decodePng(await render('video-frame', 3)), 32, 24)).toEqual(green);
  });

  it('fails the frame on a video that does not exist', async () => {
    await expect(render('video', 0, { name: 'nope.mp4' })).rejects.toThrow(
      /Composition "video", frame 0: Video \.\/@assets\/media\/nope\.mp4: No file at http:\/\/127\.0\.0\.1:\d+\/[0-9a-f-]+\/@assets\/media\/nope\.mp4/,
    );
  });

  it('reports the sounds of each frame', async () => {
    const page = await browser.newPage({ width: 64, height: 48 });
    try {
      await page.goto(site.url);
      const show = async (frame: number) => {
        const result = (await page.evaluate(
          `window.__kadra.show("sounds", {}, ${String(frame)}, {})`,
        )) as { ok: boolean; value: { sounds: Record<string, unknown>[] } };
        expect(result.ok).toBe(true);
        // The ids are React's and say nothing here.
        return result.value.sounds.map(({ src, sourceTime, speed, volume }) => ({
          src,
          sourceTime,
          speed,
          volume,
        }));
      };
      const src = new URL('@assets/media/clip.mp4', site.url).href;
      // The muted clip and the one at volume 0 are not in the mix.
      expect(await show(3)).toEqual([
        { src, sourceTime: 0.1, speed: 1, volume: 0.5 },
        { src, sourceTime: 1.2, speed: 2, volume: 0.3 },
      ]);
      expect(await show(12)).toEqual([
        { src, sourceTime: 0.4, speed: 1, volume: 0.5 },
        { src, sourceTime: 1.8, speed: 2, volume: 1 },
      ]);
    } finally {
      await page.close();
    }
  });
});
