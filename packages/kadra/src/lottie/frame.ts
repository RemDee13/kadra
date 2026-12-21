export interface LottieTiming {
  /** Where the animation is, in seconds from its in point. */
  time: number;
  /** The animation's own frame rate. */
  animationFps: number;
  /** Frames in the animation, from its in point to its out point. */
  animationFrames: number;
  loop: boolean;
}

/**
 * The frame of the animation, from its in point, at `time`. It may lie between two of the
 * animation's frames when its rate differs from the composition's; without `loop`, the
 * last frame stays on screen after the end.
 */
export function lottieFrame({ time, animationFps, animationFrames, loop }: LottieTiming): number {
  if (animationFrames <= 0) return 0;
  const position = time * animationFps;
  if (loop) return ((position % animationFrames) + animationFrames) % animationFrames;
  return Math.min(Math.max(position, 0), animationFrames - 1);
}

/** Images in Lottie JSON, which load after the animation itself. */
export function imageCount(data: unknown): number {
  if (typeof data !== 'object' || data === null || !('assets' in data)) return 0;
  const { assets } = data;
  if (!Array.isArray(assets)) return 0;
  return assets.filter((asset: unknown) => {
    if (typeof asset !== 'object' || asset === null || 'layers' in asset) return false;
    const type = 't' in asset ? asset.t : undefined;
    return type === undefined || type === 'seq';
  }).length;
}
