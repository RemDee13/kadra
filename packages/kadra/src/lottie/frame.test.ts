import { describe, expect, it } from 'vitest';
import { imageCount, lottieFrame } from './frame.ts';

const timing = { animationFps: 30, animationFrames: 30, loop: false };

describe('lottieFrame', () => {
  it('turns seconds into frames of the animation', () => {
    expect(lottieFrame({ ...timing, time: 0.4 })).toBeCloseTo(12);
    expect(lottieFrame({ ...timing, time: 1 / 30, animationFps: 24 })).toBeCloseTo(0.8);
  });

  it('holds the last frame after the end, or starts over with loop', () => {
    expect(lottieFrame({ ...timing, time: 1.5 })).toBe(29);
    expect(lottieFrame({ ...timing, time: 1.5, loop: true })).toBeCloseTo(15);
  });

  it('shows the first frame of an empty animation', () => {
    expect(lottieFrame({ ...timing, time: 1, animationFrames: 0 })).toBe(0);
  });
});

describe('imageCount', () => {
  it('counts image assets, not precompositions or other files', () => {
    const data = {
      assets: [
        { id: 'image_0', p: 'a.png', u: 'images/' },
        { id: 'seq_0', t: 'seq', p: 'b.png' },
        { id: 'comp_0', layers: [] },
        { id: 'audio_0', t: 2, p: 'c.mp3' },
      ],
    };
    expect(imageCount(data)).toBe(2);
    expect(imageCount({})).toBe(0);
    expect(imageCount(null)).toBe(0);
  });
});
