// Shared by the preview page and the render page: the preview page loads its modules from
// this folder only.

/**
 * `url` as a path relative to the site whose page is at `pageUrl`, which is how the
 * server's `@video` and `@sound` routes take a file: the page cannot know the path the
 * site is served under. A URL outside the site stays absolute, and the server refuses it.
 */
export function sitePath(url: string, pageUrl: string): string {
  const root = new URL('./', pageUrl);
  const target = new URL(url, pageUrl);
  if (target.origin !== root.origin || !target.pathname.startsWith(root.pathname)) {
    return target.href;
  }
  return target.pathname.slice(root.pathname.length);
}
