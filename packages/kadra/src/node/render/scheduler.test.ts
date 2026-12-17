import { describe, expect, it } from 'vitest';
import { FrameScheduler } from './scheduler.ts';

const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

describe('FrameScheduler', () => {
  it('gives results in order whatever order they come in', async () => {
    const scheduler = new FrameScheduler<string>(5, 10);
    const taken: number[] = [];
    for (let position = await scheduler.take(); position !== undefined;) {
      taken.push(position);
      position = await scheduler.take();
    }
    expect(taken).toEqual([0, 1, 2, 3, 4]);
    for (const position of [3, 1, 4, 0, 2]) scheduler.put(position, `f${String(position)}`);
    const out: string[] = [];
    for await (const result of scheduler.ordered()) out.push(result);
    expect(out).toEqual(['f0', 'f1', 'f2', 'f3', 'f4']);
  });

  it('holds tabs back while the oldest result is missing', async () => {
    const scheduler = new FrameScheduler<number>(10, 2);
    expect(await scheduler.take()).toBe(0);
    expect(await scheduler.take()).toBe(1);
    let third: number | undefined;
    const waiting = scheduler.take().then((position) => {
      third = position;
    });
    scheduler.put(1, 1);
    await tick();
    expect(third).toBeUndefined();
    const ordered = scheduler.ordered();
    scheduler.put(0, 0);
    expect((await ordered.next()).value).toBe(0);
    await waiting;
    expect(third).toBe(2);
  });

  it('wakes everyone with the error when it fails', async () => {
    const scheduler = new FrameScheduler<number>(10, 1);
    await scheduler.take();
    const taker = scheduler.take();
    const reader = scheduler.ordered().next();
    scheduler.fail(new Error('frame 3 broke'));
    await expect(taker).rejects.toThrow('frame 3 broke');
    await expect(reader).rejects.toThrow('frame 3 broke');
  });
});
