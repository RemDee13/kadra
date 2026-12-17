export { CdpError } from './browser/cdp.ts';
export {
  browserCacheDir,
  CHROME_VERSION,
  installBrowser,
  resolveBrowser,
  type BrowserCacheOptions,
  type BrowserLocation,
  type InstallBrowserOptions,
  type ResolveBrowserOptions,
} from './browser/install.ts';
export { launchBrowser, type Browser, type LaunchBrowserOptions } from './browser/launch.ts';
export type { Page, PageSize, ScreenshotOptions } from './browser/page.ts';
