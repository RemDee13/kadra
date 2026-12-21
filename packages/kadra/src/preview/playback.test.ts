import { describe, expect, it } from 'vitest';
import { FrameRate, isPlayableSpeed, needsSeek, Playback, soundTime } from './playback.ts';

const options = { fps: 10, total: 20, everyFrame: false, loop: false };

describe('Playback in real time', () => {
  it('draws the frame due now and waits for the next one', () => {
    const playback = new Playback(options, 5, 1000);
    expect(playback.next(1000)).toEqual({ draw: 5 });
    playback.drawn(5);
    expect(playback.next(1040)).toEqual({ wait: 60 });
    expect(playback.next(1100)).toEqual({ draw: 6 });
  });

  it('skips the frames it had no time for', () => {
    const playback = new Playback(options, 0, 0);
    playback.drawn(0);
    expect(playback.next(350)).toEqual({ draw: 3 });
  });

  it('stops on the last frame, or starts over with loop', () => {
    expect(new Playback(options, 15, 0).next(600)).toEqual({ end: 19 });
    const looped = new Playback({ ...options, loop: true }, 15, 0);
    looped.drawn(19);
    expect(looped.next(600)).toEqual({ draw: 0 });
    looped.drawn(0);
    expect(looped.next(650)).toEqual({ wait: 50 });
  });

  it('starts from the first frame when play starts on the last', () => {
    expect(new Playback(options, 19, 0).next(0)).toEqual({ draw: 0 });
  });

  it('goes on from a seek', () => {
    const playback = new Playback(options, 0, 0);
    playback.drawn(4);
    playback.seek(12, 500);
    expect(playback.next(500)).toEqual({ draw: 12 });
    expect(playback.position(700)).toBeCloseTo(1.4);
  });
});

describe('Playback of every frame', () => {
  const every = { ...options, everyFrame: true };

  it('draws each frame in turn, on time', () => {
    const playback = new Playback(every, 0, 0);
    expect(playback.next(0)).toEqual({ draw: 0 });
    playback.drawn(0);
    expect(playback.next(30)).toEqual({ wait: 70 });
    expect(playback.next(100)).toEqual({ draw: 1 });
  });

  it('slows down instead of skipping, and keeps the spacing after a slow frame', () => {
    const playback = new Playback(every, 0, 0);
    playback.drawn(0);
    expect(playback.next(500)).toEqual({ draw: 1 });
    playback.drawn(1);
    expect(playback.next(520)).toEqual({ wait: 80 });
  });
});

describe('FrameRate', () => {
  it('counts the frames of the last second', () => {
    const rate = new FrameRate();
    for (const time of [0, 100, 200, 900, 1100, 1150]) rate.add(time);
    expect(rate.value).toBe(4);
  });
});

describe('sound sync', () => {
  it('places a sound where playback is, not where the older frame was', () => {
    expect(soundTime({ sourceTime: 2, speed: 1 }, 30, 30, 1.25)).toBeCloseTo(2.25);
    expect(soundTime({ sourceTime: 2, speed: 2 }, 30, 30, 1.25)).toBeCloseTo(2.5);
  });

  it('moves a sound only when it drifts off by more than a little', () => {
    expect(needsSeek(1, 1.05)).toBe(false);
    expect(needsSeek(1, 1.2)).toBe(true);
  });

  it('knows the speeds a browser plays', () => {
    expect(isPlayableSpeed(1)).toBe(true);
    expect(isPlayableSpeed(16)).toBe(true);
    expect(isPlayableSpeed(20)).toBe(false);
    expect(isPlayableSpeed(0.05)).toBe(false);
  });
});
