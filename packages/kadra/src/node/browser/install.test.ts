import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { BrowserPlatform } from '@puppeteer/browsers';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  browserCacheDir,
  CHROME_ARCHIVE_SHA256,
  CHROME_VERSION,
  resolveBrowser,
  type CacheEnvironment,
} from './install.ts';

const posix = (overrides: Partial<CacheEnvironment> = {}): CacheEnvironment => ({
  platform: 'linux',
  env: {},
  homeDir: '/home/ann',
  cwd: '/work/film',
  ...overrides,
});

describe('browserCacheDir', () => {
  it.runIf(path.sep === '/')('follows each platform for the machine cache', () => {
    expect(browserCacheDir({}, posix())).toBe('/home/ann/.cache/kadra');
    expect(browserCacheDir({}, posix({ env: { XDG_CACHE_HOME: '/var/cache/ann' } }))).toBe(
      '/var/cache/ann/kadra',
    );
    expect(browserCacheDir({}, posix({ platform: 'darwin', homeDir: '/Users/ann' }))).toBe(
      '/Users/ann/Library/Caches/kadra',
    );
    expect(
      browserCacheDir(
        {},
        posix({ platform: 'win32', homeDir: 'C:\\Users\\ann', env: { LOCALAPPDATA: 'D:\\Local' } }),
      ),
    ).toBe('D:\\Local\\kadra\\Cache');
    expect(browserCacheDir({}, posix({ platform: 'win32', homeDir: 'C:\\Users\\ann' }))).toBe(
      'C:\\Users\\ann\\AppData\\Local\\kadra\\Cache',
    );
  });

  it.runIf(path.sep === '/')('puts the project cache under node_modules', () => {
    expect(browserCacheDir({ location: 'project' }, posix())).toBe(
      '/work/film/node_modules/.cache/kadra',
    );
    expect(browserCacheDir({ location: 'project', projectDir: 'site' }, posix())).toBe(
      '/work/film/site/node_modules/.cache/kadra',
    );
  });

  it.runIf(path.sep === '/')('prefers an explicit folder, then KADRA_CACHE_DIR', () => {
    const withEnv = posix({ env: { KADRA_CACHE_DIR: 'cache' } });
    expect(browserCacheDir({ location: 'project' }, withEnv)).toBe('/work/film/cache');
    expect(browserCacheDir({ cacheDir: '/opt/kadra', location: 'project' }, withEnv)).toBe(
      '/opt/kadra',
    );
  });
});

describe('resolveBrowser', () => {
  let emptyCache: string;

  beforeAll(async () => {
    emptyCache = await mkdtemp(path.join(tmpdir(), 'kadra-cache-'));
  });

  afterAll(async () => {
    await rm(emptyCache, { recursive: true, force: true });
  });

  it('says where it looked and how to install Chrome', () => {
    expect(() => resolveBrowser({ cacheDir: emptyCache })).toThrow(
      `Chrome Headless Shell ${CHROME_VERSION} is not installed (looked in ${emptyCache}). ` +
        'Install it with `npx kadra browser install`, or installBrowser() from kadra-video/node.',
    );
  });

  it('takes an executable path as it is, if the file exists', () => {
    expect(resolveBrowser({ executablePath: process.execPath })).toBe(process.execPath);
    expect(() => resolveBrowser({ executablePath: path.join(emptyCache, 'chrome') })).toThrow(
      `Chrome not found at ${path.join(emptyCache, 'chrome')}`,
    );
  });
});

describe('CHROME_ARCHIVE_SHA256', () => {
  it('pins a SHA-256 for every platform Chrome is downloaded for', () => {
    for (const platform of Object.values(BrowserPlatform)) {
      expect(CHROME_ARCHIVE_SHA256[platform], platform).toMatch(/^[0-9a-f]{64}$/);
    }
  });
});
