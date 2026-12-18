import { mkdtemp, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { launchBrowser, type Browser } from './browser/launch.ts';
import { bundle, type Site } from './bundle.ts';
import { listCompositions, renderStill } from './render-still.ts';
import { decodePng, pixelAt } from './testing/png.ts';

const fixtures = path.resolve(import.meta.dirname, '../../../../examples/fixtures');

describe('renderStill', () => {
  let site: Site;
  let browser: Browser;

  let media: string;

  beforeAll(async () => {
    media = await mkdtemp(path.join(tmpdir(), 'kadra-media-'));
    await writeFile(
      path.join(media, 'dot.svg'),
      '<svg xmlns="http://www.w3.org/2000/svg" width="4" height="4"><rect width="4" height="4" fill="#00ff00"/></svg>',
    );
    site = await bundle({ entry: path.join(fixtures, 'render.tsx'), assetRoots: { media } });
    browser = await launchBrowser();
  });

  afterAll(async () => {
    await browser.close();
    await site.dispose();
    await rm(media, { recursive: true, force: true });
  });

  it('lists the compositions with their metadata', async () => {
    const list = await listCompositions(site, { browser });
    expect(list.map(({ id }) => id)).toEqual([
      'fill',
      'slow-load',
      'forever',
      'throws',
      'half-blue',
      'css',
      'asset',
    ]);
    expect(list[0]).toEqual({
      id: 'fill',
      defaultProps: { color: '#ff8800', seconds: 1 },
      metadata: { width: 40, height: 30, fps: 25, durationInFrames: 25 },
    });
  });

  it('renders at the size the props give and merges them over the defaults', async () => {
    const png = await renderStill({
      site,
      browser,
      composition: 'fill',
      props: { color: '#3366cc' },
      frame: 24,
    });
    const image = decodePng(png);
    expect([image.width, image.height]).toEqual([40, 30]);
    expect(pixelAt(image, 20, 15)).toEqual([0x33, 0x66, 0xcc, 255]);
    await expect(
      renderStill({ site, browser, composition: 'fill', props: { seconds: 2 }, frame: 49 }),
    ).resolves.toBeInstanceOf(Buffer);
  });

  it('waits for holds before it captures', async () => {
    const image = decodePng(
      await renderStill({ site, browser, composition: 'slow-load', props: { delayMs: 400 } }),
    );
    expect(pixelAt(image, 32, 24)).toEqual([0, 255, 0, 255]);
  });

  it('fails a frame that a hold keeps too long, naming the hold', async () => {
    await expect(
      renderStill({ site, browser, composition: 'forever', frame: 2, holdTimeoutMs: 300 }),
    ).rejects.toThrow(
      /^Composition "forever", frame 2: Frame not ready after 300 ms, still held by "asset that never loads"/,
    );
  });

  it('reports an error in a scene with its composition and frame', async () => {
    await expect(
      renderStill({ site, browser, composition: 'throws', frame: 2 }),
    ).resolves.toBeInstanceOf(Buffer);
    await expect(renderStill({ site, browser, composition: 'throws', frame: 3 })).rejects.toThrow(
      'Composition "throws", frame 3: Broken at frame 3',
    );
  });

  it('keeps transparency only when asked for alpha', async () => {
    const alpha = decodePng(
      await renderStill({ site, browser, composition: 'half-blue', alpha: true }),
    );
    const [r, g, b, a] = pixelAt(alpha, 10, 10);
    expect([r, g, b]).toEqual([0, 0, 255]);
    expect(a).toBeGreaterThanOrEqual(127);
    expect(a).toBeLessThanOrEqual(128);
    const flat = decodePng(await renderStill({ site, browser, composition: 'half-blue' }));
    const [fr, fg, fb, fa] = pixelAt(flat, 10, 10);
    expect([fb, fa]).toEqual([255, 255]);
    expect(fr).toBeGreaterThanOrEqual(127);
    expect(fr).toBeLessThanOrEqual(128);
    expect(fg).toBe(fr);
  });

  it('names a missing composition and a frame out of range', async () => {
    await expect(renderStill({ site, browser, composition: 'nope' })).rejects.toThrow(
      'No composition "nope"; the project has "fill", "slow-load", "forever", "throws", "half-blue", "css", "asset"',
    );
    await expect(renderStill({ site, browser, composition: 'throws', frame: 10 })).rejects.toThrow(
      'Composition "throws" has frames 0…9, got 10',
    );
  });

  it('loads the CSS the entry imports', async () => {
    const image = decodePng(await renderStill({ site, browser, composition: 'css' }));
    expect(pixelAt(image, 32, 24)).toEqual([0x12, 0x34, 0x56, 255]);
  });

  it('shows files from an asset root once they are decoded', async () => {
    const image = decodePng(await renderStill({ site, browser, composition: 'asset' }));
    expect(pixelAt(image, 32, 24)).toEqual([0, 255, 0, 255]);
  });

  it("draws the bundle, CSS and asset roots with network: 'local'", async () => {
    const local = await launchBrowser({ network: 'local' });
    try {
      const css = decodePng(await renderStill({ site, browser: local, composition: 'css' }));
      expect(pixelAt(css, 32, 24)).toEqual([0x12, 0x34, 0x56, 255]);
      const asset = decodePng(await renderStill({ site, browser: local, composition: 'asset' }));
      expect(pixelAt(asset, 32, 24)).toEqual([0, 255, 0, 255]);
    } finally {
      await local.close();
    }
  });

  it('writes the PNG to output', async () => {
    const output = path.join(site.dir, 'nested', 'frame.png');
    const png = await renderStill({ site, browser, composition: 'fill', output });
    expect((await stat(output)).size).toBe(png.length);
  });

  it('starts and closes a browser of its own when none is given', async () => {
    const png = await renderStill({ site, composition: 'fill' });
    expect(decodePng(png).width).toBe(40);
  });
});

describe('starting the project', () => {
  it('waits for an entry with top-level await', async () => {
    const site = await bundle({ entry: path.join(fixtures, 'slow-start.ts') });
    try {
      const list = await listCompositions(site);
      expect(list.map(({ id }) => id)).toEqual(['slow-start']);
    } finally {
      await site.dispose();
    }
  });

  it('reports why a project does not start', async () => {
    const site = await bundle({ entry: path.join(fixtures, 'not-a-composition.ts') });
    try {
      await expect(renderStill({ site, composition: 'any' })).rejects.toThrow(
        'The project did not start in Chrome: The entry must export default a composition or an array of them, made with defineComposition()',
      );
    } finally {
      await site.dispose();
    }
  });
});
