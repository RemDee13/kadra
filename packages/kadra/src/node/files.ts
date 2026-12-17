import { realpath, stat } from 'node:fs/promises';
import path from 'node:path';

// The one place that turns a URL path into a file on disk: a path never leaves its root,
// not even through a symlink.

export interface ServedFile {
  path: string;
  size: number;
}

function isInside(root: string, file: string): boolean {
  const rel = path.relative(root, file);
  return rel !== '' && !rel.startsWith('..') && !path.isAbsolute(rel);
}

/** The file at `segments` below `rootDir`, or `undefined` if there is none inside it. */
export async function resolveFileInRoot(
  rootDir: string,
  segments: readonly string[],
): Promise<ServedFile | undefined> {
  if (segments.length === 0) return undefined;
  if (segments.some((s) => s === '' || s === '.' || s === '..' || /[\\/\0]/.test(s))) {
    return undefined;
  }
  const root = await realpath(rootDir);
  const candidate = path.resolve(root, ...segments);
  if (!isInside(root, candidate)) return undefined;
  // Follow links, then check again: a link must not lead out of the root.
  const real = await realpath(candidate).catch(() => undefined);
  if (real === undefined || !isInside(root, real)) return undefined;
  const info = await stat(real);
  return info.isFile() ? { path: real, size: info.size } : undefined;
}
