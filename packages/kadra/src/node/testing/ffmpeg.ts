import { execFileSync } from 'node:child_process';

export interface ReferenceOptions {
  file: string;
  /** `in_color_matrix` of the scale filter. */
  matrix: string;
  fps: number;
  /** Default: 1. */
  speed?: number;
  /** Composition frames skipped at the start of the source. Default: 0. */
  trimStart?: number;
  width: number;
  height: number;
  /** Filters between the fps filter and the conversion to RGB, such as tone mapping. */
  filters?: string;
  /** Keeps the alpha plane. Default: false. */
  alpha?: boolean;
}

/**
 * Frames of a source as a plain ffmpeg render makes them: retimed by the fps filter and
 * converted to planar RGB. Returns RGBA frames to compare with kadra's.
 */
export function referenceFrames(options: ReferenceOptions): Buffer[] {
  const { file, matrix, fps, speed = 1, trimStart = 0, width, height } = options;
  const { filters, alpha = false } = options;
  const args = ['-hide_banner', '-loglevel', 'error'];
  if (trimStart > 0) args.push('-ss', String(trimStart / fps));
  args.push(
    '-an',
    '-i',
    file,
    '-vf',
    `setpts=(PTS-STARTPTS)/${String(speed)},fps=${String(fps)},` +
      (filters === undefined ? '' : `${filters},`) +
      `scale=in_color_matrix=${matrix}:in_range=tv:flags=accurate_rnd+full_chroma_int,` +
      `format=${alpha ? 'gbrap' : 'gbrp'}`,
    '-f',
    'rawvideo',
    'pipe:1',
  );
  const all = execFileSync('ffmpeg', args, { maxBuffer: 1 << 30 });
  const plane = width * height;
  const planes = alpha ? 4 : 3;
  const frames: Buffer[] = [];
  for (let base = 0; base + plane * planes <= all.length; base += plane * planes) {
    const rgba = Buffer.alloc(plane * 4);
    for (let i = 0; i < plane; i++) {
      // gbrp stores the planes as G, B, R, and gbrap then A.
      rgba[i * 4] = all[base + 2 * plane + i] ?? 0;
      rgba[i * 4 + 1] = all[base + i] ?? 0;
      rgba[i * 4 + 2] = all[base + plane + i] ?? 0;
      rgba[i * 4 + 3] = alpha ? (all[base + 3 * plane + i] ?? 0) : 255;
    }
    frames.push(rgba);
  }
  return frames;
}

/** Writes a test clip with ffmpeg's testsrc2 pattern. */
export function makeClip(file: string, filter: string, extra: readonly string[] = []): void {
  execFileSync('ffmpeg', [
    '-hide_banner',
    '-loglevel',
    'error',
    '-y',
    '-f',
    'lavfi',
    '-i',
    filter,
    '-c:v',
    'libx264',
    '-pix_fmt',
    'yuv420p',
    ...extra,
    file,
  ]);
}

/** Writes one frame of a lavfi source as an image; the format follows the extension. */
export function makeImage(file: string, filter: string): void {
  execFileSync('ffmpeg', [
    '-hide_banner',
    '-loglevel',
    'error',
    '-y',
    '-f',
    'lavfi',
    '-i',
    filter,
    '-frames:v',
    '1',
    '-update',
    '1',
    file,
  ]);
}

/** Every frame of a video as RGBA, alpha included where the file has it. */
export function decodeFrames(
  file: string,
  width: number,
  height: number,
  inputOptions: readonly string[] = [],
): Buffer[] {
  const all = execFileSync(
    'ffmpeg',
    [
      '-hide_banner',
      '-loglevel',
      'error',
      ...inputOptions,
      '-i',
      file,
      '-an',
      '-vf',
      'scale=flags=accurate_rnd+full_chroma_int,format=rgba',
      '-f',
      'rawvideo',
      'pipe:1',
    ],
    { maxBuffer: 1 << 30 },
  );
  const size = width * height * 4;
  const frames: Buffer[] = [];
  for (let base = 0; base + size <= all.length; base += size) {
    frames.push(all.subarray(base, base + size));
  }
  return frames;
}

/** The streams of a file as ffprobe describes them. */
export function probeStreams(file: string): unknown {
  const json = execFileSync('ffprobe', [
    '-v',
    'error',
    '-show_streams',
    '-of',
    'json',
    file,
  ]).toString('utf8');
  return JSON.parse(json);
}

/** The first sound track of a file as interleaved stereo floats at 48 kHz. */
export function decodeSound(file: string): Float32Array {
  const bytes = execFileSync(
    'ffmpeg',
    [
      '-hide_banner',
      '-loglevel',
      'error',
      '-i',
      file,
      '-map',
      '0:a:0',
      '-ac',
      '2',
      '-ar',
      '48000',
      '-f',
      'f32le',
      'pipe:1',
    ],
    { maxBuffer: 1 << 30 },
  );
  return new Float32Array(new Uint8Array(bytes).buffer);
}

/** Writes a mono 48 kHz WAV from an aevalsrc expression of the sample number `n`. */
export function makeSound(file: string, expression: string, seconds: number): void {
  execFileSync('ffmpeg', [
    '-hide_banner',
    '-loglevel',
    'error',
    '-y',
    '-f',
    'lavfi',
    '-i',
    `aevalsrc=${expression}:s=48000:d=${String(seconds)}`,
    '-c:a',
    'pcm_f32le',
    file,
  ]);
}
