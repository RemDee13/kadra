import { describe, expect, it } from 'vitest';
import type { RenderProgress } from '../render-video.ts';
import { describe as describeProgress, duration, ProgressLine } from './progress.ts';

const frames = (encodedFrames: number, totalFrames = 100): RenderProgress => ({
  stage: 'frames',
  renderedFrames: encodedFrames,
  encodedFrames,
  totalFrames,
});

describe('progress', () => {
  it('says how far, how fast and how long is left', () => {
    expect(describeProgress('intro', frames(0), 0)).toBe('intro: 0/100 frames (0%)');
    expect(describeProgress('intro', frames(25), 2_000)).toBe(
      'intro: 25/100 frames (25%), 12.5 fps, 6 s left',
    );
    expect(describeProgress('intro', { ...frames(100), stage: 'audio' }, 9_000)).toBe(
      'intro: mixing the sound',
    );
    expect(duration(125)).toBe('2 min 05 s');
  });

  it('writes a line per tenth to a log, and redraws one line on a terminal', () => {
    const log: string[] = [];
    let now = 0;
    const line = new ProgressLine({ write: (text: string) => log.push(text) }, 'intro', () => now);
    for (let frame = 0; frame <= 100; frame += 5) {
      now += 100;
      line.update(frames(frame));
    }
    expect(log).toHaveLength(11);
    expect(log.every((text) => text.endsWith('\n'))).toBe(true);

    const screen: string[] = [];
    now = 0;
    const tty = new ProgressLine(
      { isTTY: true, write: (text: string) => screen.push(text) },
      'intro',
      () => now,
    );
    tty.update(frames(1));
    now += 10;
    tty.update(frames(2));
    now += 200;
    tty.update(frames(3));
    tty.finish();
    expect(screen).toHaveLength(3);
    expect(screen[0]?.startsWith('\r\u001b[2Kintro: 1/100')).toBe(true);
    expect(screen[2]).toBe('\r\x1b[2K');
  });
});
