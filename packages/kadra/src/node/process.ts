import { spawn, spawnSync, type ChildProcess, type StdioOptions } from 'node:child_process';
import { finished } from 'node:stream/promises';

export interface ExitStatus {
  readonly code: number | null;
  readonly signal: NodeJS.Signals | null;
}

export interface StartProcessOptions {
  stdio: StdioOptions;
  env?: NodeJS.ProcessEnv | undefined;
}

/** An external program started by kadra, stopped with it at the latest. */
export interface RunningProcess {
  readonly command: string;
  readonly pid: number;
  /** Streams in the order of `stdio`; `null` where nothing was piped. */
  readonly stdio: ChildProcess['stdio'];
  /** Resolves when the program has exited, however that happened. */
  readonly exited: Promise<ExitStatus>;
  readonly hasExited: boolean;
  /** Asks the program to exit, and kills it if it is still running after `graceMs`. */
  stop(graceMs?: number): Promise<ExitStatus>;
}

const running = new Set<ChildProcess>();
let exitHookInstalled = false;

/**
 * Starts `command` with `args`. Resolves once the program is running, and rejects with the
 * command in the message when it cannot start, e.g. when the file does not exist.
 */
export async function startProcess(
  command: string,
  args: readonly string[],
  options: StartProcessOptions,
): Promise<RunningProcess> {
  installExitHook();
  const child = spawn(command, args, {
    stdio: options.stdio,
    env: options.env ?? process.env,
    windowsHide: true,
  });
  await new Promise<void>((resolve, reject) => {
    child.once('spawn', resolve);
    child.once('error', (error) => {
      reject(new Error(`Could not start ${command}: ${error.message}`, { cause: error }));
    });
  });
  const pid = child.pid;
  if (pid === undefined) throw new Error(`Could not start ${command}: no process id`);

  running.add(child);
  let hasExited = false;
  let stopping = false;
  const exited = new Promise<ExitStatus>((resolve) => {
    child.once('exit', (code, signal) => {
      hasExited = true;
      running.delete(child);
      // taskkill ends a program with exit code 1; report it as stopped, as kill() would.
      const ended = stopping && process.platform === 'win32' && code !== 0;
      resolve(ended ? { code: null, signal: 'SIGTERM' } : { code, signal });
    });
  });

  return {
    command,
    pid,
    stdio: child.stdio,
    exited,
    get hasExited() {
      return hasExited;
    },
    async stop(graceMs = 5_000) {
      if (hasExited) return exited;
      stopping = true;
      const ended = endProcess(child, pid);
      const timer = setTimeout(() => child.kill('SIGKILL'), graceMs);
      try {
        const [status] = await Promise.all([exited, ended]);
        return status;
      } finally {
        clearTimeout(timer);
      }
    },
  };
}

// Node runs no async work on exit, so this is the last chance to stop programs that the
// caller forgot to close; it does not cover a crash or a kill of Node itself.
function installExitHook(): void {
  if (exitHookInstalled) return;
  exitHookInstalled = true;
  process.once('exit', () => {
    for (const child of running) {
      if (process.platform === 'win32' && child.pid !== undefined) {
        spawnSync('taskkill', taskkillArgs(child.pid), { stdio: 'ignore', windowsHide: true });
      } else {
        child.kill('SIGKILL');
      }
    }
  });
}

/**
 * Asks `child` to exit. Windows has no SIGTERM, and stopping a launcher there, such as the
 * shim that Chocolatey or Scoop puts on the PATH for ffmpeg, would leave the program it
 * started running and holding its files; so on Windows the whole tree ends at once.
 */
async function endProcess(child: ChildProcess, pid: number): Promise<void> {
  if (process.platform !== 'win32') {
    child.kill('SIGTERM');
    return;
  }
  await new Promise<void>((resolve) => {
    const killer = spawn('taskkill', taskkillArgs(pid), { stdio: 'ignore', windowsHide: true });
    killer.once('error', () => {
      child.kill();
      resolve();
    });
    killer.once('exit', () => {
      resolve();
    });
  });
}

const taskkillArgs = (pid: number): string[] => ['/pid', String(pid), '/t', '/f'];

export interface Finished extends ExitStatus {
  readonly stdout: Buffer;
  readonly stderr: string;
}

/**
 * Runs `command` to the end and collects its output. `fd`, if given, is open in the
 * program as descriptor 3.
 */
export async function runProcess(
  command: string,
  args: readonly string[],
  fd?: number,
): Promise<Finished> {
  const stdio: StdioOptions = ['ignore', 'pipe', 'pipe', ...(fd === undefined ? [] : [fd])];
  const child = await startProcess(command, args, { stdio });
  const [stdout, stderr] = child.stdio.slice(1, 3);
  if (!stdout || !stderr) throw new Error(`${command}: no output streams`);
  const out: Buffer[] = [];
  const err: Buffer[] = [];
  stdout.on('data', (chunk: Buffer) => out.push(chunk));
  stderr.on('data', (chunk: Buffer) => err.push(chunk));
  const [status] = await Promise.all([
    child.exited,
    finished(stdout).catch(() => undefined),
    finished(stderr).catch(() => undefined),
  ]);
  return { ...status, stdout: Buffer.concat(out), stderr: Buffer.concat(err).toString('utf8') };
}
