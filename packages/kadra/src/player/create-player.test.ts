import { describe, expect, it } from 'vitest';
import { fitFrame, siteUrl } from './create-player.ts';

describe('fitFrame', () => {
  it('scales the frame to fit the box and centres it', () => {
    expect(fitFrame(1920, 1080, 960, 1080)).toEqual({ scale: 0.5, left: 0, top: 270 });
    expect(fitFrame(1080, 1920, 1080, 960)).toEqual({ scale: 0.5, left: 270, top: 0 });
  });

  it('scales up too', () => {
    expect(fitFrame(128, 64, 256, 128)).toEqual({ scale: 2, left: 0, top: 0 });
  });

  it('leaves the frame as it is in a box with no size yet', () => {
    expect(fitFrame(128, 64, 0, 0)).toEqual({ scale: 1, left: 0, top: 0 });
  });
});

describe('siteUrl', () => {
  const page = 'https://studio.example/projects/7/edit?tab=video';

  it('opens the site as a folder', () => {
    expect(siteUrl('/kadra', page)).toBe('https://studio.example/kadra/');
    expect(siteUrl('kadra/', page)).toBe('https://studio.example/projects/7/kadra/');
    expect(siteUrl('/kadra?v=2', page)).toBe('https://studio.example/kadra/?v=2');
    expect(siteUrl('http://127.0.0.1:4000/token/', page)).toBe('http://127.0.0.1:4000/token/');
    expect(siteUrl('/kadra/index.html', page)).toBe('https://studio.example/kadra/index.html');
  });
});
