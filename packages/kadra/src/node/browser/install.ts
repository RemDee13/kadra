import {
  Browser as BrowserName,
  computeExecutablePath,
  detectBrowserPlatform,
  install,
  type BrowserPlatform,
} from '@puppeteer/browsers';
import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';

/**
 * The Chrome Headless Shell build kadra renders with. Pinned, so that a frame looks the same
 * on every machine until the version is raised on purpose.
 */
export const CHROME_VERSION = '159.0.8154.107';

/** `machine`: one copy for all projects of the user; `project`: inside the project. */
export type BrowserLocation = 'machine' | 'project';

export interface BrowserCacheOptions {
  /** Default: `machine`. Ignored when `cacheDir` or `KADRA_CACHE_DIR` is set. */
  location?: BrowserLocation | undefined;
  /** The project folder for `location: 'project'`. Default: the current directory. */
  projectDir?: string | undefined;
  /** Exact folder for the browser cache. */
  cacheDir?: string | undefined;
}

export interface InstallBrowserOptions extends BrowserCacheOptions {
  onProgress?: ((downloadedBytes: number, totalBytes: number) => void) | undefined;
}

export interface ResolveBrowserOptions {
  /** A Chrome Headless Shell installed some other way, e.g. in a Docker image. */
  executablePath?: string | undefined;
  /** Search only this cache instead of the project, then the machine cache. */
  cacheDir?: string | undefined;
  projectDir?: string | undefined;
}

export interface CacheEnvironment {
  platform: NodeJS.Platform;
  env: NodeJS.ProcessEnv;
  homeDir: string;
  cwd: string;
}

const currentEnvironment = (): CacheEnvironment => ({
  platform: process.platform,
  env: process.env,
  homeDir: homedir(),
  cwd: process.cwd(),
});

/** Where the browser cache is for these options, following each platform's conventions. */
export function browserCacheDir(
  options: BrowserCacheOptions = {},
  system: CacheEnvironment = currentEnvironment(),
): string {
  if (options.cacheDir !== undefined) return path.resolve(system.cwd, options.cacheDir);
  const fromEnv = system.env.KADRA_CACHE_DIR;
  if (fromEnv) return path.resolve(system.cwd, fromEnv);
  if (options.location === 'project') {
    return path.resolve(system.cwd, options.projectDir ?? '.', 'node_modules', '.cache', 'kadra');
  }
  const p = system.platform === 'win32' ? path.win32 : path.posix;
  switch (system.platform) {
    case 'darwin':
      return p.join(system.homeDir, 'Library', 'Caches', 'kadra');
    case 'win32':
      return p.join(
        system.env.LOCALAPPDATA ?? p.join(system.homeDir, 'AppData', 'Local'),
        'kadra',
        'Cache',
      );
    default:
      return p.join(system.env.XDG_CACHE_HOME ?? p.join(system.homeDir, '.cache'), 'kadra');
  }
}

/**
 * Downloads Chrome Headless Shell {@link CHROME_VERSION} unless it is already in the cache,
 * and returns the path of its executable.
 */
export async function installBrowser(options: InstallBrowserOptions = {}): Promise<string> {
  const cacheDir = browserCacheDir(options);
  const installed = await install({
    browser: BrowserName.CHROMEHEADLESSSHELL,
    buildId: CHROME_VERSION,
    platform: currentPlatform(),
    cacheDir,
    retry: 3,
    ...(options.onProgress ? { downloadProgressCallback: options.onProgress } : {}),
  });
  return installed.executablePath;
}

/** The Chrome executable to launch, or an error that says how to install it. */
export function resolveBrowser(options: ResolveBrowserOptions = {}): string {
  if (options.executablePath !== undefined) {
    if (!existsSync(options.executablePath)) {
      throw new Error(`Chrome not found at ${options.executablePath}`);
    }
    return options.executablePath;
  }
  const candidates =
    options.cacheDir !== undefined
      ? [browserCacheDir({ cacheDir: options.cacheDir })]
      : [
          browserCacheDir({ location: 'project', projectDir: options.projectDir }),
          browserCacheDir({ location: 'machine' }),
        ];
  const platform = currentPlatform();
  for (const cacheDir of new Set(candidates)) {
    const executablePath = computeExecutablePath({
      browser: BrowserName.CHROMEHEADLESSSHELL,
      buildId: CHROME_VERSION,
      platform,
      cacheDir,
    });
    if (existsSync(executablePath)) return executablePath;
  }
  throw new Error(
    `Chrome Headless Shell ${CHROME_VERSION} is not installed (looked in ${[...new Set(candidates)].join(', ')}). ` +
      'Install it with `npx kadra browser install`, or installBrowser() from kadra-video/node.',
  );
}

function currentPlatform(): BrowserPlatform {
  const platform = detectBrowserPlatform();
  if (!platform) {
    throw new Error(
      `Chrome Headless Shell is not available for ${process.platform} ${process.arch}`,
    );
  }
  return platform;
}
