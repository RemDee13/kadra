import { describe, expect, it } from 'vitest';
import type { DecodedImage } from './png.ts';
import { ssim } from './ssim.ts';

function image(
  width: number,
  height: number,
  pixel: (x: number, y: number) => [number, number, number, number],
): DecodedImage {
  const rgba = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      rgba.set(pixel(x, y), (y * width + x) * 4);
    }
  }
  return { width, height, rgba };
}

const square = (offset: number) =>
  image(64, 64, (x, y) =>
    x >= 16 + offset && x < 48 + offset && y >= 16 && y < 48
      ? [255, 255, 255, 255]
      : [20, 40, 80, 255],
  );

describe('ssim', () => {
  it('is 1 for identical images', () => {
    expect(ssim(square(0), square(0))).toEqual({ mean: 1, worst: 1 });
  });

  it('barely moves for noise and drops for a moved shape', () => {
    const noisy = image(64, 64, (x, y) => {
      const base = x >= 16 && x < 48 && y >= 16 && y < 48 ? 255 : 20;
      const value = (x + y) % 2 === 0 ? Math.max(0, base - 2) : base;
      return [value, value, value, 255];
    });
    const plain = image(64, 64, (x, y) => {
      const value = x >= 16 && x < 48 && y >= 16 && y < 48 ? 255 : 20;
      return [value, value, value, 255];
    });
    expect(ssim(plain, noisy).worst).toBeGreaterThan(0.98);
    expect(ssim(square(0), square(12)).mean).toBeLessThan(0.9);
  });

  it('ignores the colour of fully transparent pixels', () => {
    const red = image(16, 16, () => [255, 0, 0, 0]);
    const blue = image(16, 16, () => [0, 0, 255, 0]);
    expect(ssim(red, blue).mean).toBe(1);
    const shown = image(16, 16, () => [0, 0, 255, 255]);
    expect(ssim(red, shown).mean).toBeLessThan(0.6);
  });

  it('shows a small changed area in the worst block, not in the mean', () => {
    const base = image(256, 256, () => [40, 40, 40, 255]);
    const dot = image(256, 256, (x, y) =>
      x >= 100 && x < 104 && y >= 100 && y < 104 ? [255, 255, 255, 255] : [40, 40, 40, 255],
    );
    const { mean, worst } = ssim(base, dot);
    expect(mean).toBeGreaterThan(0.999);
    expect(worst).toBeLessThan(0.5);
  });

  it('refuses images of different sizes', () => {
    expect(() =>
      ssim(
        square(0),
        image(8, 8, () => [0, 0, 0, 255]),
      ),
    ).toThrow('Cannot compare a 64×64 image with a 8×8 one');
  });
});
