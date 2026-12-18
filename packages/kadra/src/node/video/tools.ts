import type { ServedFile } from '../files.ts';
import {
  runProcess,
  startProcess,
  type Finished,
  type RunningProcess,
  type StartProcessOptions,
} from '../process.ts';

/** A file for ffmpeg or ffprobe: a path kadra chose itself, or a file its server serves. */
export type MediaInput = string | ServedFile;

export function inputPath(input: MediaInput): string {
  return typeof input === 'string' ? input : input.path;
}

// The demuxers of the formats kadra reads. None of them opens another file or a URL: the
// AVI demuxer opens only subtitles held in the file itself, and only as SRT or ASS, which
// the list then refuses. Others, an HLS playlist or a concat list above all, can lead
// ffmpeg on to other files or the network, so they are not opened.
const INPUT_FORMATS = [
  'mov',
  'matroska',
  'mp3',
  'aac',
  'wav',
  'flac',
  'ogg',
  'avi',
  'mpegts',
  'mpeg',
  'mxf',
  'asf',
  'flv',
  'dv',
  'gif',
].join(',');

/**
 * Input options that keep ffmpeg and ffprobe to {@link INPUT_FORMATS}, read from local
 * files only.
 */
export const INPUT_FORMAT_ARGS: readonly string[] = [
  '-format_whitelist',
  INPUT_FORMATS,
  '-protocol_whitelist',
  'file',
];

/** Whether ffmpeg's error says the input is in a format kadra does not read. */
export function isRefusedFormat(stderr: string): boolean {
  return stderr.includes('not on whitelist');
}

export const READ_FORMATS =
  'MP4, M4V, MOV, M4A, WebM, MKV, AVI, MPEG-TS (.ts, .mts, .m2ts), MPEG-PS (.mpg, .vob), MXF, ' +
  'WMV, FLV, DV, GIF, MP3, AAC, WAV, FLAC, Ogg or Opus';

// ffmpeg reads a served file through this descriptor, which kadra opened and checked: by
// its path, ffmpeg could open another file if a folder on the way became a link.
const INPUT_FD = 3;

/**
 * Calls `run` with the name that ffmpeg should read `input` by, and the descriptor to
 * hand over as fd 3 if there is one; closes the descriptor once `run` is done.
 */
export async function withInput<T>(
  input: MediaInput,
  run: (name: string, fd?: number) => Promise<T>,
): Promise<T> {
  if (typeof input === 'string') return run(input);
  const opened = await input.open();
  if (!opened) throw new Error(`${input.path} is no longer a file kadra serves`);
  if (process.platform === 'win32') {
    // Windows has no /dev/fd: ffmpeg opens the path, just after the check.
    await opened.handle.close();
    return run(input.path);
  }
  try {
    return await run(`/dev/fd/${String(INPUT_FD)}`, opened.handle.fd);
  } finally {
    await opened.handle.close();
  }
}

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

/** Runs ffmpeg or ffprobe to the end; `fd`, if given, is its descriptor 3. */
export async function runTool(
  command: string,
  name: string,
  option: string,
  args: readonly string[],
  fd?: number,
): Promise<Finished> {
  try {
    return await runProcess(command, args, fd);
  } catch (error) {
    throw explain(error, command, name, option);
  }
}
