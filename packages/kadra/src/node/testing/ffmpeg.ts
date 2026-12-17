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
}

/**
 * Frames of a source as a plain ffmpeg render makes them: retimed by the fps filter and
 * converted to planar RGB. Returns RGBA frames to compare with kadra's.
 */
export function referenceFrames(options: ReferenceOptions): Buffer[] {
  const { file, matrix, fps, speed = 1, trimStart = 0, width, height } = options;
  const args = ['-hide_banner', '-loglevel', 'error'];
  if (trimStart > 0) args.push('-ss', String(trimStart / fps));
  args.push(
    '-an',
    '-i',
    file,
    '-vf',
    `setpts=(PTS-STARTPTS)/${String(speed)},fps=${String(fps)},` +
      `scale=in_color_matrix=${matrix}:in_range=tv:flags=accurate_rnd+full_chroma_int,format=gbrp`,
    '-f',
    'rawvideo',
    'pipe:1',
  );
  const all = execFileSync('ffmpeg', args, { maxBuffer: 1 << 30 });
  const plane = width * height;
  const frames: Buffer[] = [];
  for (let base = 0; base + plane * 3 <= all.length; base += plane * 3) {
    const rgba = Buffer.alloc(plane * 4);
    for (let i = 0; i < plane; i++) {
      // gbrp stores the planes as G, B, R.
      rgba[i * 4] = all[base + 2 * plane + i] ?? 0;
      rgba[i * 4 + 1] = all[base + i] ?? 0;
      rgba[i * 4 + 2] = all[base + plane + i] ?? 0;
      rgba[i * 4 + 3] = 255;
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
