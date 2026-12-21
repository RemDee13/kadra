// Playback timing for the preview, apart from the page so it can be tested on its own.
// Times are milliseconds on the page's clock, as performance.now() gives them.

export type PlaybackStep = { draw: number } | { wait: number } | { end: number };

export interface PlaybackOptions {
  fps: number;
  /** Frames in the composition. */
  total: number;
  /**
   * Draw every frame, slower than real time if drawing takes longer than a frame. Otherwise
   * playback keeps to real time and skips the frames it has no time for.
   */
  everyFrame: boolean;
  /** Start again from the first frame after the last one. */
  loop: boolean;
}

/** Which frame to draw when, from a frame and the time playback reached it. */
export class Playback {
  readonly options: PlaybackOptions;
  #startFrame: number;
  #startTime: number;
  #last: number | undefined;

  constructor(options: PlaybackOptions, frame: number, now: number) {
    this.options = options;
    // Play at the end starts over, as in a video player.
    this.#startFrame = frame >= options.total - 1 ? 0 : Math.max(0, frame);
    this.#startTime = now;
  }

  /** The next thing to do at `now`: draw a frame, wait, or stop on the last frame. */
  next(now: number): PlaybackStep {
    const { fps, total, everyFrame, loop } = this.options;
    const frameMs = 1000 / fps;
    let frame = everyFrame
      ? (this.#last ?? this.#startFrame - 1) + 1
      : this.#startFrame + Math.floor(((now - this.#startTime) / 1000) * fps + 1e-9);
    if (frame >= total) {
      if (!loop) return { end: total - 1 };
      this.seek(0, now);
      frame = 0;
    }
    const due = this.#startTime + (frame - this.#startFrame) * frameMs;
    if (everyFrame) {
      if (now < due) return { wait: due - now };
      // Behind after a slow frame: the next ones keep their spacing from now on.
      if (now - due > frameMs) {
        this.#startFrame = frame;
        this.#startTime = now;
      }
      return { draw: frame };
    }
    if (this.#last !== undefined && frame <= this.#last) {
      return { wait: Math.max(1, due + frameMs - now) };
    }
    return { draw: frame };
  }

  /** Records that `frame` is on screen. */
  drawn(frame: number): void {
    this.#last = frame;
  }

  /** Goes on playing from `frame`. */
  seek(frame: number, now: number): void {
    this.#startFrame = frame;
    this.#startTime = now;
    this.#last = undefined;
  }

  /** Where playback is at `now`, in seconds from the composition's start. */
  position(now: number): number {
    return this.#startFrame / this.options.fps + (now - this.#startTime) / 1000;
  }
}

/** Frames drawn per second over the last second. */
export class FrameRate {
  readonly #times: number[] = [];

  add(now: number): void {
    this.#times.push(now);
    while (this.#times.length > 0 && (this.#times[0] ?? now) <= now - 1000) this.#times.shift();
  }

  get value(): number {
    return this.#times.length;
  }

  clear(): void {
    this.#times.length = 0;
  }
}

/** A sound as the render page reports it for a frame. */
export interface FrameSound {
  readonly sourceTime: number;
  readonly speed: number;
}

/**
 * Where in its source a sound of `frame` is at `position` seconds of playback: the frame
 * on screen may be older than the time playback is at.
 */
export function soundTime(sound: FrameSound, frame: number, fps: number, position: number): number {
  return sound.sourceTime + (position - frame / fps) * sound.speed;
}

// A sound further off than this from where it should be is moved; closer, a move would
// be heard more than the offset.
export const SOUND_DRIFT_S = 0.08;

export function needsSeek(current: number, wanted: number): boolean {
  return Math.abs(current - wanted) > SOUND_DRIFT_S;
}

// The playback rates browsers play audio at; the render takes any speed.
const MIN_RATE = 0.0625;
const MAX_RATE = 16;

export function isPlayableSpeed(speed: number): boolean {
  return speed >= MIN_RATE && speed <= MAX_RATE;
}
