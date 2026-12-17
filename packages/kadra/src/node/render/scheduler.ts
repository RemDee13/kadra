/**
 * Hands out frames to several tabs and gives back their results in order. A tab may run
 * at most `window` frames ahead of the oldest result not yet consumed, so a slow encoder
 * holds the tabs back instead of letting frames pile up in memory.
 */
export class FrameScheduler<T> {
  readonly #count: number;
  readonly #window: number;
  #next = 0;
  #consumed = 0;
  readonly #results = new Map<number, T>();
  #waiters: (() => void)[] = [];
  #error: unknown;
  #failed = false;

  constructor(count: number, window: number) {
    if (!Number.isInteger(window) || window < 1) {
      throw new RangeError(`window must be a positive integer, got ${String(window)}`);
    }
    this.#count = count;
    this.#window = window;
  }

  /** The position of the next frame to render, or `undefined` once all are handed out. */
  async take(): Promise<number | undefined> {
    for (;;) {
      if (this.#failed) throw this.#error;
      if (this.#next >= this.#count) return undefined;
      if (this.#next < this.#consumed + this.#window) {
        const position = this.#next;
        this.#next += 1;
        return position;
      }
      await this.#wait();
    }
  }

  put(position: number, result: T): void {
    if (this.#failed) return;
    this.#results.set(position, result);
    this.#wake();
  }

  /** The results in order of position, each once. */
  async *ordered(): AsyncGenerator<T> {
    while (this.#consumed < this.#count) {
      if (this.#failed) throw this.#error;
      const result = this.#results.get(this.#consumed);
      if (result === undefined && !this.#results.has(this.#consumed)) {
        await this.#wait();
        continue;
      }
      this.#results.delete(this.#consumed);
      this.#consumed += 1;
      this.#wake();
      yield result as T;
    }
  }

  /** Stops everything: waiting and later calls throw `error`. */
  fail(error: unknown): void {
    if (this.#failed) return;
    this.#failed = true;
    this.#error = error;
    this.#results.clear();
    this.#wake();
  }

  #wait(): Promise<void> {
    return new Promise((resolve) => {
      this.#waiters.push(resolve);
    });
  }

  #wake(): void {
    const waiters = this.#waiters;
    this.#waiters = [];
    for (const resolve of waiters) resolve();
  }
}
