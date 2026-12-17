import { ease, type Easing } from './easing.ts';

export interface Keyframe {
  readonly frame: number;
  readonly value: number;
  /** Curve from this key to the next one. Default: `linear`. */
  readonly easing?: Easing | undefined;
}

/**
 * The value at `frame`. Before the first key the first value holds, after the last key
 * the last one. Keys may lie before frame 0, as on a clip with a trimmed start.
 */
export function keyframes(frame: number, keys: readonly Keyframe[]): number {
  assertKeys(keys);
  const [first] = keys;
  if (!first) throw new RangeError('keyframes: at least one key is needed');
  if (frame <= first.frame) return first.value;
  for (let k = 1; k < keys.length; k += 1) {
    const previous = keys[k - 1];
    const next = keys[k];
    if (!previous || !next) break;
    if (frame < next.frame) {
      const progress = (frame - previous.frame) / (next.frame - previous.frame);
      return (
        previous.value + (next.value - previous.value) * ease(previous.easing ?? 'linear', progress)
      );
    }
  }
  const last = keys.at(-1);
  return last ? last.value : first.value;
}

function assertKeys(keys: readonly Keyframe[]): void {
  let previous: number | undefined;
  for (const key of keys) {
    if (!Number.isFinite(key.frame) || !Number.isFinite(key.value)) {
      throw new RangeError(
        `keyframes: frame and value must be finite numbers, got ${String(key.frame)} → ${String(key.value)}`,
      );
    }
    if (previous !== undefined && key.frame <= previous) {
      throw new RangeError(
        `keyframes: frames must be strictly increasing, got ${String(previous)} then ${String(key.frame)}`,
      );
    }
    previous = key.frame;
  }
}
