import { describe, expect, it } from 'vitest';
import { captionAt, parseCaptions, wordAt } from './captions.ts';

const SRT = `\uFEFF1
00:00:01,000 --> 00:00:02,500
<i>Hello</i> there,
general &amp; friends

2
00:00:03,000 --> 00:00:04,250
Second line
`;

const VTT = `WEBVTT - talk

NOTE written by hand

intro
00:01.000 --> 00:02.000 align:start position:10%
<v Anna>Never <00:01.400>drink <00:01.700>liquid

00:00:03.000 --> 00:00:04.000
Plain
`;

describe('parseCaptions', () => {
  it('reads SubRip as plain text with times in seconds', () => {
    expect(parseCaptions(SRT.replace(/\n/g, '\r\n'))).toEqual([
      { start: 1, end: 2.5, text: 'Hello there,\ngeneral & friends' },
      { start: 3, end: 4.25, text: 'Second line' },
    ]);
  });

  it('reads WebVTT, its timestamps inside a cue as timed words', () => {
    expect(parseCaptions(VTT)).toEqual([
      {
        start: 1,
        end: 2,
        text: 'Never drink liquid',
        words: [
          { start: 1, end: 1.4, text: 'Never' },
          { start: 1.4, end: 1.7, text: 'drink' },
          { start: 1.7, end: 2, text: 'liquid' },
        ],
      },
      { start: 3, end: 4, text: 'Plain' },
    ]);
  });

  it('puts captions in time order', () => {
    const swapped = SRT.split('\n\n').reverse().join('\n\n');
    expect(parseCaptions(swapped).map((caption) => caption.start)).toEqual([1, 3]);
  });

  it('names the caption whose times it cannot read', () => {
    expect(() => parseCaptions('1\n00:00:01,000 --> soon\nHi\n')).toThrow(
      'Caption 1: cannot read the times in "00:00:01,000 --> soon"',
    );
    expect(() => parseCaptions('1\n00:00:02,000 --> 00:00:01,000\nHi\n')).toThrow(
      'Caption 1: it ends before it starts',
    );
    expect(parseCaptions('')).toEqual([]);
  });
});

describe('captionAt and wordAt', () => {
  const captions = parseCaptions(VTT);

  it('finds the caption from its first frame until its end', () => {
    expect(captionAt(captions, 30 / 30)?.text).toBe('Never drink liquid');
    expect(captionAt(captions, 59 / 30)?.text).toBe('Never drink liquid');
    expect(captionAt(captions, 60 / 30)).toBeUndefined();
    expect(captionAt(captions, 0)).toBeUndefined();
  });

  it('finds the word being spoken', () => {
    const [first] = captions;
    if (!first) throw new Error('no caption');
    expect(wordAt(first, 1)).toBe(0);
    expect(wordAt(first, 42 / 30)).toBe(1);
    expect(wordAt(first, 1.9)).toBe(2);
    expect(wordAt({ start: 0, end: 1, text: 'x' }, 0.5)).toBeUndefined();
  });
});
