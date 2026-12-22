import { describe, expect, it } from 'vitest';
import { sitePath } from './site-path.ts';

describe('sitePath', () => {
  const page = 'https://studio.example/projects/7/kadra/index.html?x=1';

  it('names a file of the site by its path below the page', () => {
    expect(sitePath('./@assets/media/clip%201.mp4', page)).toBe('@assets/media/clip%201.mp4');
    expect(sitePath('https://studio.example/projects/7/kadra/assets/a.mp4', page)).toBe(
      'assets/a.mp4',
    );
    expect(sitePath('assets/a.mp4?v=2', page)).toBe('assets/a.mp4');
  });

  it('keeps any other URL whole', () => {
    expect(sitePath('https://cdn.example/a.mp4', page)).toBe('https://cdn.example/a.mp4');
    expect(sitePath('/projects/7/other/a.mp4', page)).toBe(
      'https://studio.example/projects/7/other/a.mp4',
    );
    expect(sitePath('../a.mp4', page)).toBe('https://studio.example/projects/7/a.mp4');
  });
});
