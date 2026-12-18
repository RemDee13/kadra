import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import {
  bundle,
  launchBrowser,
  renderStill,
  renderVideo,
  type Browser,
  type Codec,
  type Site,
} from 'kadra-video/node';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { decodeFrames } from '../packages/kadra/src/node/testing/ffmpeg.ts';
import { decodePng } from '../packages/kadra/src/node/testing/png.ts';
import { ssim } from '../packages/kadra/src/node/testing/ssim.ts';

// Renders chosen frames of every example and compares them with the reference frames.

// Renders on one platform are identical; these leave room for small rasterization changes
// while a changed word or a shape moved by a pixel still fails.
const MIN_MEAN = 0.995;
const MIN_WORST_BLOCK = 0.9;
// A video frame went through 4:2:0 or 4:2:2 YUV and a lossy codec on top.
const MIN_VIDEO_MEAN = 0.95;
const update = process.env.KADRA_UPDATE_GOLDEN === '1';
const goldenDir = path.join(import.meta.dirname, 'golden', process.platform);
const actualDir = path.join(import.meta.dirname, '..', 'out', 'golden-actual', process.platform);
// Set in CI, so the rendered videos can be downloaded and looked at.
const keptVideos = process.env.KADRA_KEEP_VIDEOS === '1';

interface Example {
  name: string;
  frames: number[];
  alpha?: boolean;
  /** The format the whole example is rendered to, to check the video against its frames. */
  video: { codec: Codec; output: string; sound: boolean };
}

const examples: Example[] = [
  {
    name: 'hello-world',
    frames: [15, 45, 89],
    video: { codec: 'h264', output: 'hello-world.mp4', sound: false },
  },
  {
    name: 'lower-third',
    frames: [25, 60, 130],
    video: { codec: 'prores', output: 'lower-third.mov', sound: false },
  },
  {
    name: 'alpha-overlay',
    frames: [6, 30],
    alpha: true,
    video: { codec: 'prores-4444', output: 'alpha-overlay.mov', sound: false },
  },
  {
    name: 'video-with-title',
    frames: [10, 45, 89],
    video: { codec: 'h264', output: 'video-with-title.mp4', sound: true },
  },
  {
    name: 'showreel',
    frames: [30, 52, 106, 140, 190],
    video: { codec: 'gif', output: 'showreel.gif', sound: false },
  },
];

let browser: Browser;
let videos: string;

beforeAll(async () => {
  browser = await launchBrowser();
  if (keptVideos) {
    videos = path.join(import.meta.dirname, '..', 'out', 'videos', process.platform);
    await mkdir(videos, { recursive: true });
  } else {
    videos = await mkdtemp(path.join(tmpdir(), 'kadra-examples-'));
  }
});

afterAll(async () => {
  await browser.close();
  if (!keptVideos) await rm(videos, { recursive: true, force: true });
});

describe.each(examples)('$name', ({ name, frames, alpha, video }) => {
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

  it(`renders to ${video.codec}, matching its reference frames`, async () => {
    if (update) return;
    const output = path.join(videos, video.output);
    const result = await renderVideo({
      site,
      browser,
      composition: name,
      output,
      codec: video.codec,
      alpha,
      concurrency: 2,
    });
    expect(result.hasAudio).toBe(video.sound);
    const { width, height } = result.metadata;
    const decoded = decodeFrames(output, width, height);
    expect(decoded).toHaveLength(result.frames);
    for (const frame of frames) {
      const file = `${name}-${String(frame).padStart(4, '0')}.png`;
      const expected = decodePng(await readFile(path.join(goldenDir, file)));
      const rgba = decoded[frame] ?? Buffer.alloc(0);
      const score = ssim({ width, height, rgba }, expected);
      expect(
        score.mean,
        `Mean SSIM of frame ${String(frame)} of ${video.output}`,
      ).toBeGreaterThanOrEqual(MIN_VIDEO_MEAN);
    }
  });
});
