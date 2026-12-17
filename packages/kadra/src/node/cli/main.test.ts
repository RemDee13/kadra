import { describe, expect, it } from 'vitest';
import { EXIT_USAGE, runCli } from './main.ts';

async function cli(...argv: string[]) {
  let stdout = '';
  let stderr = '';
  const code = await runCli(argv, {
    stdout: { write: (text: string) => (stdout += text) },
    stderr: { write: (text: string) => (stderr += text) },
    cwd: import.meta.dirname,
    signal: new AbortController().signal,
  });
  return { code, stdout, stderr };
}

describe('runCli', () => {
  it('prints help and the version', async () => {
    const help = await cli();
    expect(help.code).toBe(0);
    expect(help.stdout).toContain('kadra render <entry> <composition> <output>');
    expect((await cli('render', '--help')).stdout).toContain('--concurrency <n>');
    expect((await cli('--version')).stdout).toMatch(/^\d+\.\d+\.\d+/);
  });

  it('explains a wrong call and points to the help', async () => {
    const { code, stderr } = await cli('render', 'a.tsx');
    expect(code).toBe(EXIT_USAGE);
    expect(stderr).toBe(
      'kadra: kadra render takes <entry> <composition> <output>, got 1 argument\n' +
        'Run "kadra render --help" for the options.\n',
    );
  });

  it('checks the props before building anything', async () => {
    const bad = await cli('still', 'a.tsx', 'c', 'f.png', '--props', '{title}');
    expect(bad.code).toBe(EXIT_USAGE);
    expect(bad.stderr).toMatch(/^kadra: --props is not JSON: /);
    const list = await cli('still', 'a.tsx', 'c', 'f.png', '--props', '[1]');
    expect(list.stderr).toContain('kadra: --props must be a JSON object, like {"title":"Hello"}');
    const missing = await cli('render', 'a.tsx', 'c', 'o.mp4', '--props', '@nope.json');
    expect(missing.code).toBe(1);
    expect(missing.stderr).toMatch(/^kadra: Could not read the props file nope.json: /);
  });
});
