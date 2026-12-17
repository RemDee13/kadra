export interface ActiveHold {
  readonly label: string;
  /** When the hold started, on the registry's clock. */
  readonly since: number;
}

/** Everything that keeps the current frame from being captured. */
export class HoldRegistry {
  readonly now: () => number;
  #nextId = 1;
  readonly #holds = new Map<number, ActiveHold>();
  #waiters: (() => void)[] = [];

  constructor(now: () => number = () => performance.now()) {
    this.now = now;
  }

  get size(): number {
    return this.#holds.size;
  }

  add(label: string): number {
    const id = this.#nextId;
    this.#nextId += 1;
    this.#holds.set(id, { label, since: this.now() });
    return id;
  }

  remove(id: number): void {
    if (!this.#holds.delete(id) || this.#holds.size > 0) return;
    const waiters = this.#waiters;
    this.#waiters = [];
    for (const resolve of waiters) resolve();
  }

  list(): ActiveHold[] {
    return [...this.#holds.values()];
  }

  oldest(): ActiveHold | undefined {
    let oldest: ActiveHold | undefined;
    for (const hold of this.#holds.values()) {
      if (!oldest || hold.since < oldest.since) oldest = hold;
    }
    return oldest;
  }

  whenEmpty(): Promise<void> {
    if (this.#holds.size === 0) return Promise.resolve();
    return new Promise((resolve) => {
      this.#waiters.push(resolve);
    });
  }
}
