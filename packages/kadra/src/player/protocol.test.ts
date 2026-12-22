import { describe, expect, it } from 'vitest';
import { isConnect, readCommand, readEvent } from './protocol.ts';

const settings = { media: 'browser', loop: false, everyFrame: false, volume: 0.5, muted: false };

describe('readCommand', () => {
  it('reads the commands a player sends', () => {
    expect(readCommand({ type: 'open', composition: 'a', props: { x: 1 }, frame: 3 })).toEqual({
      type: 'open',
      composition: 'a',
      props: { x: 1 },
      frame: 3,
    });
    expect(readCommand({ type: 'seek', frame: 0 })).toEqual({ type: 'seek', frame: 0 });
    expect(readCommand({ type: 'play', extra: true })).toEqual({ type: 'play' });
    expect(readCommand({ type: 'settings', settings })).toEqual({ type: 'settings', settings });
  });

  it('drops anything else', () => {
    for (const data of [
      null,
      'play',
      [],
      { type: 'open', composition: 'a', props: [], frame: 0 },
      { type: 'seek', frame: -1 },
      { type: 'seek', frame: 1.5 },
      { type: 'props', props: null },
      { type: 'settings', settings: { ...settings, media: 'disk' } },
      { type: 'settings', settings: { ...settings, volume: Number.NaN } },
      { type: 'settings', settings: { ...settings, volume: -1 } },
      { type: 'render' },
    ]) {
      expect(readCommand(data), JSON.stringify(data)).toBeUndefined();
    }
  });
});

describe('readEvent', () => {
  it('reads the events a page sends', () => {
    expect(
      readEvent({ type: 'ready', protocol: 1, compositions: [{ id: 'a', defaultProps: {} }] }),
    ).toEqual({ type: 'ready', protocol: 1, compositions: [{ id: 'a', defaultProps: {} }] });
    const metadata = { width: 640, height: 360, fps: 30, durationInFrames: 90 };
    expect(readEvent({ type: 'metadata', metadata })).toEqual({ type: 'metadata', metadata });
    expect(readEvent({ type: 'error', message: null, fatal: false })).toEqual({
      type: 'error',
      message: null,
      fatal: false,
    });
  });

  it('drops anything else', () => {
    for (const data of [
      { type: 'ready', protocol: 1, compositions: [{ name: 'a' }] },
      { type: 'metadata', metadata: { width: 0, height: 1, fps: 1, durationInFrames: 1 } },
      { type: 'frame', frame: '3' },
      { type: 'playing', playing: 1 },
      { type: 'error', message: 3, fatal: true },
      { kadra: 'player', protocol: 1 },
    ]) {
      expect(readEvent(data), JSON.stringify(data)).toBeUndefined();
    }
  });
});

describe('isConnect', () => {
  it('knows the connect message of any protocol', () => {
    expect(isConnect({ kadra: 'player', protocol: 2 })).toBe(true);
    expect(isConnect({ kadra: 'preview', protocol: 1 })).toBe(false);
    expect(isConnect({ kadra: 'player' })).toBe(false);
  });
});
