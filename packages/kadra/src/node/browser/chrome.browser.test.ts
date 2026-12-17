import { existsSync } from 'node:fs';
import { createServer } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { decodePng, pixelAt } from '../testing/png.ts';
import { CHROME_VERSION, installBrowser } from './install.ts';
import { launchChrome, type ChromeBrowser } from './launch.ts';
import type { Page } from './page.ts';

const SCENE = `
  <style>
    html, body { margin: 0; background: transparent; }
    div { position: absolute; top: 8px; width: 16px; height: 16px; }
  </style>
  <div style="left: 8px; background: #ff0000"></div>
  <div style="left: 32px; background: rgba(0, 0, 255, 0.5)"></div>
`;

describe('Chrome Headless Shell', () => {
  let browser: ChromeBrowser;
  let page: Page;

  beforeAll(async () => {
    const executablePath = await installBrowser();
    browser = await launchChrome({ executablePath });
    page = await browser.newPage({ width: 64, height: 48 });
  });

  afterAll(async () => {
    await browser.close();
  });

  it('runs the pinned version', () => {
    expect(browser.version).toBe(`HeadlessChrome/${CHROME_VERSION}`);
  });

  it('captures a transparent PNG of exactly the page size', async () => {
    await page.setContent(SCENE);
    const image = decodePng(await page.screenshot({ alpha: true }));
    expect([image.width, image.height]).toEqual([64, 48]);
    expect(pixelAt(image, 0, 0)).toEqual([0, 0, 0, 0]);
    expect(pixelAt(image, 63, 47)).toEqual([0, 0, 0, 0]);
    expect(pixelAt(image, 16, 16)).toEqual([255, 0, 0, 255]);
    const [r, g, b, a] = pixelAt(image, 40, 16);
    expect([r, g]).toEqual([0, 0]);
    expect(b).toBeGreaterThanOrEqual(254);
    expect(a).toBeGreaterThanOrEqual(127);
    expect(a).toBeLessThanOrEqual(128);
  });

  it('puts the page on white without alpha, and back', async () => {
    await page.setContent(SCENE);
    const opaque = decodePng(await page.screenshot());
    expect(pixelAt(opaque, 0, 0)).toEqual([255, 255, 255, 255]);
    const transparent = decodePng(await page.screenshot({ alpha: true }));
    expect(pixelAt(transparent, 0, 0)).toEqual([0, 0, 0, 0]);
  });

  it('opens a URL and reports one that fails to load', async () => {
    await page.goto(`data:text/html,${encodeURIComponent('<title>kadra</title>')}`);
    expect(await page.evaluate('document.title')).toBe('kadra');
    const url = `http://127.0.0.1:${String(await closedPort())}/`;
    await expect(page.goto(url)).rejects.toThrow(
      `Could not open ${url}: net::ERR_CONNECTION_REFUSED`,
    );
  });

  it('awaits scripts and reports their errors', async () => {
    expect(await page.evaluate('new Promise((resolve) => setTimeout(() => resolve(42), 10))')).toBe(
      42,
    );
    await expect(page.evaluate('missingFunction()')).rejects.toThrow(
      /^Script failed in the page: ReferenceError: missingFunction is not defined/,
    );
  });

  it('draws WebGL in software', async () => {
    const renderer = await page.evaluate(`(() => {
      const gl = document.createElement('canvas').getContext('webgl2');
      const info = gl?.getExtension('WEBGL_debug_renderer_info');
      return info ? gl.getParameter(info.UNMASKED_RENDERER_WEBGL) : null;
    })()`);
    expect(renderer).toMatch(/SwiftShader/);
  });

  it('keeps pages apart and rejects a bad size', async () => {
    const other = await browser.newPage({ width: 10, height: 10 });
    await other.setContent('<title>other</title>');
    await page.setContent('<title>first</title>');
    expect(await other.evaluate('document.title')).toBe('other');
    await other.close();
    await expect(other.evaluate('1')).rejects.toThrow('Page is closed');
    await expect(browser.newPage({ width: 0, height: 10 })).rejects.toThrow(
      'Page width must be a positive integer, got 0',
    );
  });
});

describe('closing Chrome', () => {
  it('ends the process and deletes the profile, once', async () => {
    const browser = await launchChrome({ executablePath: await installBrowser() });
    const { pid, profileDir } = browser;
    expect(existsSync(profileDir)).toBe(true);
    await Promise.all([browser.close(), browser.close()]);
    expect(isRunning(pid)).toBe(false);
    expect(existsSync(profileDir)).toBe(false);
    await expect(browser.newPage({ width: 10, height: 10 })).rejects.toThrow('Browser is closed');
  });
});

/** A local port that nothing listens on. */
async function closedPort(): Promise<number> {
  const server = createServer();
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  await new Promise((resolve) => server.close(resolve));
  if (address === null || typeof address === 'string') throw new Error('No port');
  return address.port;
}

function isRunning(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}
