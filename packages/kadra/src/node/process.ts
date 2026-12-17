import { spawn, type ChildProcess, type StdioOptions } from 'node:child_process';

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
  const exited = new Promise<ExitStatus>((resolve) => {
    child.once('exit', (code, signal) => {
      hasExited = true;
      running.delete(child);
      resolve({ code, signal });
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
      child.kill('SIGTERM');
      const timer = setTimeout(() => child.kill('SIGKILL'), graceMs);
      try {
        return await exited;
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
    for (const child of running) child.kill('SIGKILL');
  });
}
