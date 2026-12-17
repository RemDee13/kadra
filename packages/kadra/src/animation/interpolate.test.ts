import { describe, expect, it } from 'vitest';
import { interpolate } from './interpolate.ts';

describe('interpolate', () => {
  it('maps linearly inside the range', () => {
    expect(interpolate(5, [0, 10], [0, 1])).toBe(0.5);
    expect(interpolate(0, [0, 10], [100, 200])).toBe(100);
    expect(interpolate(10, [0, 10], [100, 200])).toBe(200);
  });

  it('stays at the ends outside the range by default', () => {
    expect(interpolate(-5, [0, 10], [0, 1])).toBe(0);
    expect(interpolate(25, [0, 10], [0, 1])).toBe(1);
  });

  it('continues the outer segments in a straight line with extend', () => {
    expect(interpolate(-5, [0, 10], [0, 1], { extend: true })).toBe(-0.5);
    expect(interpolate(20, [0, 10, 20], [0, 1, 3], { extend: false })).toBe(3);
    expect(interpolate(30, [0, 10, 20], [0, 1, 3], { extend: true })).toBe(5);
  });

  it('walks several segments', () => {
    const fade = (frame: number) => interpolate(frame, [0, 15, 45, 60], [0, 1, 1, 0]);
    expect(fade(0)).toBe(0);
    expect(fade(7.5)).toBe(0.5);
    expect(fade(30)).toBe(1);
    expect(fade(52.5)).toBe(0.5);
    expect(fade(60)).toBe(0);
  });

  it('applies the easing to each segment', () => {
    expect(interpolate(5, [0, 10], [0, 100], { easing: 'ease-in' })).toBeCloseTo(31.53, 1);
    expect(interpolate(15, [0, 10, 20], [0, 100, 200], { easing: 'ease-out' })).toBeCloseTo(
      168.47,
      1,
    );
  });

  it('holds each value until the next point', () => {
    const steps = (input: number) => interpolate(input, [0, 10, 20], [1, 2, 3], { easing: 'hold' });
    expect(steps(9.99)).toBe(1);
    expect(steps(10)).toBe(2);
    expect(steps(20)).toBe(3);
  });

  it('allows a decreasing output', () => {
    expect(interpolate(2.5, [0, 10], [1, 0])).toBe(0.75);
  });

  it.each([
    [[0], [0]],
    [[0, 10], [0]],
    [
      [0, 10, 10],
      [0, 1, 2],
    ],
    [
      [10, 0],
      [0, 1],
    ],
    [
      [0, Number.NaN],
      [0, 1],
    ],
    [
      [0, 10],
      [0, Number.POSITIVE_INFINITY],
    ],
  ])('rejects ranges %j → %j', (inputRange, outputRange) => {
    expect(() => interpolate(1, inputRange, outputRange)).toThrow(RangeError);
  });

  it('rejects a non-finite input', () => {
    expect(() => interpolate(Number.NaN, [0, 1], [0, 1])).toThrow(RangeError);
  });
});
