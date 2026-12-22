import { mkdir, mkdtemp, readdir, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { createServer, get, type Server as HttpServer } from 'node:http';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { SITE_MANIFEST } from './bundle.ts';
import { buildSite, checkSite, createSiteHandler, serveSite, type SiteHandler } from './site.ts';
import { kadraVersion } from './version.ts';

let dir: string;
let version: string;

beforeAll(async () => {
  dir = await realpath(await mkdtemp(path.join(tmpdir(), 'kadra-site-test-')));
  version = await kadraVersion();
});

afterAll(async () => {
  await rm(dir, { recursive: true, force: true });
});

/** A site folder as kadra bundle writes one, by hand. */
async function makeSite(name: string, kadra = version): Promise<string> {
  const site = path.join(dir, name);
  await mkdir(path.join(site, 'assets'), { recursive: true });
  await writeFile(path.join(site, 'index.html'), '<!doctype html>');
  await writeFile(path.join(site, 'assets', 'entry.js'), 'export {};');
  await writeFile(path.join(site, SITE_MANIFEST), JSON.stringify({ kadra }));
  return site;
}

describe('buildSite', () => {
  it('refuses a folder with other files, and a file', async () => {
    const entry = path.join(dir, 'entry.tsx');
    await writeFile(entry, 'export default [];\n');
    const busy = path.join(dir, 'busy');
    await mkdir(busy);
    await writeFile(path.join(busy, 'notes.txt'), 'mine');
    await expect(buildSite({ entry, outDir: busy })).rejects.toThrow(
      `${busy} is not empty and holds no site built by kadra; give a new or empty folder`,
    );
    expect(await readFile(path.join(busy, 'notes.txt'), 'utf8')).toBe('mine');
    await expect(buildSite({ entry, outDir: path.join(busy, 'notes.txt') })).rejects.toThrow(
      'is a file; give a folder for the site',
    );
  });

  it('keeps an earlier build when the new one fails, and leaves nothing behind', async () => {
    const entry = path.join(dir, 'broken.tsx');
    await writeFile(entry, "import './missing.ts';\nexport default [];\n");
    const earlier = await makeSite('earlier');
    await expect(buildSite({ entry, outDir: earlier })).rejects.toThrow(
      `Could not bundle ${entry}:`,
    );
    expect((await readdir(earlier)).sort()).toEqual(['assets', 'index.html', SITE_MANIFEST]);
    expect((await readdir(dir)).filter((name) => name.startsWith('.earlier-'))).toEqual([]);
  });

  it('says when the entry is missing', async () => {
    const entry = path.join(dir, 'nope.tsx');
    await expect(buildSite({ entry, outDir: path.join(dir, 'out') })).rejects.toThrow(
      `No project entry file at ${entry}`,
    );
  });
});

describe('checkSite', () => {
  it('takes a site of this kadra only', async () => {
    const site = await makeSite('current');
    expect(await checkSite(site)).toBe(site);
    const old = await makeSite('old', '0.0.1');
    await expect(checkSite(old)).rejects.toThrow(
      `${old} was built by kadra 0.0.1 and this is kadra ${version}; build it again with this version`,
    );
    await expect(serveSite({ dir: old })).rejects.toThrow('was built by kadra 0.0.1');
    await expect(checkSite(path.join(dir, 'nowhere'))).rejects.toThrow(
      `is not a site built by kadra: it has no ${SITE_MANIFEST}`,
    );
    const broken = await makeSite('broken');
    await writeFile(path.join(broken, SITE_MANIFEST), '{"kadra": 1');
    await expect(checkSite(broken)).rejects.toThrow('is not a kadra site manifest');
  });
});

describe('serveSite', () => {
  it('serves a built site on 127.0.0.1 and keeps its files', async () => {
    const site = await makeSite('served');
    const served = await serveSite({ dir: site });
    try {
      expect(served.url).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/[0-9a-f-]{36}\/$/);
      expect(await (await fetch(`${served.url}assets/entry.js`)).text()).toBe('export {};');
    } finally {
      await served.dispose();
    }
    expect((await readdir(site)).sort()).toEqual(['assets', 'index.html', SITE_MANIFEST]);
  });
});

describe('createSiteHandler', () => {
  let handler: SiteHandler;
  let http: HttpServer;
  let origin: string;
  let passed: string[];

  beforeAll(async () => {
    const site = await makeSite('handled');
    const media = path.join(dir, 'media');
    await mkdir(media, { recursive: true });
    await writeFile(path.join(media, 'notes.txt'), 'abcdef');
    await writeFile(path.join(media, '.env'), 'hidden');
    handler = await createSiteHandler({
      dir: site,
      basePath: '/studio/kadra',
      assetRoots: { media },
    });
    passed = [];
    http = createServer((request, response) => {
      handler(request, response, () => {
        passed.push(request.url ?? '');
        response.writeHead(204).end();
      });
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
    await handler.close();
  });

  const rawStatus = (target: string) =>
    new Promise<number | undefined>((resolve, reject) => {
      get({ host: '127.0.0.1', port: new URL(origin).port, path: target }, (response) => {
        response.resume();
        response.on('end', () => {
          resolve(response.statusCode);
        });
      }).on('error', reject);
    });

  it('serves the page below its base path, to frames of its own origin', async () => {
    const page = await fetch(`${origin}/studio/kadra/`);
    expect(page.status).toBe(200);
    expect(await page.text()).toBe('<!doctype html>');
    expect(page.headers.get('content-security-policy')).toBe("frame-ancestors 'self'");
    expect(page.headers.get('cache-control')).toBe('no-cache');
    expect(page.headers.get('x-content-type-options')).toBe('nosniff');
    const script = await fetch(`${origin}/studio/kadra/assets/entry.js`);
    expect(script.headers.get('content-security-policy')).toBeNull();
  });

  it('sends the base without its slash to the base', async () => {
    const response = await fetch(`${origin}/studio/kadra?x=1`, { redirect: 'manual' });
    expect(response.status).toBe(308);
    expect(response.headers.get('location')).toBe('kadra/?x=1');
  });

  it('leaves other paths to the next handler', async () => {
    const response = await fetch(`${origin}/studio/other`);
    expect(response.status).toBe(204);
    expect(passed).toContain('/studio/other');
  });

  it('serves asset roots in ranges, and answers 304 for a file the browser has', async () => {
    const whole = await fetch(`${origin}/studio/kadra/@assets/media/notes.txt`);
    expect(await whole.text()).toBe('abcdef');
    const modified = whole.headers.get('last-modified') ?? '';
    expect(modified).not.toBe('');
    const again = await fetch(`${origin}/studio/kadra/@assets/media/notes.txt`, {
      headers: { 'If-Modified-Since': modified },
    });
    expect(again.status).toBe(304);
    const part = await fetch(`${origin}/studio/kadra/@assets/media/notes.txt`, {
      headers: { Range: 'bytes=1-2', 'If-Modified-Since': modified },
    });
    expect(part.status).toBe(206);
    expect(await part.text()).toBe('bc');
  });

  it('refuses hidden files, folded paths, foreign media and other methods', async () => {
    expect((await fetch(`${origin}/studio/kadra/@assets/media/.env`)).status).toBe(404);
    expect((await fetch(`${origin}/studio/kadra/kadra-nope.json`)).status).toBe(404);
    expect(await rawStatus('/studio/kadra/@assets/media/../../handled/index.html')).toBe(404);
    expect(await rawStatus('/studio/kadra/%2e%2e/handled/index.html')).toBe(404);
    const video = await fetch(
      `${origin}/studio/kadra/@video?src=${encodeURIComponent('file:///etc/hosts')}&before=0`,
    );
    expect(video.status).toBe(400);
    const sound = await fetch(
      `${origin}/studio/kadra/@sound?src=${encodeURIComponent('/etc/hosts')}`,
    );
    expect(sound.status).toBe(400);
    const missing = await fetch(`${origin}/studio/kadra/@video?src=nope.mp4&before=0`);
    expect(missing.status).toBe(404);
    const post = await fetch(`${origin}/studio/kadra/`, { method: 'POST' });
    expect(post.status).toBe(405);
  });

  it('takes the frame ancestors given, and none for an empty list', async () => {
    const site = await makeSite('framed');
    for (const [ancestors, header] of [
      [["'self'", 'https://studio.example'], "frame-ancestors 'self' https://studio.example"],
      [[], "frame-ancestors 'none'"],
    ] as const) {
      const own = await createSiteHandler({ dir: site, frameAncestors: ancestors });
      const server = createServer((request, response) => {
        own(request, response);
      });
      await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
      const address = server.address();
      try {
        if (address === null || typeof address === 'string') throw new Error('No port');
        const page = await fetch(`http://127.0.0.1:${String(address.port)}/`);
        expect(page.headers.get('content-security-policy')).toBe(header);
      } finally {
        server.closeAllConnections();
        await new Promise((resolve) => server.close(resolve));
        await own.close();
      }
    }
  });

  it('refuses a base path that is not a plain path', async () => {
    const site = await makeSite('based');
    for (const basePath of ['kadra/', '/a/../b/', '/a?b']) {
      await expect(createSiteHandler({ dir: site, basePath })).rejects.toThrow(
        'basePath must be a plain path starting with "/"',
      );
    }
  });
});
