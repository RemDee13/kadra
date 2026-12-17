import {
  runProcess,
  startProcess,
  type Finished,
  type RunningProcess,
  type StartProcessOptions,
} from '../process.ts';

function explain(error: unknown, command: string, name: string, option: string): unknown {
  const code = error instanceof Error && error.cause instanceof Error ? error.cause : undefined;
  if (code && 'code' in code && code.code === 'ENOENT') {
    return new Error(
      `${name} was not found at "${command}". Install ffmpeg (https://ffmpeg.org), ` +
        `put it on the PATH or pass ${option}`,
      { cause: error },
    );
  }
  return error;
}

/** Starts ffmpeg or ffprobe, by default with stdout and stderr piped. */
export async function startTool(
  command: string,
  name: string,
  option: string,
  args: readonly string[],
  stdio: StartProcessOptions['stdio'] = ['ignore', 'pipe', 'pipe'],
): Promise<RunningProcess> {
  try {
    return await startProcess(command, args, { stdio });
  } catch (error) {
    throw explain(error, command, name, option);
  }
}

/** Runs ffmpeg or ffprobe to the end. */
export async function runTool(
  command: string,
  name: string,
  option: string,
  args: readonly string[],
): Promise<Finished> {
  try {
    return await runProcess(command, args);
  } catch (error) {
    throw explain(error, command, name, option);
  }
}
