import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  ASSETS_SEGMENT,
  parseRange,
  startServer,
  VIDEO_SEGMENT,
  type Server,
  type VideoFrames,
} from './server.ts';

describe('parseRange', () => {
  it('reads full, open and suffix ranges', () => {
    expect(parseRange('bytes=0-9', 100)).toEqual({ start: 0, end: 9 });
    expect(parseRange('bytes=90-', 100)).toEqual({ start: 90, end: 99 });
    expect(parseRange('bytes=-10', 100)).toEqual({ start: 90, end: 99 });
    expect(parseRange('bytes=50-500', 100)).toEqual({ start: 50, end: 99 });
  });

  it('flags ranges past the end and ignores malformed ones', () => {
    expect(parseRange('bytes=100-', 100)).toBe('unsatisfiable');
    expect(parseRange('bytes=9-1', 100)).toBe('unsatisfiable');
    expect(parseRange('bytes=-0', 100)).toBe('unsatisfiable');
    expect(parseRange('bytes=0-1,5-6', 100)).toBeUndefined();
    expect(parseRange('bytes=-', 100)).toBeUndefined();
    expect(parseRange(undefined, 100)).toBeUndefined();
  });
});

const decoded: { file: string; before: number }[] = [];
const videoFrames: VideoFrames = {
  frame(file, before) {
    decoded.push({ file, before });
    if (before > 10) return Promise.reject(new Error('Past the end of the test'));
    return Promise.resolve({
      time: 0.5,
      width: 2,
      height: 1,
      data: Buffer.from([1, 2, 3, 4, 5, 6, 7, 8]),
    });
  },
};

describe('startServer', () => {
  let dir: string;
  let server: Server;
  const body = 'abcdefghijklmnopqrstuvwxyz';

  beforeAll(async () => {
    dir = await mkdtemp(path.join(tmpdir(), 'kadra-server-'));
    await mkdir(path.join(dir, 'site', 'assets'), { recursive: true });
    await writeFile(path.join(dir, 'site', 'index.html'), '<!doctype html>');
    await writeFile(path.join(dir, 'site', 'assets', 'entry.js'), 'export {};');
    await mkdir(path.join(dir, 'media', 'clips'), { recursive: true });
    await writeFile(path.join(dir, 'media', 'clips', 'клип 1.cube'), body);
    await writeFile(path.join(dir, 'secret.txt'), 'outside');
    await symlink(path.join(dir, 'secret.txt'), path.join(dir, 'media', 'clips', 'link.txt'));
    server = await startServer({
      siteDir: path.join(dir, 'site'),
      assetRoots: { media: path.join(dir, 'media') },
      videoFrames,
    });
  });

  afterAll(async () => {
    await server.close();
    await rm(dir, { recursive: true, force: true });
  });

  const asset = (rel: string) =>
    `${server.url}${ASSETS_SEGMENT}/media/${rel.split('/').map(encodeURIComponent).join('/')}`;

  it('listens on 127.0.0.1 behind a random token', () => {
    expect(server.url).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/[0-9a-f-]{36}\/$/);
  });

  it('serves the bundle, index.html at the root', async () => {
    const index = await fetch(server.url);
    expect(index.headers.get('content-type')).toBe('text/html; charset=utf-8');
    expect(await index.text()).toBe('<!doctype html>');
    const script = await fetch(`${server.url}assets/entry.js`);
    expect(script.headers.get('content-type')).toBe('text/javascript; charset=utf-8');
    expect(await script.text()).toBe('export {};');
  });

  it('serves asset roots with their type', async () => {
    const response = await fetch(asset('clips/клип 1.cube'));
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toContain('text/plain');
    expect(await response.text()).toBe(body);
  });

  it('answers byte ranges', async () => {
    const response = await fetch(asset('clips/клип 1.cube'), { headers: { Range: 'bytes=2-4' } });
    expect(response.status).toBe(206);
    expect(response.headers.get('content-range')).toBe(`bytes 2-4/${String(body.length)}`);
    expect(await response.text()).toBe('cde');
    const past = await fetch(asset('clips/клип 1.cube'), { headers: { Range: 'bytes=999-' } });
    expect(past.status).toBe(416);
  });

  it('refuses a wrong token, unknown roots, traversal and links out of the root', async () => {
    const origin = new URL(server.url).origin;
    const paths = [
      `${origin}/wrong-token/index.html`,
      `${origin}/`,
      `${server.url}${ASSETS_SEGMENT}/library/clips/x`,
      `${server.url}${ASSETS_SEGMENT}/constructor/x`,
      `${server.url}${ASSETS_SEGMENT}/media/..%2Fsecret.txt`,
      `${server.url}${ASSETS_SEGMENT}/media/clips/%2E%2E/%2E%2E/secret.txt`,
      `${server.url}..%2Fsecret.txt`,
      asset('clips/link.txt'),
      asset('clips'),
      `${server.url}${ASSETS_SEGMENT}/media`,
    ];
    for (const url of paths) {
      const response = await fetch(url);
      expect(response.status, url).toBe(404);
    }
  });

  it('accepts only GET and HEAD', async () => {
    const response = await fetch(asset('clips/клип 1.cube'), { method: 'POST' });
    expect(response.status).toBe(405);
    const head = await fetch(asset('clips/клип 1.cube'), { method: 'HEAD' });
    expect(head.headers.get('content-length')).toBe(String(body.length));
  });

  it('rejects asset root names that do not fit in a URL segment', async () => {
    await expect(startServer({ siteDir: dir, assetRoots: { 'my media': dir } })).rejects.toThrow(
      'Asset root name "my media" may only use letters, digits, "-" and "_"',
    );
  });

  describe('video frames', () => {
    const frameUrl = (src: string, before: number) =>
      `${server.url}${VIDEO_SEGMENT}?src=${encodeURIComponent(src)}&before=${String(before)}`;

    it('decodes a served file and answers raw RGBA with its size', async () => {
      decoded.length = 0;
      const response = await fetch(frameUrl(asset('clips/клип 1.cube'), 0.25));
      expect(response.status).toBe(200);
      expect(response.headers.get('x-kadra-width')).toBe('2');
      expect(response.headers.get('x-kadra-height')).toBe('1');
      expect(response.headers.get('x-kadra-time')).toBe('0.5');
      expect([...new Uint8Array(await response.arrayBuffer())]).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
      expect(decoded).toHaveLength(1);
      expect(decoded[0]?.file).toContain(path.join('media', 'clips', 'клип 1.cube'));
      expect(decoded[0]?.before).toBe(0.25);
    });

    it('decodes bundle files too', async () => {
      const response = await fetch(frameUrl(`${server.url}assets/entry.js`, 1));
      expect(response.status).toBe(200);
    });

    it('decodes only files this server serves', async () => {
      const origin = new URL(server.url).origin;
      for (const src of [
        'https://example.com/clip.mp4',
        `${origin}/wrong-token/assets/entry.js`,
        'file:///etc/hosts',
      ]) {
        const response = await fetch(frameUrl(src, 1));
        expect(response.status, src).toBe(400);
        expect(await response.text()).toBe(
          `${src} is not served by kadra: use assetUrl() or import the file`,
        );
      }
      const missing = await fetch(frameUrl(asset('clips/nope.mp4'), 1));
      expect(missing.status).toBe(404);
      expect(await missing.text()).toBe(`No file at ${asset('clips/nope.mp4')}`);
      const outside = await fetch(frameUrl(asset('clips/link.txt'), 1));
      expect(outside.status).toBe(404);
    });

    it('passes the decoder error on', async () => {
      const response = await fetch(frameUrl(asset('clips/клип 1.cube'), 11));
      expect(response.status).toBe(500);
      expect(await response.text()).toBe('Past the end of the test');
    });

    it('is not there without a decoder', async () => {
      const plain = await startServer({ siteDir: path.join(dir, 'site') });
      try {
        const response = await fetch(`${plain.url}${VIDEO_SEGMENT}?src=x&before=1`);
        expect(response.status).toBe(404);
      } finally {
        await plain.close();
      }
    });
  });
});
