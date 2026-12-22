import { mkdir, mkdtemp, realpath, rm, symlink, writeFile } from 'node:fs/promises';
import { createServer, get, request as httpRequest, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { fileAt, type OpenedFile, type ServedFile } from './files.ts';
import {
  ASSETS_SEGMENT,
  hasPlainPath,
  parseRange,
  sendFile,
  siteSegments,
  SOUND_SEGMENT,
  startServer,
  VIDEO_SEGMENT,
  type Server,
  type SoundTrackSource,
  type VideoFrames,
} from './server.ts';
import { inputPath } from './video/tools.ts';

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

describe('hasPlainPath', () => {
  it('accepts paths that URL parsing keeps as written', () => {
    for (const url of [
      '/t/@assets/media/clip.mp4',
      '/t/a..b/..c/c.',
      '/t/%2e%2e%2f/x',
      '/t/x?src=../y',
      '/t/x#..',
      'http://127.0.0.1:1/t/@assets/media/clip.mp4',
    ]) {
      expect(hasPlainPath(url), url).toBe(true);
    }
  });

  it('refuses dot segments, plain or encoded, backslashes, tabs and newlines', () => {
    for (const url of [
      '/t/../x',
      '/t/./x',
      '/t/..',
      '/t/%2e%2E/x',
      '/t/.%2e/x',
      '/t/%2e/x',
      '/t/a\\b',
      '/t/.\t./x',
      '/t/a\nb',
      'http://127.0.0.1:1/t/../x',
      'http://127.0.0.1:1\\t/x',
    ]) {
      expect(hasPlainPath(url), JSON.stringify(url)).toBe(false);
    }
  });
});

describe('siteSegments', () => {
  it('reads a path relative to the site', () => {
    expect(siteSegments('assets/entry.js')).toEqual(['assets', 'entry.js']);
    expect(siteSegments('@assets/media/day%201/clip.mp4?x#y')).toEqual([
      '@assets',
      'media',
      'day 1',
      'clip.mp4',
    ]);
  });

  it('calls absolute URLs foreign and refuses paths that would fold', () => {
    for (const src of ['https://example.com/a.mp4', 'file:///etc/hosts', '/a.mp4', '//x/a']) {
      expect(siteSegments(src), src).toBe('foreign');
    }
    for (const src of ['', '../a.mp4', 'a/%2e%2e/b', 'a\\b', '%E0%A4%A']) {
      expect(siteSegments(src), src).toBeUndefined();
    }
  });
});

describe('sendFile', () => {
  // More than the socket buffers hold, so a client can leave in the middle.
  const SIZE = 16 * 1024 * 1024;
  let dir: string;
  let file: ServedFile;
  let opened: OpenedFile[];

  beforeAll(async () => {
    dir = await realpath(await mkdtemp(path.join(tmpdir(), 'kadra-send-')));
    await writeFile(path.join(dir, 'clip.mp4'), Buffer.alloc(SIZE, 1));
    const served = await fileAt(path.join(dir, 'clip.mp4'));
    if (!served) throw new Error('No test file');
    file = {
      path: served.path,
      open: async () => {
        const result = await served.open();
        if (result) opened.push(result);
        return result;
      },
    };
  });

  beforeEach(() => {
    opened = [];
  });

  afterAll(() => rm(dir, { recursive: true, force: true }));

  /**
   * Answers one request with `sendFile()`, once `ready` is done, and waits for it to end.
   * `leave` says when the client hangs up; without it, the client reads to the end.
   */
  const send = async (
    options: {
      method?: string;
      headers?: Record<string, string>;
      ready?: (response: ServerResponse) => Promise<unknown>;
      leave?: 'before the answer' | 'in the middle';
    } = {},
  ) => {
    const answered = Promise.withResolvers<undefined>();
    const server = createServer((request, response) => {
      const answer = async () => {
        await options.ready?.(response);
        await sendFile(request, response, file, { revalidate: true });
      };
      answer().then(() => {
        answered.resolve(undefined);
      }, answered.reject);
      if (options.leave === 'before the answer') client.destroy();
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const { port } = server.address() as AddressInfo;
    const { method = 'GET', headers = {} } = options;
    let received = 0;
    const client = httpRequest({ host: '127.0.0.1', port, method, headers, agent: false });
    const done = new Promise<void>((resolve) => client.once('close', resolve));
    client.on('error', () => undefined);
    client.on('response', (response) => {
      response.on('error', () => undefined);
      response.on('data', (chunk: Buffer) => {
        received += chunk.length;
        if (options.leave === 'in the middle') client.destroy();
      });
    });
    client.end();
    try {
      await Promise.all([answered.promise, done]);
    } finally {
      server.closeAllConnections();
      await new Promise((resolve) => server.close(resolve));
    }
    return received;
  };

  /** Node ends the process when it collects a file left open, so none may be. */
  const expectClosed = () => {
    expect(opened.map(({ handle }) => handle.fd)).toEqual([-1]);
  };

  it('closes the file once it is sent', async () => {
    expect(await send()).toBe(SIZE);
    expectClosed();
  });

  it('closes the file for a client that left before the answer', async () => {
    await send({
      leave: 'before the answer',
      ready: (response) => new Promise((resolve) => response.once('close', resolve)),
    });
    expectClosed();
  });

  it('closes the file for a client that leaves in the middle', async () => {
    expect(await send({ leave: 'in the middle' })).toBeLessThan(SIZE);
    expectClosed();
  });

  it('closes the file behind an answer without a body', async () => {
    const modified = new Date(Date.now() + 60_000).toUTCString();
    for (const request of [
      { method: 'HEAD' },
      { headers: { 'If-Modified-Since': modified } },
      { headers: { Range: `bytes=${String(SIZE)}-` } },
    ]) {
      opened = [];
      expect(await send(request)).toBe(0);
      expectClosed();
    }
  });
});

const decoded: { file: string; before: number }[] = [];
const videoFrames: VideoFrames = {
  frame(file, before) {
    decoded.push({ file: inputPath(file), before });
    if (before > 10) return Promise.reject(new Error('Past the end of the test'));
    return Promise.resolve({
      time: 0.5,
      width: 2,
      height: 1,
      data: Buffer.from([1, 2, 3, 4, 5, 6, 7, 8]),
    });
  },
};

const soundTracks: SoundTrackSource = {
  track: (file) => (file.path.endsWith('.cube') ? fileAt(file.path) : Promise.resolve(undefined)),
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
    await writeFile(path.join(dir, 'site', '.env'), 'hidden');
    await writeFile(path.join(dir, 'media', '.env'), 'hidden');
    await mkdir(path.join(dir, 'media', '.git'));
    await writeFile(path.join(dir, 'media', '.git', 'config'), 'hidden');
    await symlink(path.join(dir, 'secret.txt'), path.join(dir, 'media', 'clips', 'link.txt'));
    await symlink(dir, path.join(dir, 'media', 'up'));
    server = await startServer({
      siteDir: path.join(dir, 'site'),
      assetRoots: { media: path.join(dir, 'media') },
      videoFrames,
      soundTracks,
    });
  });

  afterAll(async () => {
    await server.close();
    await rm(dir, { recursive: true, force: true });
  });

  const assetPath = (rel: string) =>
    `${ASSETS_SEGMENT}/media/${rel.split('/').map(encodeURIComponent).join('/')}`;
  const asset = (rel: string) => `${server.url}${assetPath(rel)}`;

  /** Sends `target` as written; fetch would fold `..` and `\\` before sending it. */
  const rawGet = (target: string) =>
    new Promise<{ status: number | undefined; body: string }>((resolve, reject) => {
      const { port } = new URL(server.url);
      get({ host: '127.0.0.1', port, path: target }, (response) => {
        let text = '';
        response.setEncoding('utf8');
        response.on('data', (chunk: string) => (text += chunk));
        response.on('end', () => {
          resolve({ status: response.statusCode, body: text });
        });
      }).on('error', reject);
    });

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

  it('refuses raw paths that URL parsing would fold, whatever they lead to', async () => {
    const token = new URL(server.url).pathname.slice(1, -1);
    const media = `/${token}/${ASSETS_SEGMENT}/media`;
    expect((await rawGet(`${media}/clips/%D0%BA%D0%BB%D0%B8%D0%BF%201.cube`)).body).toBe(body);
    for (const target of [
      `${media}/../../index.html`,
      `${media}/clips/../../../secret.txt`,
      `${media}/clips/./%D0%BA%D0%BB%D0%B8%D0%BF%201.cube`,
      `${media}/clips/%2e%2e/%2E%2E/%2e%2e/secret.txt`,
      `${media}/clips/.%2e/%2e./%2e%2e/secret.txt`,
      `${media}/..%2F..%2Fsecret.txt`,
      `${media}/%2e%2e%2f%2e%2e%2fsecret.txt`,
      `${media}/..%5C..%5Csecret.txt`,
      `${media}/clips\\..\\..\\..\\secret.txt`,
      `${media}/%252e%252e/%252e%252e/secret.txt`,
      `${media}/clips/link.txt%00.cube`,
      `${media}/%00`,
    ]) {
      const { status, body: text } = await rawGet(target);
      expect(status, target).toBe(404);
      expect(text, target).toBe('');
    }
  });

  it('refuses hidden files and links to folders out of the root', async () => {
    for (const url of [
      `${server.url}.env`,
      asset('.env'),
      asset('.git/config'),
      asset('up/secret.txt'),
      asset('up/site/index.html'),
    ]) {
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
      const response = await fetch(frameUrl(assetPath('clips/клип 1.cube'), 0.25));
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
      const response = await fetch(frameUrl('assets/entry.js', 1));
      expect(response.status).toBe(200);
    });

    it('decodes only files this server serves, named relative to the site', async () => {
      const origin = new URL(server.url).origin;
      for (const src of [
        'https://example.com/clip.mp4',
        `${origin}/wrong-token/assets/entry.js`,
        // The page sends paths below the site, never URLs, not even of the site itself.
        `${server.url}assets/entry.js`,
        '/assets/entry.js',
        'file:///etc/hosts',
      ]) {
        const response = await fetch(frameUrl(src, 1));
        expect(response.status, src).toBe(400);
        expect(await response.text()).toBe(
          `${src} is not served by kadra: use assetUrl() or import the file`,
        );
      }
      const missing = await fetch(frameUrl(assetPath('clips/nope.mp4'), 1));
      expect(missing.status).toBe(404);
      expect(await missing.text()).toBe(`No file at ${assetPath('clips/nope.mp4')}`);
      const outside = await fetch(frameUrl(assetPath('clips/link.txt'), 1));
      expect(outside.status).toBe(404);
    });

    it('decodes no file by a path that parsing would fold', async () => {
      decoded.length = 0;
      for (const src of [
        `${ASSETS_SEGMENT}/media/../../assets/entry.js`,
        `${ASSETS_SEGMENT}/media/%2e%2e/%2e%2e/assets/entry.js`,
        `${ASSETS_SEGMENT}/media/.\t./.\t./assets/entry.js`,
        `${ASSETS_SEGMENT}/media\\..\\..\\assets/entry.js`,
        `${ASSETS_SEGMENT}/media/.env`,
        `${ASSETS_SEGMENT}/media/up/secret.txt`,
        '.env',
      ]) {
        const response = await fetch(frameUrl(src, 1));
        expect(response.status, src).toBe(404);
      }
      expect(decoded).toEqual([]);
    });

    it('passes the decoder error on', async () => {
      const response = await fetch(frameUrl(assetPath('clips/клип 1.cube'), 11));
      expect(response.status).toBe(500);
      expect(await response.text()).toBe('Past the end of the test');
    });

    it('is not there without a decoder', async () => {
      const plain = await startServer({ siteDir: path.join(dir, 'site') });
      try {
        const response = await fetch(`${plain.url}${VIDEO_SEGMENT}?src=x&before=1`);
        expect(response.status).toBe(404);
        const sound = await fetch(`${plain.url}${SOUND_SEGMENT}?src=x`);
        expect(sound.status).toBe(404);
      } finally {
        await plain.close();
      }
    });
  });

  describe('sound tracks', () => {
    const trackUrl = (src: string) =>
      `${server.url}${SOUND_SEGMENT}?src=${encodeURIComponent(src)}`;

    it('sends the track of a served source, in byte ranges too', async () => {
      const whole = await fetch(trackUrl(assetPath('clips/клип 1.cube')));
      expect(whole.status).toBe(200);
      expect(await whole.text()).toBe(body);
      const part = await fetch(trackUrl(assetPath('clips/клип 1.cube')), {
        headers: { Range: 'bytes=0-2' },
      });
      expect(part.status).toBe(206);
      expect(await part.text()).toBe('abc');
    });

    it('refuses foreign sources and says when a source has no sound', async () => {
      const foreign = await fetch(trackUrl('file:///etc/hosts'));
      expect(foreign.status).toBe(400);
      const silent = await fetch(trackUrl('assets/entry.js'));
      expect(silent.status).toBe(404);
      expect(await silent.text()).toBe('assets/entry.js has no sound');
      const hidden = await fetch(trackUrl(`${ASSETS_SEGMENT}/media/.env`));
      expect(hidden.status).toBe(404);
    });
  });
});
