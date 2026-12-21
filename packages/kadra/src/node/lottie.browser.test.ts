import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { launchBrowser, type Browser } from './browser/launch.ts';
import { bundle, type Site } from './bundle.ts';
import { renderStill } from './render-still.ts';
import { decodePng, pixelAt } from './testing/png.ts';

const fixtures = path.resolve(import.meta.dirname, '../../../../examples/fixtures');

// The fixture's square is 20 px wide, red, and moves its centre from x = 15 at the
// animation's frame 0 to x = 85 at frame 29: at frame n it is at 15 + 70 n / 29.
function centre(animationFrame: number): number {
  return Math.round(15 + (70 * animationFrame) / 29);
}

describe('<Lottie>', () => {
  let site: Site;
  let browser: Browser;

  beforeAll(async () => {
    site = await bundle({ entry: path.join(fixtures, 'lottie.tsx') });
    browser = await launchBrowser();
  });

  afterAll(async () => {
    await browser.close();
    await site.dispose();
  });

  /** Whether the square covers `x` on frame `frame` of the composition. */
  async function redAt(
    frame: number,
    x: number,
    props: Readonly<Record<string, unknown>> = {},
  ): Promise<boolean> {
    const png = await renderStill({ site, browser, composition: 'lottie-square', props, frame });
    const [r = 0, g = 0, b = 0] = pixelAt(decodePng(png), x, 50);
    return r > 200 && g < 60 && b < 60;
  }

  it('shows the animation frame of each composition frame', async () => {
    expect(await redAt(0, centre(0))).toBe(true);
    expect(await redAt(0, centre(29))).toBe(false);
    expect(await redAt(15, centre(15))).toBe(true);
    expect(await redAt(15, centre(0))).toBe(false);
    expect(await redAt(29, centre(29))).toBe(true);
  });

  it('holds the last frame after the end, or starts over with loop', async () => {
    expect(await redAt(45, centre(29))).toBe(true);
    expect(await redAt(45, centre(15), { loop: true })).toBe(true);
    expect(await redAt(45, centre(29), { loop: true })).toBe(false);
  });

  it('takes speed and trimStart as <Video> does', async () => {
    expect(await redAt(10, centre(20), { speed: 2 })).toBe(true);
    expect(await redAt(10, centre(0), { speed: 2 })).toBe(false);
    expect(await redAt(0, centre(15), { trimStart: 15 })).toBe(true);
  });

  it('loads an animation from a URL', async () => {
    expect(await redAt(29, centre(29), { fromUrl: true })).toBe(true);
  });
});
