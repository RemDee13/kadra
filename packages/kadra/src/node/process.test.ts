import { describe, expect, it } from 'vitest';
import { startProcess } from './process.ts';

const node = process.execPath;

describe('startProcess', () => {
  it('reports how the program exited', async () => {
    const child = await startProcess(node, ['-e', 'process.exit(3)'], { stdio: 'ignore' });
    expect(child.pid).toBeGreaterThan(0);
    await expect(child.exited).resolves.toEqual({ code: 3, signal: null });
    expect(child.hasExited).toBe(true);
  });

  it('names the command when it cannot start', async () => {
    await expect(startProcess('/no/such/kadra-program', [], { stdio: 'ignore' })).rejects.toThrow(
      /^Could not start \/no\/such\/kadra-program: .*ENOENT/,
    );
  });

  it('stops a running program', async () => {
    const child = await startProcess(node, ['-e', 'setInterval(() => {}, 1000)'], {
      stdio: 'ignore',
    });
    await expect(child.stop()).resolves.toEqual({ code: null, signal: 'SIGTERM' });
    await expect(child.stop()).resolves.toEqual({ code: null, signal: 'SIGTERM' });
  });

  it.skipIf(process.platform === 'win32')(
    'kills a program that ignores the request to exit',
    async () => {
      const child = await startProcess(
        node,
        [
          '-e',
          `process.on('SIGTERM', () => {}); console.log('ready'); setInterval(() => {}, 1000)`,
        ],
        { stdio: ['ignore', 'pipe', 'ignore'] },
      );
      // Only once the handler is installed does SIGTERM get ignored.
      await new Promise((resolve) => child.stdio[1]?.once('data', resolve));
      await expect(child.stop(100)).resolves.toEqual({ code: null, signal: 'SIGKILL' });
    },
  );
});
