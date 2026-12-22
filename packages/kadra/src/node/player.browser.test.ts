import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, readFile, rm } from 'node:fs/promises';
import { createServer, type Server as HttpServer } from 'node:http';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { launchBrowser, type Browser } from './browser/launch.ts';
import type { Page } from './browser/page.ts';
import { bundle } from './bundle.ts';
import { resolveFileInRoot } from './files.ts';
import { renderVideo } from './render-video.ts';
import { sendFile } from './server.ts';
import { buildSite, createSiteHandler, type SiteHandler } from './site.ts';
import { decodePng } from './testing/png.ts';

const examples = path.resolve(import.meta.dirname, '../../../../examples');
// The player as a page loads it: built by `pnpm test:browser` before the tests run.
const playerDir = path.resolve(import.meta.dirname, '../../dist/player');

/** Resolves with the value of `expression` in the page once it is not undefined or false. */
function waitFor(page: Page, expression: string, timeoutMs = 20_000): Promise<unknown> {
  return page.evaluate(
    `new Promise((resolve, reject) => {
      const started = Date.now();
      const check = () => {
        let value;
        try { value = ${expression}; } catch { value = undefined; }
        if (value !== undefined && value !== null && value !== false) resolve(value);
        else if (Date.now() - started > ${String(timeoutMs)}) {
          reject(new Error('Timed out waiting for ' + ${JSON.stringify(expression)}));
        } else setTimeout(check, 50);
      };
      check();
    })`,
    { timeoutMs: timeoutMs + 5_000 },
  );
}

/** A page that plays `composition` of the site under `src` in a 256×128 box. */
function hostPage(composition: string, media: string, scheme: string, src: string): string {
  return `<!doctype html>
<html>
  <head><meta name="color-scheme" content="${scheme}"></head>
  <body style="margin: 0; background: #ff00ff">
    <div id="box" style="width: 256px; height: 128px"></div>
    <script type="module">
      import { createPlayer } from './player/create-player.js';
      window.events = [];
      window.player = createPlayer(document.getElementById('box'), {
        src: ${JSON.stringify(src)},
        composition: ${JSON.stringify(composition)},
        media: ${JSON.stringify(media)},
        onReady: (list) => events.push({ ready: list.map((item) => item.id) }),
        onMetadata: (metadata) => events.push({ metadata }),
        onFrame: (frame) => events.push({ frame }),
        onPlayingChange: (playing) => events.push({ playing }),
        onError: (message) => events.push({ error: message }),
      });
    </script>
  </body>
</html>`;
}

/** A policy as strict as the render page allows: its own files and its inline script. */
function strictPolicy(html: string): string {
  const hashes = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(
    ([, text = '']) => `'sha256-${createHash('sha256').update(text).digest('base64')}'`,
  );
  return `script-src 'self' ${hashes.join(' ')}`;
}

/** The number the counter's bars show in a screenshot of the host page. */
function counterOnScreen(png: Buffer): number {
  const image = decodePng(png);
  let value = 0;
  for (let bit = 0; bit < 8; bit++) {
    // The 128×64 frame is drawn twice as large: each bar is 32 pixels wide.
    const x = 16 + bit * 32;
    const red = image.rgba[(32 * image.width + x) * 4] ?? 0;
    value = value * 2 + (red > 128 ? 1 : 0);
  }
  return value;
}

const LAST_FRAME = `events.filter((event) => 'frame' in event).at(-1)?.frame`;
// The frame drawn again with paused videos once playback has stopped: the page posts it
// after it says it stopped.
const STOPPED_ON = `(() => {
  const at = events.findIndex((event) => event.playing === false);
  return at === -1 ? undefined : events.slice(at).find((event) => 'frame' in event)?.frame;
})()`;

describe('kadra-video/player', () => {
  let browser: Browser;
  let work: string;
  let handler: SiteHandler;
  let http: HttpServer;
  let origin: string;

  beforeAll(async () => {
    work = await mkdtemp(path.join(tmpdir(), 'kadra-player-'));
    await mkdir(path.join(work, 'media'));
    browser = await launchBrowser();
    // A video whose every frame shows its own number, rendered by kadra.
    const counter = await bundle({ entry: path.join(examples, 'fixtures', 'video.tsx') });
    try {
      await renderVideo({
        site: counter,
        browser,
        composition: 'counter',
        output: path.join(work, 'media', 'counter.webm'),
        codec: 'vp9',
        crf: 10,
        concurrency: 1,
      });
    } finally {
      await counter.dispose();
    }
    const site = await buildSite({
      entry: path.join(examples, 'fixtures', 'player.tsx'),
      outDir: path.join(work, 'site'),
    });
    handler = await createSiteHandler({
      dir: site.dir,
      basePath: '/kadra/',
      assetRoots: { media: path.join(work, 'media') },
    });
    http = createServer((request, response) => {
      const url = new URL(request.url ?? '/', 'http://localhost');
      if (url.pathname === '/') {
        const composition = url.searchParams.get('composition') ?? 'counter';
        const media = url.searchParams.get('media') ?? 'browser';
        response.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        const scheme = url.searchParams.get('scheme') ?? 'light';
        const src = url.searchParams.get('src') ?? './kadra/';
        response.end(hostPage(composition, media, scheme, src));
        return;
      }
      if (url.pathname.startsWith('/player/')) {
        void resolveFileInRoot(playerDir, [url.pathname.slice('/player/'.length)]).then((file) =>
          sendFile(request, response, file),
        );
        return;
      }
      // The same site under a strict policy, with its script gone.
      if (url.pathname === '/broken/') {
        void readFile(path.join(site.dir, 'index.html'), 'utf8').then((html) => {
          response.writeHead(200, {
            'Content-Type': 'text/html; charset=utf-8',
            'Content-Security-Policy': strictPolicy(html),
          });
          response.end(html);
        });
        return;
      }
      if (url.pathname.startsWith('/broken/')) {
        response.writeHead(404).end();
        return;
      }
      handler(request, response);
    });
    await new Promise<void>((resolve) => http.listen(0, '127.0.0.1', resolve));
    const address = http.address();
    if (address === null || typeof address === 'string') throw new Error('No port');
    origin = `http://127.0.0.1:${String(address.port)}`;
  });

  afterAll(async () => {
    http.closeAllConnections();
    await new Promise((resolve) => http.close(resolve));
    await handler.close();
    await browser.close();
    await rm(work, { recursive: true, force: true });
  });

  async function open(composition: string, media = 'browser'): Promise<Page> {
    const page = await browser.newPage({ width: 256, height: 128 });
    await page.goto(`${origin}/?composition=${composition}&media=${media}`);
    await waitFor(page, `${LAST_FRAME} === 0`);
    return page;
  }

  async function seek(page: Page, frame: number): Promise<number> {
    await page.evaluate(`events.length = 0; player.seek(${String(frame)})`);
    await waitFor(page, `${LAST_FRAME} === ${String(frame)}`);
    return counterOnScreen(await page.screenshot());
  }

  it('loads a composition, fits it to the box and seeks to exact frames', async () => {
    const page = await open('counter');
    try {
      expect(await page.evaluate(`events.find((event) => 'ready' in event)`)).toEqual({
        ready: ['counter', 'clip', 'clear'],
      });
      expect(await page.evaluate(`player.metadata`)).toEqual({
        width: 128,
        height: 64,
        fps: 30,
        durationInFrames: 30,
      });
      expect(counterOnScreen(await page.screenshot())).toBe(0);
      for (const frame of [13, 29, 1]) expect(await seek(page, frame)).toBe(frame);
    } finally {
      await page.close();
    }
  });

  it('plays, reports its frames and stops on the frame it shows', async () => {
    const page = await open('counter');
    try {
      await page.evaluate(`events.length = 0; player.play()`);
      await waitFor(page, `events.some((event) => event.playing === true)`);
      await waitFor(page, `${LAST_FRAME} >= 10`);
      await page.evaluate(`player.pause()`);
      const stopped = (await waitFor(page, STOPPED_ON)) as number;
      const frames = (await page.evaluate(
        `events.filter((event) => 'frame' in event).map((event) => event.frame)`,
      )) as number[];
      expect(frames.length).toBeGreaterThan(3);
      expect(frames).toEqual([...frames].sort((a, b) => a - b));
      expect(stopped).toBe(frames.at(-1));
      expect(counterOnScreen(await page.screenshot())).toBe(stopped);
    } finally {
      await page.close();
    }
  });

  it('plays to the end and stops there, or loops', async () => {
    const page = await open('counter');
    try {
      await page.evaluate(`events.length = 0; player.seek(25); player.play()`);
      expect(await waitFor(page, STOPPED_ON)).toBe(29);
      expect(counterOnScreen(await page.screenshot())).toBe(29);
      await page.evaluate(`events.length = 0; player.update({ loop: true }); player.play()`);
      await waitFor(page, `events.some((event) => event.frame === 2)`);
      expect(await page.evaluate(`player.playing`)).toBe(true);
      await page.evaluate(`player.pause()`);
    } finally {
      await page.close();
    }
  });

  for (const media of ['browser', 'server']) {
    it(`draws the exact frame of a video played by the ${media}`, async () => {
      const page = await open('clip', media);
      try {
        expect(counterOnScreen(await page.screenshot())).toBe(0);
        for (const frame of [7, 19, 29, 3])
          expect(await seek(page, frame), String(frame)).toBe(frame);
        // After playback the video is paused on the very frame the player reports.
        await page.evaluate(`events.length = 0; player.seek(0); player.play()`);
        await waitFor(page, `${LAST_FRAME} >= 8`);
        await page.evaluate(`player.pause()`);
        const stopped = (await waitFor(page, STOPPED_ON)) as number;
        expect(counterOnScreen(await page.screenshot())).toBe(stopped);
      } finally {
        await page.close();
      }
    });
  }

  it('says when a frame fails, and when the composition is not there', async () => {
    const page = await browser.newPage({ width: 256, height: 128 });
    try {
      await page.goto(`${origin}/?composition=nope`);
      const error = await waitFor(page, `events.find((event) => event.error)?.error`);
      expect(error).toContain('No composition "nope"');
    } finally {
      await page.close();
    }
  });

  it('says at once when the script of the page does not load, under a strict policy', async () => {
    const page = await browser.newPage({ width: 256, height: 128 });
    try {
      await page.goto(`${origin}/?src=./broken/`);
      // Without the reason from the page, the player gives up after 30 s.
      const error = await waitFor(page, `events.find((event) => event.error)?.error`, 10_000);
      expect(error).toContain('Could not load entry.js');
    } finally {
      await page.close();
    }
  });

  for (const scheme of ['light', 'dark']) {
    it(`leaves transparent scenes clear on a page with a ${scheme} color scheme`, async () => {
      const page = await browser.newPage({ width: 256, height: 128 });
      try {
        await page.goto(`${origin}/?composition=clear&scheme=${scheme}`);
        await waitFor(page, `${LAST_FRAME} === 0`);
        const image = decodePng(await page.screenshot());
        const middle = (64 * image.width + 128) * 4;
        expect([...image.rgba.subarray(middle, middle + 3)]).toEqual([255, 0, 255]);
      } finally {
        await page.close();
      }
    });
  }

  it('serves the page only to frames of its own origin by default', async () => {
    const response = await fetch(`${origin}/kadra/`);
    expect(response.headers.get('content-security-policy')).toBe("frame-ancestors 'self'");
    expect(response.headers.get('cache-control')).toBe('no-cache');
  });
});
