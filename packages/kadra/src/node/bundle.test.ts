import { readdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { bundle } from './bundle.ts';

const leftovers = async () =>
  (await readdir(tmpdir())).filter((name) => name.startsWith('kadra-site-'));

describe('bundle', () => {
  it('names the entry it could not build and leaves no folder behind', async () => {
    const before = await leftovers();
    const entry = path.join(tmpdir(), 'kadra-missing-entry', 'index.tsx');
    await expect(bundle({ entry })).rejects.toThrow(`Could not bundle ${entry}:`);
    expect(await leftovers()).toEqual(before);
  });
});
