import { ease, type Easing } from './easing.ts';

export interface InterpolateOptions {
  /** Curve of every segment. Default: `linear`. */
  easing?: Easing | undefined;
  /**
   * Continue the first and last segments in a straight line outside the input range.
   * Default: false, the output stays at the first and last values.
   */
  extend?: boolean | undefined;
}

/**
 * Maps `input` from `inputRange` onto `outputRange`, segment by segment:
 * `interpolate(frame, [0, 15, 45, 60], [0, 1, 1, 0])` fades in, holds and fades out.
 */
export function interpolate(
  input: number,
  inputRange: readonly number[],
  outputRange: readonly number[],
  options: InterpolateOptions = {},
): number {
  assertRanges(inputRange, outputRange);
  if (!Number.isFinite(input)) {
    throw new RangeError(`interpolate: input must be a finite number, got ${String(input)}`);
  }
  const easing = options.easing ?? 'linear';
  const last = inputRange.length - 1;

  if (input < at(inputRange, 0)) {
    return options.extend === true
      ? straight(input, inputRange, outputRange, 0)
      : at(outputRange, 0);
  }
  for (let i = 0; i < last; i += 1) {
    const end = at(inputRange, i + 1);
    if (input < end) {
      const start = at(inputRange, i);
      const from = at(outputRange, i);
      const to = at(outputRange, i + 1);
      return from + (to - from) * ease(easing, (input - start) / (end - start));
    }
  }
  if (input > at(inputRange, last) && options.extend === true) {
    return straight(input, inputRange, outputRange, last - 1);
  }
  return at(outputRange, last);
}

function straight(
  input: number,
  inputRange: readonly number[],
  outputRange: readonly number[],
  segment: number,
): number {
  const x0 = at(inputRange, segment);
  const x1 = at(inputRange, segment + 1);
  const y0 = at(outputRange, segment);
  const y1 = at(outputRange, segment + 1);
  return y0 + ((y1 - y0) * (input - x0)) / (x1 - x0);
}

function assertRanges(inputRange: readonly number[], outputRange: readonly number[]): void {
  if (inputRange.length < 2 || inputRange.length !== outputRange.length) {
    throw new RangeError(
      'interpolate: inputRange and outputRange need the same length of at least 2, ' +
        `got ${String(inputRange.length)} and ${String(outputRange.length)}`,
    );
  }
  if (![...inputRange, ...outputRange].every(Number.isFinite)) {
    throw new RangeError('interpolate: ranges must contain finite numbers only');
  }
  for (let i = 1; i < inputRange.length; i += 1) {
    if (at(inputRange, i) <= at(inputRange, i - 1)) {
      throw new RangeError(
        `interpolate: inputRange must be strictly increasing, got [${inputRange.join(', ')}]`,
      );
    }
  }
}

function at(values: readonly number[], index: number): number {
  const value = values[index];
  if (value === undefined) throw new RangeError(`interpolate: no value at index ${String(index)}`);
  return value;
}
