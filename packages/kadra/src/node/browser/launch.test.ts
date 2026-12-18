import { readdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { describe, expect, it } from 'vitest';
import { chromeArgs, launchChrome, pageProxy } from './launch.ts';

describe('chromeArgs', () => {
  it('talks over the pipe with its own profile and a sandbox', () => {
    const args = chromeArgs('/tmp/profile');
    expect(args).toContain('--remote-debugging-pipe');
    expect(args).toContain('--user-data-dir=/tmp/profile');
    expect(args).toContain('--force-color-profile=srgb');
    expect(args).not.toContain('--no-sandbox');
    expect(args.some((arg) => arg.startsWith('--remote-debugging-port'))).toBe(false);
  });

  it('turns the sandbox off on request and adds extra flags last', () => {
    const args = chromeArgs('/tmp/profile', { sandbox: false, args: ['--lang=de'] });
    expect(args.slice(-2)).toEqual(['--no-sandbox', '--lang=de']);
  });

  it('keeps shared memory out of a small /dev/shm, as in Docker', () => {
    const MB = 1024 * 1024;
    const flag = (sharedMemoryBytes: number | null | undefined) =>
      chromeArgs('/tmp/profile', { sharedMemoryBytes }).includes('--disable-dev-shm-usage');
    expect(flag(64 * MB)).toBe(true);
    expect(flag(null)).toBe(true);
    expect(flag(4096 * MB)).toBe(false);
    expect(flag(undefined)).toBe(false);
  });

  it('sends every connection to the blocking proxy under network: local', () => {
    expect(chromeArgs('/tmp/profile').some((arg) => arg.startsWith('--proxy-server'))).toBe(false);
    const args = chromeArgs('/tmp/profile', { blockingProxyPort: 4321 });
    expect(args).toContain('--proxy-server=http://127.0.0.1:4321');
    expect(args).toContain('--proxy-bypass-list=<-loopback>');
    expect(args).toContain('--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1');
  });
});

describe('pageProxy', () => {
  it('lets one port of 127.0.0.1 past the blocking proxy', () => {
    expect(pageProxy(4321, 'http://127.0.0.1:5000/token/index.html')).toEqual({
      server: 'http://127.0.0.1:4321',
      bypassList: '<-loopback>;127.0.0.1:5000',
    });
  });

  it('refuses any other origin', () => {
    for (const origin of ['http://localhost:5000', 'https://127.0.0.1:5000', 'http://127.0.0.1']) {
      expect(() => pageProxy(4321, origin)).toThrow(
        `With network: 'local', a page may load only from http://127.0.0.1:<port>, got ${origin}`,
      );
    }
  });
});

describe('launchChrome', () => {
  it('fails with the program output when Chrome exits while starting', async () => {
    const profilesBefore = await kadraProfiles();
    // Node rejects Chrome's flags and exits, as a broken Chrome install would.
    const error = await launchChrome({ executablePath: process.execPath }).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(Error);
    expect((error as Error).message).toMatch(
      /^Chrome exited while starting \(exit code 9\):\n.*--remote-debugging-pipe/s,
    );
    expect(await kadraProfiles()).toEqual(profilesBefore);
  });

  it('refuses an unknown network setting before starting anything', async () => {
    const profilesBefore = await kadraProfiles();
    // @ts-expect-error: JavaScript callers can pass anything.
    const launching = launchChrome({ executablePath: process.execPath, network: 'none' });
    await expect(launching).rejects.toThrow(`network must be 'all' or 'local', got "none"`);
    expect(await kadraProfiles()).toEqual(profilesBefore);
  });
});

async function kadraProfiles(): Promise<string[]> {
  return (await readdir(tmpdir())).filter((name) => name.startsWith('kadra-chrome-')).sort();
}
