import { describe, expect, it } from 'vitest';
import { clampFrame, fitScale, frameMove, LatestOnly, parseProps, timecode } from './state.ts';

describe('clampFrame', () => {
  it('keeps the frame inside the composition and whole', () => {
    expect(clampFrame(-3, 90)).toBe(0);
    expect(clampFrame(12.6, 90)).toBe(13);
    expect(clampFrame(90, 90)).toBe(89);
    expect(clampFrame(Number.NaN, 90)).toBe(0);
    expect(clampFrame(5, 0)).toBe(0);
  });
});

describe('timecode', () => {
  it('shows minutes, seconds and milliseconds, and hours past an hour', () => {
    expect(timecode(0, 30)).toBe('0:00.000');
    expect(timecode(45, 30)).toBe('0:01.500');
    expect(timecode(30 * 61 + 1, 30)).toBe('1:01.033');
    expect(timecode(25 * 3600, 25)).toBe('1:00:00.000');
  });
});

describe('parseProps', () => {
  it('takes a JSON object', () => {
    expect(parseProps('{"title": "Hi"}')).toEqual({ ok: true, props: { title: 'Hi' } });
  });

  it('explains what is wrong with anything else', () => {
    expect(parseProps('{"title": ')).toMatchObject({ ok: false });
    expect(parseProps('[1]')).toEqual({
      ok: false,
      error: 'Props must be a JSON object, like {"title": "Hello"}',
    });
    expect(parseProps('null')).toMatchObject({ ok: false });
  });
});

describe('fitScale', () => {
  it('fits the frame into the box without enlarging it', () => {
    expect(fitScale(1920, 1080, 960, 1000)).toBe(0.5);
    expect(fitScale(1920, 1080, 4000, 540)).toBe(0.5);
    expect(fitScale(640, 360, 4000, 4000)).toBe(1);
    expect(fitScale(1920, 1080, 0, 500)).toBe(1);
  });
});

describe('frameMove', () => {
  it('steps a frame, a second with Shift, or to either end', () => {
    expect(frameMove('ArrowRight', false, 30)).toEqual({ by: 1 });
    expect(frameMove('ArrowLeft', true, 30)).toEqual({ by: -30 });
    expect(frameMove('ArrowRight', true, 23.976)).toEqual({ by: 24 });
    expect(frameMove('Home', false, 30)).toEqual({ to: 'first' });
    expect(frameMove('End', true, 30)).toEqual({ to: 'last' });
    expect(frameMove('a', false, 30)).toBeUndefined();
  });
});

describe('LatestOnly', () => {
  it('runs the task at hand, then only the last one asked for meanwhile', async () => {
    const queue = new LatestOnly();
    const ran: number[] = [];
    let release: () => void = () => undefined;
    const first = new Promise<void>((resolve) => {
      release = resolve;
    });
    queue.run(async () => {
      ran.push(1);
      await first;
    });
    for (const n of [2, 3, 4]) {
      queue.run(() => {
        ran.push(n);
        return Promise.resolve();
      });
    }
    expect(queue.busy).toBe(true);
    release();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(ran).toEqual([1, 4]);
    expect(queue.busy).toBe(false);
  });

  it('goes on after a task fails', async () => {
    const queue = new LatestOnly();
    const ran: string[] = [];
    queue.run(() => Promise.reject(new Error('no')));
    queue.run(() => {
      ran.push('next');
      return Promise.resolve();
    });
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(ran).toEqual(['next']);
  });
});
