import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { bundle, launchBrowser, renderStill, type Browser, type Site } from 'kadra/node';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { decodePng } from '../packages/kadra/src/node/testing/png.ts';
import { ssim } from '../packages/kadra/src/node/testing/ssim.ts';

// Renders chosen frames of every example and compares them with the reference frames.

// Renders on one platform are identical; these leave room for small rasterization changes
// while a changed word or a shape moved by a pixel still fails.
const MIN_MEAN = 0.995;
const MIN_WORST_BLOCK = 0.9;
const update = process.env.KADRA_UPDATE_GOLDEN === '1';
const goldenDir = path.join(import.meta.dirname, 'golden', process.platform);
const actualDir = path.join(import.meta.dirname, '..', 'out', 'golden-actual', process.platform);

const examples = [
  { name: 'hello-world', frames: [15, 45, 89] },
  { name: 'lower-third', frames: [25, 60, 130] },
  { name: 'alpha-overlay', frames: [6, 30], alpha: true },
  { name: 'video-with-title', frames: [10, 45, 89] },
];

let browser: Browser;

beforeAll(async () => {
  browser = await launchBrowser();
});

afterAll(async () => {
  await browser.close();
});

describe.each(examples)('$name', ({ name, frames, alpha }) => {
  let site: Site;

  beforeAll(async () => {
    site = await bundle({ entry: path.join(import.meta.dirname, name, 'index.tsx') });
  });

  afterAll(async () => {
    await site.dispose();
  });

  it.each(frames)('frame %i matches its reference', async (frame) => {
    const png = await renderStill({ site, browser, composition: name, frame, alpha });
    const file = `${name}-${String(frame).padStart(4, '0')}.png`;
    const golden = path.join(goldenDir, file);
    if (update) {
      await mkdir(goldenDir, { recursive: true });
      await writeFile(golden, png);
      return;
    }
    const expected = await readFile(golden).catch(() => undefined);
    const score =
      expected === undefined ? { mean: 0, worst: 0 } : ssim(decodePng(png), decodePng(expected));
    const passes = score.mean >= MIN_MEAN && score.worst >= MIN_WORST_BLOCK;
    if (!passes) {
      await mkdir(actualDir, { recursive: true });
      await writeFile(path.join(actualDir, file), png);
    }
    expect(
      expected,
      `No reference frame ${path.relative(process.cwd(), golden)}; the render is in out/golden-actual`,
    ).toBeDefined();
    expect(
      score.mean,
      `Mean SSIM of ${file}; the render is in out/golden-actual`,
    ).toBeGreaterThanOrEqual(MIN_MEAN);
    expect(
      score.worst,
      `SSIM of the least similar block of ${file}; the render is in out/golden-actual`,
    ).toBeGreaterThanOrEqual(MIN_WORST_BLOCK);
  });
});
