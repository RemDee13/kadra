import { constants } from 'node:fs';
import { open, readlink, realpath, stat, type FileHandle } from 'node:fs/promises';
import path from 'node:path';

// The one place that turns a URL path into a file on disk: a path never leaves its root,
// not even through a symlink, and never reaches a hidden file such as `.env` or `.git/`.

/** A file kadra serves, found by its real path. */
export interface ServedFile {
  /** The file's real path, as it was checked. */
  readonly path: string;
  /**
   * Opens the file, or gives `undefined` if what opens is not the file at `path`: a folder
   * on the way swapped for a link since the check must not lead the read elsewhere.
   */
  open(): Promise<OpenedFile | undefined>;
}

export interface OpenedFile {
  readonly handle: FileHandle;
  readonly size: number;
  /** When the file last changed, in milliseconds since 1970. */
  readonly modified: number;
}

// macOS fails the open if any part of the path is a link; Node has no name for the flag.
const O_NOFOLLOW_ANY = 0x20000000;
// Non-blocking, so a FIFO put in place of a file cannot hang the open.
const OPEN_FLAGS =
  process.platform === 'win32'
    ? constants.O_RDONLY
    : constants.O_RDONLY |
      constants.O_NONBLOCK |
      (process.platform === 'darwin' ? O_NOFOLLOW_ANY : 0);

/** Whether a path segment may name a served file or folder: not hidden, no separator. */
export function isServedName(segment: string): boolean {
  return segment !== '' && !segment.startsWith('.') && !/[\\/\0]/.test(segment);
}

/** Whether `file` is below `root`, both absolute paths. */
export function isInside(root: string, file: string): boolean {
  const rel = path.relative(root, file);
  return rel !== '' && !rel.startsWith('..') && !path.isAbsolute(rel);
}

/** The file at `segments` below `rootDir`, or `undefined` if there is none inside it. */
export async function resolveFileInRoot(
  rootDir: string,
  segments: readonly string[],
): Promise<ServedFile | undefined> {
  if (segments.length === 0 || !segments.every(isServedName)) return undefined;
  const root = await realpath(rootDir);
  const candidate = path.resolve(root, ...segments);
  if (!isInside(root, candidate)) return undefined;
  // Follow links, then check again: a link must not lead out of the root, nor to a
  // hidden file in it.
  const real = await realpath(candidate).catch(() => undefined);
  if (real === undefined || !isInside(root, real)) return undefined;
  if (!path.relative(root, real).split(path.sep).every(isServedName)) return undefined;
  return fileAt(real);
}

/** The regular file at `real`, a real path the caller has checked; otherwise `undefined`. */
export async function fileAt(real: string): Promise<ServedFile | undefined> {
  const info = await stat(real).catch(() => undefined);
  return info?.isFile() ? { path: real, open: () => openChecked(real) } : undefined;
}

async function openChecked(real: string): Promise<OpenedFile | undefined> {
  const handle = await open(real, OPEN_FLAGS).catch(() => undefined);
  if (handle === undefined) return undefined;
  let kept = false;
  try {
    const info = await handle.stat({ bigint: true });
    kept = info.isFile() && (await opensAt(handle, info.dev, info.ino, real));
    return kept ? { handle, size: Number(info.size), modified: Number(info.mtimeMs) } : undefined;
  } finally {
    if (!kept) await handle.close();
  }
}

/** Whether `handle` is the file at `real`, reached through no link. */
async function opensAt(handle: FileHandle, dev: bigint, ino: bigint, real: string) {
  // The open itself refused any link on the way.
  if (process.platform === 'darwin') return true;
  // Linux names the file behind a descriptor.
  const named = await readlink(`/proc/self/fd/${String(handle.fd)}`).catch(() => undefined);
  if (named !== undefined) return named === real;
  // Elsewhere, the path must still lead through no link to the file that opened.
  const now = await realpath(real).catch(() => undefined);
  const info = now === real ? await stat(real, { bigint: true }).catch(() => undefined) : undefined;
  return info?.dev === dev && info.ino === ino;
}
