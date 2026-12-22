import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { get } from 'node:http';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { launchBrowser, type Browser } from '../browser/launch.ts';
import type { Page } from '../browser/page.ts';
import { bundle } from '../bundle.ts';
import { renderStill } from '../render-still.ts';
import { decodePng } from '../testing/png.ts';
import { ssim } from '../testing/ssim.ts';
import { startPreview } from './preview.ts';

const examples = path.resolve(import.meta.dirname, '../../../../../examples');

/** Resolves with the value of `expression` in the page once it is truthy. */
function waitFor(page: Page, expression: string, timeoutMs = 20_000): Promise<unknown> {
  return page.evaluate(
    `new Promise((resolve, reject) => {
      const started = Date.now();
      const check = () => {
        let value;
        try { value = ${expression}; } catch { value = undefined; }
        if (value) resolve(value);
        else if (Date.now() - started > ${String(timeoutMs)}) {
          reject(new Error('Timed out waiting for ' + ${JSON.stringify(expression)}));
        } else setTimeout(check, 50);
      };
      check();
    })`,
    { timeoutMs: timeoutMs + 5_000 },
  );
}

/** The status of a GET of `target` sent as written; fetch would fold `..` first. */
function rawStatus(url: string, target: string): Promise<number | undefined> {
  return new Promise((resolve, reject) => {
    get({ host: '127.0.0.1', port: new URL(url).port, path: target }, (response) => {
      response.resume();
      response.on('end', () => {
        resolve(response.statusCode);
      });
    }).on('error', reject);
  });
}

const SHOWN = `document.getElementById('stage').dataset.shown`;
const IN_FRAME = `document.getElementById('render').contentDocument`;

describe('startPreview', () => {
  let browser: Browser;

  beforeAll(async () => {
    browser = await launchBrowser();
  });

  afterAll(async () => {
    await browser.close();
  });

  it('draws a frame as renderStill does, with video frames from the same server', async () => {
    const entry = path.join(examples, 'video-with-title/index.tsx');
    const props = { title: 'In the preview' };
    const preview = await startPreview({ entry, port: 0 });
    const page = await browser.newPage({ width: 1280, height: 720 });
    let shown: Buffer;
    try {
      await page.goto(preview.renderUrl);
      await waitFor(page, `typeof window.__kadra === 'object'`);
      const result = await page.evaluate(
        `window.__kadra.show('video-with-title', ${JSON.stringify(props)}, 45, {})`,
      );
      expect(result).toMatchObject({ ok: true });
      shown = await page.screenshot();
    } finally {
      await page.close();
      await preview.close();
    }
    const site = await bundle({ entry });
    try {
      const still = await renderStill({
        site,
        browser,
        composition: 'video-with-title',
        props,
        frame: 45,
      });
      const score = ssim(decodePng(shown), decodePng(still));
      expect(score.mean).toBeGreaterThanOrEqual(0.995);
      expect(score.worst).toBeGreaterThanOrEqual(0.9);
    } finally {
      await site.dispose();
    }
  });

  it('lists the compositions, steps through frames and takes props', async () => {
    const preview = await startPreview({
      entry: path.join(examples, 'hello-world/index.tsx'),
      port: 0,
    });
    const page = await browser.newPage({ width: 1280, height: 800 });
    try {
      await page.goto(`${preview.url}?composition=hello-world&frame=30`);
      expect(await waitFor(page, `${SHOWN} === 'hello-world:30'`)).toBe(true);
      expect(
        await page.evaluate(
          `[...document.getElementById('composition').options].map((option) => option.value)`,
        ),
      ).toEqual(['hello-world']);
      expect(await page.evaluate(`document.getElementById('meta').textContent`)).toMatch(
        /^1280×720 · 30 fps · 90 frames \(0:03\.000\)/,
      );

      await page.evaluate(
        `document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', shiftKey: true, bubbles: true }))`,
      );
      await waitFor(page, `${SHOWN} === 'hello-world:60'`);
      expect(await page.evaluate(`new URL(location.href).searchParams.get('frame')`)).toBe('60');

      await page.evaluate(`(() => {
        const props = document.getElementById('props');
        props.value = '{"title": "From the test"}';
        props.dispatchEvent(new Event('input'));
      })()`);
      await waitFor(page, `${IN_FRAME}.body.textContent.includes('From the test')`);

      await page.evaluate(`(() => {
        const props = document.getElementById('props');
        props.value = '{"title": ';
        props.dispatchEvent(new Event('input'));
      })()`);
      expect(await waitFor(page, `document.getElementById('props-error').textContent`)).toMatch(
        /JSON/,
      );
    } finally {
      await page.close();
      await preview.close();
    }
  });

  it('plays in real time with sound, and every frame without', async () => {
    const preview = await startPreview({
      entry: path.join(examples, 'video-with-title/index.tsx'),
      port: 0,
    });
    const page = await browser.newPage({ width: 1280, height: 800 });
    const STATUS = `document.getElementById('status').textContent`;
    const PRESSED = `document.getElementById('play').getAttribute('aria-pressed')`;
    const FRAME = `Number(document.getElementById('frame-number').value)`;
    try {
      await page.goto(`${preview.url}?composition=video-with-title&frame=0`);
      await waitFor(page, `${SHOWN} === 'video-with-title:0'`);

      await page.evaluate(`document.getElementById('play').click()`);
      expect(await waitFor(page, `${STATUS}.startsWith('Playing') && ${STATUS}`)).toMatch(
        /^Playing · \d+ fps of 30$/,
      );
      await waitFor(page, `${FRAME} >= 15`);
      await page.evaluate(
        `document.body.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', bubbles: true }))`,
      );
      await waitFor(page, `${PRESSED} === 'false'`);
      expect(await page.evaluate(`document.getElementById('error').textContent`)).toBe('');
      expect(await page.evaluate(`new URL(location.href).searchParams.get('frame')`)).toBe(
        String(await page.evaluate(FRAME)),
      );

      await page.evaluate(`(() => {
        document.getElementById('every-frame').click();
        document.getElementById('play').click();
      })()`);
      expect(await waitFor(page, `${STATUS}.startsWith('Playing') && ${STATUS}`)).toMatch(
        /^Playing every frame · \d+ fps of 30$/,
      );
      await page.evaluate(`document.getElementById('play').click()`);
      await waitFor(page, `${PRESSED} === 'false'`);

      // The sound the preview plays for the clip: its track, which the browser seeks in.
      const shown = (await page.evaluate(
        `document.getElementById('render').contentWindow.__kadra.show('video-with-title', {}, 10, {})`,
      )) as { value: { sounds: { src: string }[] } };
      const src = shown.value.sounds[0]?.src ?? '';
      expect(src.startsWith(preview.renderUrl)).toBe(true);
      // The page names sources by their path below the render page.
      const relative = src.slice(preview.renderUrl.length);
      const track = `${preview.renderUrl}@sound?src=${encodeURIComponent(relative)}`;
      const whole = await fetch(track);
      expect(whole.status).toBe(200);
      expect(whole.headers.get('content-type')).toBe('audio/wav');
      const bytes = Buffer.from(await whole.arrayBuffer());
      expect(bytes.toString('ascii', 0, 4)).toBe('RIFF');
      const part = await fetch(track, { headers: { Range: 'bytes=100-199' } });
      expect(part.status).toBe(206);
      expect(Buffer.from(await part.arrayBuffer())).toEqual(bytes.subarray(100, 200));
    } finally {
      await page.close();
      await preview.close();
    }
  });

  it('reloads the frame when a scene file changes, on the same frame', async () => {
    // Inside the examples, so that the scene finds kadra-video and React.
    const dir = await mkdtemp(path.join(examples, 'fixtures/.preview-'));
    const entry = path.join(dir, 'scene.tsx');
    const scene = (color: string) => `import { defineComposition } from 'kadra-video';

export default defineComposition({
  id: 'box',
  component: () => <div id="box" style={{ width: '100%', height: '100%', background: '${color}' }} />,
  defaultProps: {},
  metadata: { width: 64, height: 36, fps: 30, durationInFrames: 30 },
});
`;
    await writeFile(entry, scene('rgb(255, 0, 0)'));
    const preview = await startPreview({ entry, port: 0 });
    const page = await browser.newPage({ width: 800, height: 600 });
    try {
      await page.goto(`${preview.url}?frame=12`);
      await waitFor(page, `${SHOWN} === 'box:12'`);
      expect(await page.evaluate(`${IN_FRAME}.getElementById('box').style.background`)).toBe(
        'rgb(255, 0, 0)',
      );

      await writeFile(entry, scene('rgb(0, 0, 255)'));
      await waitFor(
        page,
        `${IN_FRAME}.getElementById('box')?.style.background === 'rgb(0, 0, 255)'`,
      );
      expect(await page.evaluate(`document.getElementById('frame-number').value`)).toBe('12');

      await writeFile(entry, `${scene('rgb(0, 0, 255)')}\nconst broken = <div>;\n`);
      expect(
        await waitFor(page, `document.getElementById('error').textContent || undefined`),
      ).toMatch(/scene\.tsx/);
    } finally {
      await page.close();
      await preview.close();
      await rm(dir, { recursive: true, force: true });
    }
  });

  it('serves files only below its token', async () => {
    const preview = await startPreview({
      entry: path.join(examples, 'hello-world/index.tsx'),
      port: 0,
    });
    try {
      const origin = new URL(preview.url).origin;
      expect((await fetch(preview.url)).status).toBe(200);
      expect((await fetch(`${origin}/`)).status).toBe(404);
      expect((await fetch(`${origin}/render/`)).status).toBe(404);
      expect((await fetch(`${preview.url}../package.json`)).status).toBe(404);
      const outside = await fetch(
        `${preview.renderUrl}@video?src=${encodeURIComponent('file:///etc/passwd')}&before=1`,
      );
      expect(outside.status).toBe(400);
      const sound = await fetch(
        `${preview.renderUrl}@sound?src=${encodeURIComponent('file:///etc/passwd')}`,
      );
      expect(sound.status).toBe(400);
    } finally {
      await preview.close();
    }
  });

  it('leaves NODE_ENV set by Vite only while it is open', async () => {
    const saved = process.env.NODE_ENV;
    Reflect.deleteProperty(process.env, 'NODE_ENV');
    let preview: Awaited<ReturnType<typeof startPreview>> | undefined;
    try {
      preview = await startPreview({
        entry: path.join(examples, 'hello-world/index.tsx'),
        port: 0,
      });
      expect(process.env.NODE_ENV).toBe('development');
      await preview.close();
      expect(process.env.NODE_ENV).toBeUndefined();
    } finally {
      await preview?.close();
      if (saved === undefined) Reflect.deleteProperty(process.env, 'NODE_ENV');
      else process.env.NODE_ENV = saved;
    }
  });

  it('serves no hidden file and no path that URL parsing would fold', async () => {
    // In a hidden folder itself: only the names below the project count.
    const dir = await mkdtemp(path.join(examples, 'fixtures/.preview-'));
    const entry = path.join(dir, 'scene.tsx');
    await writeFile(entry, 'export default [];');
    await writeFile(path.join(dir, 'plain.txt'), 'plain');
    await writeFile(path.join(dir, '.npmrc'), 'hidden');
    await mkdir(path.join(dir, '.cache'));
    await writeFile(path.join(dir, '.cache', 'x.json'), '{}');
    await mkdir(path.join(dir, 'media'));
    await writeFile(path.join(dir, 'media', 'ok.txt'), 'ok');
    await writeFile(path.join(dir, 'media', '.env'), 'hidden');
    const preview = await startPreview({
      entry,
      port: 0,
      assetRoots: { media: path.join(dir, 'media') },
    });
    try {
      const render = preview.renderUrl;
      expect(await (await fetch(`${render}plain.txt`)).text()).toBe('plain');
      expect(await (await fetch(`${render}@assets/media/ok.txt`)).text()).toBe('ok');
      for (const url of [
        `${render}.npmrc`,
        `${render}.npmrc?raw`,
        `${render}.cache/x.json`,
        `${render}@fs${path.join(dir, '.npmrc')}`,
        // The workspace's own hidden files.
        `${render}@fs${path.resolve(examples, '..', '.gitignore')}`,
        `${render}@assets/media/.env`,
        `${render}@video?src=.npmrc&before=1`,
        `${render}@sound?src=.npmrc`,
      ]) {
        expect((await fetch(url)).status, url).toBe(404);
      }
      const base = new URL(render).pathname;
      expect(await rawStatus(render, `${base}plain.txt`)).toBe(200);
      for (const target of [
        `${base}media/../plain.txt`,
        `${base}@assets/media/%2e%2e/plain.txt`,
        `${base}@assets/media/..%5Cplain.txt`,
      ]) {
        expect(await rawStatus(render, target), target).toBe(404);
      }
    } finally {
      await preview.close();
      await rm(dir, { recursive: true, force: true });
    }
  });
});
