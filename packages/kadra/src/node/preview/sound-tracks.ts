import type { ServerResponse, IncomingMessage } from 'node:http';
import { mkdtemp, realpath, rename, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { finished } from 'node:stream/promises';
import { fileAt, type ServedFile } from '../files.ts';
import type { RunningProcess } from '../process.ts';
import { CHANNELS, SAMPLE_RATE, sourceFilters } from '../render/mix.ts';
import { sendFile } from '../server.ts';
import type { MediaInfo } from '../video/probe.ts';
import { INPUT_FORMAT_ARGS, startTool, withInput } from '../video/tools.ts';

export interface SoundTracksOptions {
  /** Default: `ffmpeg` on the PATH. */
  ffmpegPath?: string | undefined;
  probe(file: ServedFile): Promise<MediaInfo>;
  /** ffmpeg processes making tracks at once. Default: 2. */
  maxRunning?: number | undefined;
}

/**
 * The ffmpeg arguments that write the sound of `input` as the WAV the preview plays: the
 * render's rate and channels, with a late start padded, as the render mixes it.
 */
export function trackArgs(input: string, output: string, channels: number | undefined): string[] {
  return [
    '-hide_banner',
    '-nostdin',
    '-nostats',
    '-loglevel',
    'error',
    ...INPUT_FORMAT_ARGS,
    '-i',
    input,
    '-map',
    '0:a:0',
    '-af',
    sourceFilters(channels).join(','),
    '-ac',
    String(CHANNELS),
    '-ar',
    String(SAMPLE_RATE),
    '-c:a',
    'pcm_s16le',
    '-f',
    'wav',
    '-y',
    output,
  ];
}

/**
 * The sound of the preview's sources as WAV files, which any browser plays and seeks in,
 * made once per version of a source and kept in a temporary folder until `close()`.
 */
export class SoundTracks {
  readonly #ffmpegPath: string;
  readonly #probe: (file: ServedFile) => Promise<MediaInfo>;
  readonly #maxRunning: number;
  readonly #tracks = new Map<string, Promise<ServedFile | undefined>>();
  readonly #running = new Set<RunningProcess>();
  readonly #waiting: (() => void)[] = [];
  #active = 0;
  #count = 0;
  #dir: Promise<string> | undefined;
  #closed = false;

  constructor(options: SoundTracksOptions) {
    this.#ffmpegPath = options.ffmpegPath ?? 'ffmpeg';
    this.#probe = (file) => options.probe(file);
    this.#maxRunning = options.maxRunning ?? 2;
  }

  /** The track of `file`, or `undefined` if it has no sound. */
  async track(file: ServedFile): Promise<ServedFile | undefined> {
    this.#checkOpen();
    // A source saved again while the preview runs gets a new track.
    const info = await stat(file.path);
    const key = `${file.path}\0${String(info.size)}\0${String(info.mtimeMs)}`;
    let track = this.#tracks.get(key);
    if (!track) {
      track = this.#slot(() => this.#make(file));
      this.#tracks.set(key, track);
      track.catch(() => this.#tracks.delete(key));
    }
    return track;
  }

  /** Stops ffmpeg and removes the tracks. Safe to call more than once. */
  async close(): Promise<void> {
    this.#closed = true;
    for (const wake of this.#waiting.splice(0)) wake();
    await Promise.all([...this.#running].map((child) => child.stop()));
    await Promise.allSettled(this.#tracks.values());
    this.#tracks.clear();
    const dir = await this.#dir?.catch(() => undefined);
    if (dir !== undefined) await rm(dir, { recursive: true, force: true });
  }

  #checkOpen(): void {
    if (this.#closed) throw new Error('The preview is closed');
  }

  async #slot<T>(run: () => Promise<T>): Promise<T> {
    while (this.#active >= this.#maxRunning && !this.#closed) {
      await new Promise<void>((resolve) => this.#waiting.push(resolve));
    }
    this.#active += 1;
    try {
      return await run();
    } finally {
      this.#active -= 1;
      this.#waiting.shift()?.();
    }
  }

  async #make(file: ServedFile): Promise<ServedFile | undefined> {
    this.#checkOpen();
    const { hasAudio, audioChannels } = await this.#probe(file);
    if (!hasAudio) return undefined;
    // Served tracks open through no link, and macOS keeps temporary folders behind one.
    this.#dir ??= mkdtemp(path.join(tmpdir(), 'kadra-preview-sound-')).then((made) =>
      realpath(made),
    );
    const dir = await this.#dir;
    this.#count += 1;
    const output = path.join(dir, `${String(this.#count)}.wav`);
    // Written under another name, so a track is never served half made.
    const partial = path.join(dir, `${String(this.#count)}.partial.wav`);
    await withInput(file, async (input, fd) => {
      const child = await startTool(
        this.#ffmpegPath,
        'ffmpeg',
        'ffmpegPath',
        trackArgs(input, partial, audioChannels),
        ['ignore', 'ignore', 'pipe', ...(fd === undefined ? [] : [fd])],
      );
      this.#running.add(child);
      try {
        const stderr = child.stdio[2];
        const lines: Buffer[] = [];
        stderr?.on('data', (chunk: Buffer) => lines.push(chunk));
        const [status] = await Promise.all([
          child.exited,
          stderr ? finished(stderr).catch(() => undefined) : undefined,
        ]);
        if (status.code !== 0) {
          const message = Buffer.concat(lines).toString('utf8').trim();
          throw new Error(
            `ffmpeg could not decode the sound of ${file.path}: ${message || `exit code ${String(status.code ?? status.signal)}`}`,
          );
        }
      } finally {
        this.#running.delete(child);
      }
    });
    this.#checkOpen();
    await rename(partial, output);
    return fileAt(output);
  }
}

/**
 * Answers `@sound?src=…` with the track of the source the page names. `resolve` maps the
 * page's URL of the source to its file, or to `'foreign'` for a URL the server does not
 * serve, so ffmpeg reads only files the preview serves.
 */
export async function sendSoundTrack(
  request: IncomingMessage,
  url: URL,
  tracks: SoundTracks,
  response: ServerResponse,
  resolve: (src: string) => Promise<ServedFile | 'foreign' | undefined>,
): Promise<void> {
  const fail = (status: number, message: string): void => {
    response.writeHead(status, { 'Content-Type': 'text/plain; charset=utf-8' }).end(message);
  };
  const src = url.searchParams.get('src') ?? '';
  const file = await resolve(src);
  if (file === 'foreign') {
    fail(400, `${src} is not served by kadra`);
    return;
  }
  if (!file) {
    fail(404, `No file at ${src}`);
    return;
  }
  let track: ServedFile | undefined;
  try {
    track = await tracks.track(file);
  } catch (error) {
    fail(500, error instanceof Error ? error.message : String(error));
    return;
  }
  if (!track) {
    fail(404, `${src} has no sound`);
    return;
  }
  await sendFile(request, response, track);
}
