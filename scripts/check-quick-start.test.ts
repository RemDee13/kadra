import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { codeBlocks, quickStart } from './check-quick-start.ts';

describe('quickStart', () => {
  it('finds the scenes file and the commands of the README', async () => {
    const readme = await readFile(path.join(import.meta.dirname, '..', 'README.md'), 'utf8');
    const { scenes, commands } = quickStart(readme);
    expect(scenes).toMatch(/^\/\/ scenes\.tsx\n/);
    expect(commands).toEqual([
      'npm install kadra-video react react-dom',
      'npx kadra browser install',
      `npx kadra render scenes.tsx intro out/intro.mp4 --props '{"title":"Episode 12"}'`,
    ]);
  });

  it('reads fenced blocks with their language', () => {
    expect(codeBlocks('text\n```bash\nls\n```\n\n```\nplain\n```\n')).toEqual([
      { lang: 'bash', code: 'ls\n' },
      { lang: '', code: 'plain\n' },
    ]);
  });
});
