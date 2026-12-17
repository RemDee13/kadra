import { describe, expect, it } from 'vitest';
import { cubicBezier, ease, solveCubicBezier } from './easing.ts';

describe('ease', () => {
  it('keeps the ends fixed for every curve', () => {
    for (const easing of ['linear', 'ease-in', 'ease-out', 'ease-in-out'] as const) {
      expect(ease(easing, 0)).toBe(0);
      expect(ease(easing, 1)).toBe(1);
    }
  });

  it('matches the CSS curves', () => {
    // Reference values of the CSS timing functions at x = 0.5.
    expect(ease('ease-in', 0.5)).toBeCloseTo(0.3153, 3);
    expect(ease('ease-out', 0.5)).toBeCloseTo(0.6847, 3);
    expect(ease('ease-in-out', 0.5)).toBeCloseTo(0.5, 5);
    expect(ease('linear', 0.25)).toBe(0.25);
  });

  it('holds until the next point', () => {
    expect(ease('hold', 0.99)).toBe(0);
  });

  it('follows a custom cubic-bezier, overshoot included', () => {
    expect(ease(cubicBezier(0, 0, 1, 1), 0.3)).toBeCloseTo(0.3, 5);
    expect(ease(cubicBezier(0.34, 1.56, 0.64, 1), 0.6)).toBeGreaterThan(1);
  });

  it('clamps progress outside 0…1', () => {
    expect(ease('linear', -1)).toBe(0);
    expect(ease('linear', 2)).toBe(1);
  });

  it('rejects a curve that is not a function of time', () => {
    expect(() => ease({ type: 'cubic-bezier', x1: 1.2, y1: 0, x2: 0.5, y2: 1 }, 0.5)).toThrow(
      RangeError,
    );
  });
});

describe('cubicBezier', () => {
  it('builds a curve', () => {
    expect(cubicBezier(0.25, 0.1, 0.25, 1)).toEqual({
      type: 'cubic-bezier',
      x1: 0.25,
      y1: 0.1,
      x2: 0.25,
      y2: 1,
    });
  });

  it.each([
    [-0.1, 0, 0.5, 1],
    [0.5, 0, 1.1, 1],
    [Number.NaN, 0, 0.5, 1],
    [0.5, Number.POSITIVE_INFINITY, 0.5, 1],
  ])('rejects cubic-bezier(%s, %s, %s, %s)', (x1, y1, x2, y2) => {
    expect(() => cubicBezier(x1, y1, x2, y2)).toThrow(RangeError);
  });
});

describe('solveCubicBezier', () => {
  it('is monotonic for a monotonic curve', () => {
    let previous = 0;
    for (let i = 1; i <= 100; i += 1) {
      const value = solveCubicBezier([0.42, 0, 0.58, 1], i / 100);
      expect(value).toBeGreaterThanOrEqual(previous);
      previous = value;
    }
  });
});
