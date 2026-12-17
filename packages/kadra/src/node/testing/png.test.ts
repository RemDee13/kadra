import { crc32, deflateSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { decodePng, pixelAt } from './png.ts';

function chunk(type: string, body: Buffer): Buffer {
  const head = Buffer.alloc(8);
  head.writeUInt32BE(body.length, 0);
  head.write(type, 4, 'latin1');
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([head.subarray(4), body])), 0);
  return Buffer.concat([head, body, crc]);
}

/** A PNG whose rows use the given filters, so each one gets undone by the decoder. */
function encode(width: number, channels: 3 | 4, rows: number[][], filters: number[]): Buffer {
  const stride = width * channels;
  const raw: number[] = [];
  rows.forEach((row, y) => {
    const filter = filters[y] ?? 0;
    raw.push(filter);
    for (let x = 0; x < stride; x += 1) {
      const left = x >= channels ? (row[x - channels] ?? 0) : 0;
      const up = y > 0 ? (rows[y - 1]?.[x] ?? 0) : 0;
      const upLeft = x >= channels && y > 0 ? (rows[y - 1]?.[x - channels] ?? 0) : 0;
      const p = left + up - upLeft;
      const paeth =
        Math.abs(p - left) <= Math.abs(p - up) && Math.abs(p - left) <= Math.abs(p - upLeft)
          ? left
          : Math.abs(p - up) <= Math.abs(p - upLeft)
            ? up
            : upLeft;
      const prediction = [0, left, up, Math.floor((left + up) / 2), paeth][filter] ?? 0;
      raw.push(((row[x] ?? 0) - prediction) & 0xff);
    }
  });
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(rows.length, 4);
  header.set([8, channels === 4 ? 6 : 2, 0, 0, 0], 8);
  const compressed = deflateSync(Buffer.from(raw));
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', header),
    // Split the data in two chunks, as encoders do for large images.
    chunk('IDAT', compressed.subarray(0, 5)),
    chunk('IDAT', compressed.subarray(5)),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

const ROWS = [
  [10, 20, 30, 255, 200, 100, 50, 128],
  [40, 50, 60, 0, 90, 180, 250, 255],
  [70, 80, 90, 10, 5, 15, 25, 35],
  [255, 0, 255, 255, 0, 255, 0, 64],
  [1, 2, 3, 4, 250, 251, 252, 253],
];

describe('decodePng', () => {
  it('undoes every row filter of an RGBA image', () => {
    const image = decodePng(encode(2, 4, ROWS, [0, 1, 2, 3, 4]));
    expect(image.width).toBe(2);
    expect(image.height).toBe(5);
    expect(Array.from(image.rgba)).toEqual(ROWS.flat());
    expect(pixelAt(image, 1, 3)).toEqual([0, 255, 0, 64]);
  });

  it('adds opaque alpha to an RGB image', () => {
    const image = decodePng(
      encode(
        1,
        3,
        [
          [1, 2, 3],
          [4, 5, 6],
        ],
        [4, 3],
      ),
    );
    expect(Array.from(image.rgba)).toEqual([1, 2, 3, 255, 4, 5, 6, 255]);
  });

  it('rejects data that is not a PNG', () => {
    expect(() => decodePng(Buffer.from('GIF89a'))).toThrow('Not a PNG file');
  });
});
