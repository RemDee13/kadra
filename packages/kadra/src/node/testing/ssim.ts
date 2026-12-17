import type { DecodedImage } from './png.ts';

// Structural similarity over 8×8 blocks. The mean alone hides a changed word in a large
// frame, so the least similar block is reported as well.

const BLOCK = 8;
const C1 = (0.01 * 255) ** 2;
const C2 = (0.03 * 255) ** 2;

export interface Similarity {
  /** Mean SSIM over all blocks and channels: 1 for identical images. */
  mean: number;
  /** SSIM of the least similar 8×8 block, so a small changed area still shows. */
  worst: number;
}

/** Structural similarity of two images of the same size, over R, G, B and alpha. */
export function ssim(a: DecodedImage, b: DecodedImage): Similarity {
  if (a.width !== b.width || a.height !== b.height) {
    throw new RangeError(
      `Cannot compare a ${String(a.width)}×${String(a.height)} image with a ${String(b.width)}×${String(b.height)} one`,
    );
  }
  const channels = [0, 1, 2, 3].map((channel) =>
    blockSsim(premultiplied(a, channel), premultiplied(b, channel), a.width, a.height),
  );
  const blocks = channels[0]?.length ?? 0;
  let sum = 0;
  let worst = 1;
  for (let block = 0; block < blocks; block += 1) {
    let value = 0;
    for (const channel of channels) value += channel[block] ?? 0;
    value /= channels.length;
    sum += value;
    worst = Math.min(worst, value);
  }
  return { mean: sum / blocks, worst };
}

// Fully transparent pixels may hold any colour, so colour counts only as far as it shows.
function premultiplied(image: DecodedImage, channel: number): Float64Array {
  const values = new Float64Array(image.width * image.height);
  for (let i = 0; i < values.length; i += 1) {
    const alpha = image.rgba[i * 4 + 3] ?? 0;
    const value = image.rgba[i * 4 + channel] ?? 0;
    values[i] = channel === 3 ? alpha : (value * alpha) / 255;
  }
  return values;
}

function blockSsim(x: Float64Array, y: Float64Array, width: number, height: number): number[] {
  const blocks: number[] = [];
  for (let top = 0; top < height; top += BLOCK) {
    for (let left = 0; left < width; left += BLOCK) {
      const right = Math.min(left + BLOCK, width);
      const bottom = Math.min(top + BLOCK, height);
      const n = (right - left) * (bottom - top);
      let meanX = 0;
      let meanY = 0;
      for (let row = top; row < bottom; row += 1) {
        for (let col = left; col < right; col += 1) {
          meanX += x[row * width + col] ?? 0;
          meanY += y[row * width + col] ?? 0;
        }
      }
      meanX /= n;
      meanY /= n;
      let varX = 0;
      let varY = 0;
      let cov = 0;
      for (let row = top; row < bottom; row += 1) {
        for (let col = left; col < right; col += 1) {
          const dx = (x[row * width + col] ?? 0) - meanX;
          const dy = (y[row * width + col] ?? 0) - meanY;
          varX += dx * dx;
          varY += dy * dy;
          cov += dx * dy;
        }
      }
      varX /= n;
      varY /= n;
      cov /= n;
      blocks.push(
        ((2 * meanX * meanY + C1) * (2 * cov + C2)) /
          ((meanX * meanX + meanY * meanY + C1) * (varX + varY + C2)),
      );
    }
  }
  return blocks;
}
