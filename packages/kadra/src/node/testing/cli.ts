import { spawn, type ChildProcess } from 'node:child_process';
import path from 'node:path';

/** The built command, as npm links it; `pnpm test:browser` builds the package first. */
export const KADRA_BIN = path.resolve(import.meta.dirname, '../../../dist/node/cli/bin.js');

export interface KadraRun {
  child: ChildProcess;
  /** Resolves when the command has exited. */
  done: Promise<{ code: number | null; stdout: string; stderr: string }>;
  /** Resolves once stderr contains `text`. */
  waitForStderr(text: string): Promise<void>;
}

/** Runs the kadra command in `cwd` with node, as `npx kadra` would. */
export function startKadra(args: readonly string[], cwd: string): KadraRun {
  const child = spawn(process.execPath, [KADRA_BIN, ...args], {
    cwd,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let stdout = '';
  let stderr = '';
  const watchers: { text: string; resolve: () => void }[] = [];
  child.stdout.on('data', (chunk: Buffer) => {
    stdout += chunk.toString('utf8');
  });
  child.stderr.on('data', (chunk: Buffer) => {
    stderr += chunk.toString('utf8');
    for (const watcher of [...watchers]) {
      if (stderr.includes(watcher.text)) {
        watchers.splice(watchers.indexOf(watcher), 1);
        watcher.resolve();
      }
    }
  });
  const done = new Promise<{ code: number | null; stdout: string; stderr: string }>(
    (resolve, reject) => {
      child.once('error', reject);
      child.once('close', (code) => {
        resolve({ code, stdout, stderr });
      });
    },
  );
  return {
    child,
    done,
    waitForStderr: (text) =>
      stderr.includes(text)
        ? Promise.resolve()
        : new Promise((resolve) => {
            watchers.push({ text, resolve });
          }),
  };
}

export function runKadra(args: readonly string[], cwd: string) {
  return startKadra(args, cwd).done;
}

/** Process ids of running Chrome Headless Shell and ffmpeg programs. */
export async function renderProcesses(): Promise<number[]> {
  const child = spawn('ps', ['-A', '-o', 'pid=,comm='], { stdio: ['ignore', 'pipe', 'ignore'] });
  let text = '';
  child.stdout.on('data', (chunk: Buffer) => {
    text += chunk.toString('utf8');
  });
  await new Promise((resolve) => child.once('close', resolve));
  return text
    .split('\n')
    .filter((line) => /chrome-headless-shell|ffmpeg/.test(line))
    .map((line) => Number.parseInt(line.trim(), 10));
}
