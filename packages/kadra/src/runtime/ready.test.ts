import { describe, expect, it } from 'vitest';
import { HoldRegistry } from './holds.ts';
import {
  DEFAULT_HOLD_TIMEOUT_MS,
  HoldTimeoutError,
  waitUntilReady,
  type ReadinessEnvironment,
} from './ready.ts';

interface PageOptions {
  images?: [src: string, decodes: boolean][];
  onPaint?: (paint: number) => void;
}

/** A page that logs every step; its clock moves only when the rule waits on a delay. */
function fakePage({ images = [], onPaint }: PageOptions = {}) {
  const clock = { now: 0 };
  const holds = new HoldRegistry(() => clock.now);
  const log: string[] = [];
  let paints = 0;
  const env: ReadinessEnvironment = {
    holds,
    fontsReady: () => {
      log.push('fonts');
      return Promise.resolve();
    },
    images: () => {
      log.push('images');
      return images.map(([src, decodes]) => ({
        src,
        decode: () => {
          log.push(`decode ${src}`);
          return decodes ? Promise.resolve() : Promise.reject(new Error('EncodingError'));
        },
      }));
    },
    nextPaint: () => {
      paints += 1;
      log.push('paint');
      onPaint?.(paints);
      return Promise.resolve();
    },
    delay: (ms) => {
      clock.now += ms;
      log.push(`delay ${String(ms)}`);
      return Promise.resolve();
    },
  };
  return { env, holds, log, clock };
}

describe('waitUntilReady', () => {
  it('checks fonts, then images, then waits for two paints', async () => {
    const page = fakePage({
      images: [
        ['a.png', true],
        ['b.png', true],
      ],
    });
    await waitUntilReady(page.env);
    expect(page.log).toEqual(['fonts', 'images', 'decode a.png', 'decode b.png', 'paint', 'paint']);
  });

  it('waits until every hold is released', async () => {
    const page = fakePage();
    const id = page.holds.add('Loading clip.mp4');
    let ready = false;
    const timeoutNeverFires = { ...page.env, delay: () => new Promise<void>(() => undefined) };
    const waiting = waitUntilReady(timeoutNeverFires).then(() => {
      ready = true;
    });
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(ready).toBe(false);
    expect(page.log).toEqual([]);
    page.holds.remove(id);
    await waiting;
    expect(ready).toBe(true);
    expect(page.log).toEqual(['fonts', 'images', 'paint', 'paint']);
  });

  it('fails when a hold outlasts the timeout, naming every hold', async () => {
    const page = fakePage();
    page.holds.add('Loading LUT warm.cube');
    page.clock.now = 400;
    page.holds.add('Loading fonts');
    const error = await waitUntilReady(page.env, { holdTimeoutMs: 1000 }).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(HoldTimeoutError);
    expect(error).toMatchObject({
      message:
        'Frame not ready after 1000 ms, still held by "Loading LUT warm.cube" (1.0 s), ' +
        '"Loading fonts" (0.6 s)',
      holds: [
        { label: 'Loading LUT warm.cube', since: 0 },
        { label: 'Loading fonts', since: 400 },
      ],
    });
  });

  it('gives a hold 30 seconds by default', async () => {
    const page = fakePage();
    page.holds.add('slow');
    await expect(waitUntilReady(page.env)).rejects.toThrow(HoldTimeoutError);
    expect(DEFAULT_HOLD_TIMEOUT_MS).toBe(30_000);
    expect(page.clock.now).toBe(DEFAULT_HOLD_TIMEOUT_MS);
  });

  it('waits without a timer when the timeout is infinite', async () => {
    const page = fakePage();
    const id = page.holds.add('forever');
    setTimeout(() => {
      page.holds.remove(id);
    }, 0);
    await waitUntilReady(page.env, { holdTimeoutMs: Number.POSITIVE_INFINITY });
    expect(page.log).toEqual(['fonts', 'images', 'paint', 'paint']);
  });

  it('starts over when a hold appears while waiting for the paints', async () => {
    let late: number | undefined;
    const page = fakePage({
      onPaint: (paint) => {
        if (paint === 2) late = page.holds.add('Mounted late');
      },
    });
    setTimeout(() => {
      if (late !== undefined) page.holds.remove(late);
    }, 0);
    await waitUntilReady(page.env, { holdTimeoutMs: Number.POSITIVE_INFINITY });
    expect(page.log).toEqual([
      'fonts',
      'images',
      'paint',
      'paint',
      'fonts',
      'images',
      'paint',
      'paint',
    ]);
  });

  it('fails when an image cannot be decoded, naming it', async () => {
    const page = fakePage({
      images: [
        ['logo.png', true],
        ['bad.png', false],
      ],
    });
    await expect(waitUntilReady(page.env)).rejects.toThrow(
      'Image bad.png failed to load or decode',
    );
  });

  it.each([0, -1, Number.NaN])('rejects a hold timeout of %s', async (holdTimeoutMs) => {
    await expect(waitUntilReady(fakePage().env, { holdTimeoutMs })).rejects.toThrow(RangeError);
  });
});
