import { describe, expect, it } from 'vitest';
import { HoldRegistry } from './holds.ts';

describe('HoldRegistry', () => {
  it('tracks holds with their labels and start times', () => {
    let now = 100;
    const holds = new HoldRegistry(() => now);
    const font = holds.add('font');
    now = 150;
    holds.add('image');
    expect(holds.size).toBe(2);
    expect(holds.list()).toEqual([
      { label: 'font', since: 100 },
      { label: 'image', since: 150 },
    ]);
    expect(holds.oldest()).toEqual({ label: 'font', since: 100 });
    holds.remove(font);
    expect(holds.oldest()).toEqual({ label: 'image', since: 150 });
  });

  it('gives each hold its own id, even with the same label', () => {
    const holds = new HoldRegistry(() => 0);
    const a = holds.add('same');
    const b = holds.add('same');
    expect(a).not.toBe(b);
    holds.remove(a);
    expect(holds.size).toBe(1);
  });

  it('ignores removing an unknown or already removed hold', () => {
    const holds = new HoldRegistry(() => 0);
    const id = holds.add('a');
    holds.remove(id);
    holds.remove(id);
    holds.remove(999);
    expect(holds.size).toBe(0);
  });

  it('resolves whenEmpty once the last hold is removed', async () => {
    const holds = new HoldRegistry(() => 0);
    await holds.whenEmpty();
    const a = holds.add('a');
    const b = holds.add('b');
    let empty = false;
    const waiting = holds.whenEmpty().then(() => {
      empty = true;
    });
    holds.remove(a);
    await Promise.resolve();
    expect(empty).toBe(false);
    holds.remove(b);
    await waiting;
    expect(empty).toBe(true);
  });
});
