import { useFrame, useTimeline } from '../timeline/hooks.ts';

export interface ClipTiming {
  /**
   * Frames of the source to skip at its start, counted at the composition's frame rate.
   * Default: 0.
   */
  trimStart?: number | undefined;
  /** 2 plays the source twice as fast. Default: 1. */
  speed?: number | undefined;
}

export interface ClipTime {
  /** Where in the source the current frame starts, in seconds. */
  sourceTime: number;
  /** Half a frame of the composition, in source seconds. */
  halfFrame: number;
  speed: number;
}

/** Where the current frame falls in a source that starts with the enclosing Sequence. */
export function useClipTime(caller: string, { trimStart = 0, speed = 1 }: ClipTiming): ClipTime {
  const frame = useFrame();
  const { fps } = useTimeline();
  if (!Number.isFinite(trimStart) || trimStart < 0) {
    throw new RangeError(`${caller} trimStart must be 0 or more, got ${String(trimStart)}`);
  }
  if (!Number.isFinite(speed) || speed <= 0) {
    throw new RangeError(`${caller} speed must be a positive number, got ${String(speed)}`);
  }
  return {
    sourceTime: (trimStart + frame * speed) / fps,
    halfFrame: (0.5 * speed) / fps,
    speed,
  };
}
