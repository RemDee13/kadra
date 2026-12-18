import { execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, realpath, rename, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { isServedName, resolveFileInRoot, type ServedFile } from './files.ts';

let dir: string;
let root: string;

beforeAll(async () => {
  dir = await realpath(await mkdtemp(path.join(tmpdir(), 'kadra-files-')));
  root = path.join(dir, 'root');
  const outside = path.join(dir, 'outside');
  await mkdir(path.join(root, 'sub'), { recursive: true });
  await mkdir(path.join(root, '.git'));
  await mkdir(outside);
  await writeFile(path.join(root, 'ok.txt'), 'inside');
  await writeFile(path.join(root, 'sub', 'deep.txt'), 'deep');
  await writeFile(path.join(root, 'sub', '.hidden.txt'), 'hidden');
  await writeFile(path.join(root, '.env'), 'hidden');
  await writeFile(path.join(root, '.git', 'config'), 'hidden');
  await writeFile(path.join(outside, 'secret.txt'), 'outside');
  await writeFile(path.join(outside, 'deep.txt'), 'outside');
  await symlink(path.join(outside, 'secret.txt'), path.join(root, 'link-out.txt'));
  await symlink(outside, path.join(root, 'dir-out'));
  await symlink(path.join(root, 'ok.txt'), path.join(root, 'link-in.txt'));
  await symlink(path.join(root, 'sub'), path.join(root, 'dir-in'));
  await symlink(path.join(root, '.env'), path.join(root, 'link-hidden.txt'));
});

afterAll(async () => {
  await rm(dir, { recursive: true, force: true });
});

async function read(file: ServedFile | undefined): Promise<string | undefined> {
  const opened = await file?.open();
  if (!opened) return undefined;
  try {
    return await opened.handle.readFile('utf8');
  } finally {
    await opened.handle.close();
  }
}

describe('isServedName', () => {
  it('refuses hidden names, dot segments and separators', () => {
    for (const name of ['', '.', '..', '.env', '..foo', 'a/b', 'a\\b', 'a\0b']) {
      expect(isServedName(name), JSON.stringify(name)).toBe(false);
    }
    for (const name of ['ok.txt', 'клип 1.cube', 'a..b', '%2e%2e']) {
      expect(isServedName(name), name).toBe(true);
    }
  });
});

describe('resolveFileInRoot', () => {
  it('opens files inside the root, also through links that stay inside', async () => {
    const file = await resolveFileInRoot(root, ['ok.txt']);
    expect(file?.path).toBe(path.join(root, 'ok.txt'));
    expect(await read(file)).toBe('inside');
    expect(await read(await resolveFileInRoot(root, ['sub', 'deep.txt']))).toBe('deep');
    const linked = await resolveFileInRoot(root, ['link-in.txt']);
    expect(linked?.path).toBe(path.join(root, 'ok.txt'));
    expect(await read(linked)).toBe('inside');
    expect(await read(await resolveFileInRoot(root, ['dir-in', 'deep.txt']))).toBe('deep');
  });

  it('gives the size of the file it opened', async () => {
    const opened = await (await resolveFileInRoot(root, ['ok.txt']))?.open();
    expect(opened?.size).toBe('inside'.length);
    await opened?.handle.close();
  });

  it('refuses dot segments, separators and hidden files', async () => {
    for (const segments of [
      [],
      [''],
      ['.'],
      ['..', 'outside', 'secret.txt'],
      ['sub', '..', '..', 'outside', 'secret.txt'],
      ['sub/deep.txt'],
      ['sub\\deep.txt'],
      ['ok.txt\0'],
      ['%2e%2e', 'outside', 'secret.txt'],
      ['.env'],
      ['.git', 'config'],
      ['sub', '.hidden.txt'],
    ]) {
      expect(await resolveFileInRoot(root, segments), JSON.stringify(segments)).toBeUndefined();
    }
  });

  it('refuses links out of the root and links to hidden files', async () => {
    for (const segments of [['link-out.txt'], ['dir-out', 'secret.txt'], ['link-hidden.txt']]) {
      expect(await resolveFileInRoot(root, segments), segments.join('/')).toBeUndefined();
    }
  });

  it('refuses folders and other things that are not files', async () => {
    expect(await resolveFileInRoot(root, ['sub'])).toBeUndefined();
    if (process.platform !== 'win32') {
      execFileSync('mkfifo', [path.join(root, 'fifo')]);
      expect(await resolveFileInRoot(root, ['fifo'])).toBeUndefined();
    }
  });

  it('does not open a file that a folder swapped for a link leads to', async () => {
    const file = await resolveFileInRoot(root, ['sub', 'deep.txt']);
    expect(file).toBeDefined();
    await rename(path.join(root, 'sub'), path.join(root, 'sub-moved'));
    await symlink(path.join(dir, 'outside'), path.join(root, 'sub'));
    try {
      expect(await file?.open()).toBeUndefined();
    } finally {
      await rm(path.join(root, 'sub'));
      await rename(path.join(root, 'sub-moved'), path.join(root, 'sub'));
    }
    expect(await read(file)).toBe('deep');
  });

  it('does not open a file that is gone', async () => {
    await writeFile(path.join(root, 'gone.txt'), 'soon gone');
    const file = await resolveFileInRoot(root, ['gone.txt']);
    await rm(path.join(root, 'gone.txt'));
    expect(await file?.open()).toBeUndefined();
  });
});
