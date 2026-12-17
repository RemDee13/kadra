import { describe, expect, it } from 'vitest';
import { defaultConcurrency, parseVmStat } from './concurrency.ts';

const GB = 1024 ** 3;

describe('defaultConcurrency', () => {
  it('takes half the cores when memory allows', () => {
    expect(defaultConcurrency(8, 16 * GB)).toBe(4);
    expect(defaultConcurrency(64, 256 * GB)).toBe(8);
  });

  it('opens fewer tabs when memory is short, but always one', () => {
    expect(defaultConcurrency(8, 0.7 * GB)).toBe(2);
    expect(defaultConcurrency(8, 100 * 1024 ** 2)).toBe(1);
    expect(defaultConcurrency(1, 16 * GB)).toBe(1);
  });
});

describe('parseVmStat', () => {
  it('counts free, inactive, speculative and purgeable pages', () => {
    const text = [
      'Mach Virtual Memory Statistics: (page size of 16384 bytes)',
      'Pages free:                                     4245.',
      'Pages active:                                  70633.',
      'Pages inactive:                                66048.',
      'Pages speculative:                              3804.',
      'Pages purgeable:                                   4.',
    ].join('\n');
    expect(parseVmStat(text)).toBe((4245 + 66048 + 3804 + 4) * 16384);
    expect(parseVmStat('nothing')).toBeUndefined();
  });
});
