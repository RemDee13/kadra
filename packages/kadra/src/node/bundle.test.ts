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

  it('leaves no environment variable that Vite set behind', async () => {
    const keys = ['NODE_ENV', 'VITE_USER_NODE_ENV', 'BROWSER'];
    const saved = keys.map((key) => [key, process.env[key]] as const);
    const dir = await mkdtemp(path.join(tmpdir(), 'kadra-env-entry-'));
    const entry = path.join(dir, 'index.tsx');
    await writeFile(entry, "import './missing.ts';\nexport default [];\n");
    await writeFile(path.join(dir, '.env'), 'NODE_ENV=development\nBROWSER=none\n');
    for (const key of keys) Reflect.deleteProperty(process.env, key);
    try {
      // A failed build has already resolved Vite's config, which is where it sets them.
      await expect(bundle({ entry })).rejects.toThrow(`Could not bundle ${entry}:`);
      for (const key of keys) expect(process.env[key], key).toBeUndefined();
    } finally {
      for (const [key, value] of saved) {
        if (value === undefined) Reflect.deleteProperty(process.env, key);
        else process.env[key] = value;
      }
      await rm(dir, { recursive: true, force: true });
    }
  });
});
