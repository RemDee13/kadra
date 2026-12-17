import type { FrameSound } from './site-page.ts';

/** One stretch of a sound that plays without a jump, as the frames reported it. */
export interface SoundClip {
  /** Absolute URL of the file. */
  src: string;
  /** Position in the render of the clip's first frame. */
  start: number;
  /** Seconds into the source at the start of the first frame. */
  sourceTime: number;
  speed: number;
  /** The volume during each frame of the clip. */
  volumes: number[];
}

const SAME_TIME_S = 1e-6;

/**
 * Joins the sounds of consecutive frames into clips. A sound that skips in its source,
 * changes speed or file, or falls silent for a frame starts a new clip.
 */
export function soundClips(frames: readonly (readonly FrameSound[])[], fps: number): SoundClip[] {
  const clips: SoundClip[] = [];
  let open = new Map<string, SoundClip>();
  for (const [position, sounds] of frames.entries()) {
    const next = new Map<string, SoundClip>();
    for (const sound of sounds) {
      const clip = open.get(sound.id);
      const expected = clip && clip.sourceTime + (clip.volumes.length * clip.speed) / fps;
      if (
        clip &&
        expected !== undefined &&
        clip.src === sound.src &&
        clip.speed === sound.speed &&
        Math.abs(sound.sourceTime - expected) < SAME_TIME_S
      ) {
        clip.volumes.push(sound.volume);
        next.set(sound.id, clip);
      } else {
        const started: SoundClip = {
          src: sound.src,
          start: position,
          sourceTime: sound.sourceTime,
          speed: sound.speed,
          volumes: [sound.volume],
        };
        clips.push(started);
        next.set(sound.id, started);
      }
    }
    open = next;
  }
  return clips;
}

/** The sample at which a frame starts. */
export function frameSample(position: number, fps: number, sampleRate: number): number {
  return Math.round((position / fps) * sampleRate);
}

/**
 * The gain of each sample of a clip: linear between the volumes at the starts of its
 * frames, so a fade has no steps.
 */
export function clipGains(clip: SoundClip, fps: number, sampleRate: number): Float32Array {
  const first = frameSample(clip.start, fps, sampleRate);
  const last = frameSample(clip.start + clip.volumes.length, fps, sampleRate);
  const gains = new Float32Array(last - first);
  const final = clip.volumes.length - 1;
  for (let index = 0; index < gains.length; index += 1) {
    const position = ((first + index) / sampleRate) * fps - clip.start;
    const frame = Math.min(Math.max(Math.floor(position), 0), final);
    const from = clip.volumes[frame] ?? 0;
    const to = clip.volumes[Math.min(frame + 1, final)] ?? from;
    gains[index] = from + (to - from) * Math.min(Math.max(position - frame, 0), 1);
  }
  return gains;
}

/** atempo filters for `speed`: one filter only goes from half to a hundred times. */
export function tempoFilters(speed: number): string[] {
  const filters: string[] = [];
  let rest = speed;
  while (rest > 100) {
    filters.push('atempo=100');
    rest /= 100;
  }
  while (rest < 0.5) {
    filters.push('atempo=0.5');
    rest /= 0.5;
  }
  if (Math.abs(rest - 1) > 1e-9) filters.push(`atempo=${String(rest)}`);
  return filters;
}
