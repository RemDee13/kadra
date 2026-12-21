import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { launchBrowser, type Browser } from './browser/launch.ts';
import { bundle, type Site } from './bundle.ts';
import { renderStill } from './render-still.ts';
import { decodePng, pixelAt } from './testing/png.ts';

const fixtures = path.resolve(import.meta.dirname, '../../../../examples/fixtures');

// The fixture's square is 20 px wide, red, with its centre at x = 10 + 2 n on frame n.
function centre(frame: number): number {
  return 10 + 2 * frame;
}

describe('<ThreeLayer>', () => {
  let site: Site;
  let browser: Browser;

  beforeAll(async () => {
    site = await bundle({ entry: path.join(fixtures, 'three.tsx') });
    browser = await launchBrowser();
  });

  afterAll(async () => {
    await browser.close();
    await site.dispose();
  });

  /** Whether the square covers `x` on frame `frame`. */
  async function redAt(frame: number, x: number, clock = false): Promise<boolean> {
    const png = await renderStill({
      site,
      browser,
      composition: 'three-square',
      props: { clock },
      frame,
    });
    const [r = 0, g = 0, b = 0] = pixelAt(decodePng(png), x, 50);
    return r > 200 && g < 60 && b < 60;
  }

  it('draws the scene of each frame, moved by useFrame()', async () => {
    expect(await redAt(0, centre(0))).toBe(true);
    expect(await redAt(0, centre(40))).toBe(false);
    expect(await redAt(20, centre(20))).toBe(true);
    expect(await redAt(40, centre(40))).toBe(true);
    expect(await redAt(40, centre(0))).toBe(false);
  });

  it("sets react-three-fiber's clock to the frame's time, in any order", async () => {
    expect(await redAt(40, centre(40), true)).toBe(true);
    expect(await redAt(10, centre(10), true)).toBe(true);
    expect(await redAt(10, centre(40), true)).toBe(false);
  });
});
