import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const root = path.resolve(import.meta.dirname, '..');

describe('the npm package', () => {
  // npm packs these only from the package's own folder, and follows no symbolic links.
  it.each(['LICENSE', 'NOTICE'])('carries the %s of the repository', async (name) => {
    const own = await readFile(path.join(root, 'packages', 'kadra', name), 'utf8');
    expect(own).toBe(await readFile(path.join(root, name), 'utf8'));
  });
});
