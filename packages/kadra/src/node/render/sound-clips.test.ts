import { describe, expect, it } from 'vitest';
import type { FrameSound } from './site-page.ts';
import { clipGains, soundClips, tempoFilters } from './sound-clips.ts';

const sound = (id: string, sourceTime: number, volume = 1, speed = 1): FrameSound => ({
  id,
  src: `http://127.0.0.1/t/${id}.wav`,
  sourceTime,
  speed,
  volume,
});

describe('soundClips', () => {
  it('joins consecutive frames of a sound into one clip', () => {
    const clips = soundClips(
      [[sound('a', 1)], [sound('a', 1.1, 0.5)], [sound('a', 1.2, 0.25)]],
      10,
    );
    expect(clips).toEqual([
      {
        src: 'http://127.0.0.1/t/a.wav',
        start: 0,
        sourceTime: 1,
        speed: 1,
        volumes: [1, 0.5, 0.25],
      },
    ]);
  });

  it('starts a new clip after a jump, a speed change or a silent frame', () => {
    const clips = soundClips(
      [[sound('a', 0)], [sound('a', 5)], [sound('a', 5.2, 1, 2)], [], [sound('a', 5.6, 1, 2)]],
      10,
    );
    expect(
      clips.map(({ start, sourceTime, volumes }) => [start, sourceTime, volumes.length]),
    ).toEqual([
      [0, 0, 1],
      [1, 5, 1],
      [2, 5.2, 1],
      [4, 5.6, 1],
    ]);
  });

  it('keeps sounds apart by id', () => {
    const clips = soundClips(
      [
        [sound('a', 0), sound('b', 3)],
        [sound('b', 3.1), sound('a', 0.1)],
      ],
      10,
    );
    expect(clips.map(({ src, volumes }) => [src.slice(-5), volumes.length])).toEqual([
      ['a.wav', 2],
      ['b.wav', 2],
    ]);
  });
});

describe('clipGains', () => {
  it('ramps between frame volumes and holds the last one', () => {
    const gains = clipGains(
      { src: '', start: 1, sourceTime: 0, speed: 1, volumes: [0, 1, 1] },
      10,
      100,
    );
    expect(gains.length).toBe(30);
    expect(gains[0]).toBe(0);
    expect(gains[5]).toBeCloseTo(0.5);
    expect(gains[10]).toBe(1);
    expect(gains[29]).toBe(1);
  });
});

describe('tempoFilters', () => {
  it('needs no filter at normal speed and chains filters beyond one filter range', () => {
    expect(tempoFilters(1)).toEqual([]);
    expect(tempoFilters(2)).toEqual(['atempo=2']);
    expect(tempoFilters(0.25)).toEqual(['atempo=0.5', 'atempo=0.5']);
    expect(tempoFilters(400)).toEqual(['atempo=100', 'atempo=4']);
  });
});
