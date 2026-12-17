import { createContext } from 'react';

/** A sound playing during the current frame, as `<Audio>` and `<Video>` report it. */
export interface SoundEntry {
  /** Stable while the same element stays in the same place of the tree. */
  readonly id: string;
  /** Absolute URL of the file. */
  readonly src: string;
  /** Where in the source this frame starts, in seconds. */
  readonly sourceTime: number;
  readonly speed: number;
  /** Linear gain for this frame: 1 keeps the level. */
  readonly volume: number;
}

/** The sounds of the frame on screen; the render reads it once the frame is ready. */
export class SoundRegistry {
  readonly #entries = new Map<string, SoundEntry>();

  set(entry: SoundEntry): void {
    this.#entries.set(entry.id, entry);
  }

  delete(id: string): void {
    this.#entries.delete(id);
  }

  list(): SoundEntry[] {
    return [...this.#entries.values()];
  }
}

export const SoundContext = createContext<SoundRegistry | null>(null);
