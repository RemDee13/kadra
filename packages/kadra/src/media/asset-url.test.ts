import { describe, expect, it } from 'vitest';
import { assetUrl } from './asset-url.ts';

describe('assetUrl', () => {
  it('encodes every part of the path', () => {
    expect(assetUrl('footage', 'day 1/клип #2.mp4')).toBe(
      './@assets/footage/day%201/%D0%BA%D0%BB%D0%B8%D0%BF%20%232.mp4',
    );
  });

  it('refuses root names and paths that leave the root', () => {
    expect(() => assetUrl('my files', 'a.png')).toThrow(
      'assetUrl: root "my files" may only use letters, digits, "-" and "_"',
    );
    for (const path of ['../a.png', '/a.png', 'a//b.png', 'a/./b.png', '']) {
      expect(() => assetUrl('media', path)).toThrow(`assetUrl: path "${path}" must be relative`);
    }
  });
});
