// Must match ASSETS_SEGMENT in node/server.ts, which serves these URLs.
const ASSETS_SEGMENT = '@assets';
const ROOT_NAME = /^[A-Za-z0-9_-]+$/;

/**
 * The URL of a file in one of the asset roots given to bundle(), e.g.
 * `assetUrl('footage', 'day 1/clip.mp4')`. Relative to the render page, so it works in
 * `src`, `fetch` and CSS alike.
 */
export function assetUrl(root: string, path: string): string {
  if (!ROOT_NAME.test(root)) {
    throw new RangeError(`assetUrl: root "${root}" may only use letters, digits, "-" and "_"`);
  }
  const segments = path.split('/');
  if (segments.some((segment) => segment === '' || segment === '.' || segment === '..')) {
    throw new RangeError(
      `assetUrl: path "${path}" must be relative, without empty, "." or ".." parts`,
    );
  }
  return `./${ASSETS_SEGMENT}/${root}/${segments.map(encodeURIComponent).join('/')}`;
}
