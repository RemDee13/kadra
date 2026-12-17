import { describe, expect, it } from 'vitest';
import { keyframes, type Keyframe } from './keyframes.ts';

describe('keyframes', () => {
  const opacity: Keyframe[] = [
    { frame: 0, value: 0 },
    { frame: 10, value: 1, easing: 'hold' },
    { frame: 20, value: 0.5 },
  ];

  it('interpolates between keys, linearly by default', () => {
    expect(keyframes(5, opacity)).toBe(0.5);
    expect(keyframes(10, opacity)).toBe(1);
  });

  it('holds a "hold" key until the next one', () => {
    expect(keyframes(19, opacity)).toBe(1);
    expect(keyframes(20, opacity)).toBe(0.5);
  });

  it('keeps the first value before and the last value after the keys', () => {
    expect(keyframes(-5, opacity)).toBe(0);
    expect(keyframes(500, opacity)).toBe(0.5);
  });

  it('returns the only value of a single key', () => {
    expect(keyframes(42, [{ frame: 0, value: 7 }])).toBe(7);
  });

  it('works with keys before frame 0 (a trimmed clip start)', () => {
    const scale: Keyframe[] = [
      { frame: -10, value: 1 },
      { frame: 10, value: 2 },
    ];
    expect(keyframes(0, scale)).toBe(1.5);
  });

  it('applies the curve of the earlier key', () => {
    const keys: Keyframe[] = [
      { frame: 0, value: 0, easing: 'ease-in' },
      { frame: 10, value: 100, easing: 'linear' },
      { frame: 20, value: 0 },
    ];
    expect(keyframes(5, keys)).toBeCloseTo(31.53, 1);
    expect(keyframes(15, keys)).toBe(50);
  });

  it('rejects an empty list', () => {
    expect(() => keyframes(0, [])).toThrow(RangeError);
  });

  it('rejects keys out of order or repeated', () => {
    expect(() =>
      keyframes(0, [
        { frame: 10, value: 0 },
        { frame: 5, value: 1 },
      ]),
    ).toThrow(/strictly increasing/);
    expect(() =>
      keyframes(0, [
        { frame: 5, value: 0 },
        { frame: 5, value: 1 },
      ]),
    ).toThrow(/strictly increasing/);
  });

  it('rejects non-finite frames and values', () => {
    expect(() => keyframes(0, [{ frame: Number.NaN, value: 0 }])).toThrow(RangeError);
    expect(() => keyframes(0, [{ frame: 0, value: Number.POSITIVE_INFINITY }])).toThrow(RangeError);
  });
});
