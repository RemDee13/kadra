import { mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { bundle } from './bundle.ts';

const leftovers = async () =>
  (await readdir(tmpdir())).filter((name) => name.startsWith('kadra-site-'));

describe('bundle', () => {
  it('says when the entry file is missing', async () => {
    const entry = path.join(tmpdir(), 'kadra-missing-entry', 'index.tsx');
    await expect(bundle({ entry })).rejects.toThrow(`No project entry file at ${entry}`);
  });

  it('names the entry it could not build and leaves no folder behind', async () => {
    const before = await leftovers();
    const dir = await mkdtemp(path.join(tmpdir(), 'kadra-broken-entry-'));
    const entry = path.join(dir, 'index.tsx');
    await writeFile(entry, "import './missing.ts';\nexport default [];\n");
    try {
      await expect(bundle({ entry })).rejects.toThrow(`Could not bundle ${entry}:`);
      expect(await leftovers()).toEqual(before);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});
