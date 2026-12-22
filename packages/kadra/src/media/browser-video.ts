import { isPlayableSpeed } from '../preview/playback.ts';

// A paused video further off than this from the time asked for is moved there.
const EXACT_S = 0.0005;
// A playing video may be this far off before it is moved: a move stalls the picture.
export const LIVE_DRIFT_S = 0.2;
// Seeking to the very end shows no frame in some browsers; the last one is just before.
const END_MARGIN_S = 0.001;

const ERRORS: Readonly<Record<number, string>> = {
  1: 'loading was stopped',
  2: 'a network error stopped the download',
  3: 'the browser could not decode it',
  4: 'the browser cannot play this format',
};

/**
 * A video file played by the browser, out of the page, for `<Video>` to draw from. A
 * paused video shows the exact time asked for; a playing one runs on its own.
 */
export class BrowserVideo {
  readonly element: HTMLVideoElement;
  /** The absolute URL of the file. */
  readonly src: string;

  constructor(src: string) {
    this.src = src;
    const element = document.createElement('video');
    // The sound plays apart, through the same path as <Audio>.
    element.muted = true;
    element.playsInline = true;
    element.preload = 'auto';
    // The render keeps the pitch at other speeds, and so does the sound of playback.
    element.preservesPitch = true;
    element.src = src;
    this.element = element;
  }

  /**
   * Resolves once the video shows `time` seconds of the source: exactly when paused, about
   * there when `live`, where it plays on at `speed`.
   */
  async settle(time: number, speed: number, live: boolean): Promise<void> {
    const video = this.element;
    await this.#until(() => video.readyState >= HTMLMediaElement.HAVE_METADATA);
    const end = Number.isFinite(video.duration) ? video.duration : Number.POSITIVE_INFINITY;
    const target = Math.max(0, Math.min(time, end - END_MARGIN_S));
    if (live) {
      if (isPlayableSpeed(speed)) video.playbackRate = speed;
      if (Math.abs(video.currentTime - target) > LIVE_DRIFT_S) await this.#seek(target);
      if (video.paused && target < end - END_MARGIN_S) {
        void video.play().catch(() => undefined);
      }
    } else {
      if (!video.paused) video.pause();
      if (Math.abs(video.currentTime - target) > EXACT_S) await this.#seek(target);
    }
    await this.#until(() => video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA);
  }

  dispose(): void {
    const video = this.element;
    video.pause();
    video.removeAttribute('src');
    video.load();
  }

  async #seek(time: number): Promise<void> {
    const seeked = this.#next(['seeked']);
    this.element.currentTime = time;
    await seeked;
  }

  /** Resolves once `ready()` holds, checking after each event that could change it. */
  async #until(ready: () => boolean): Promise<void> {
    for (;;) {
      this.#throwIfFailed();
      if (ready()) return;
      await this.#next(['loadedmetadata', 'loadeddata', 'canplay', 'seeked']);
    }
  }

  /** Resolves on the next of `types`, and rejects on an error first. */
  #next(types: readonly string[]): Promise<void> {
    const video = this.element;
    return new Promise((resolve, reject) => {
      const done = new AbortController();
      const options = { signal: done.signal };
      for (const type of types) {
        video.addEventListener(
          type,
          () => {
            done.abort();
            resolve();
          },
          options,
        );
      }
      video.addEventListener(
        'error',
        () => {
          done.abort();
          reject(this.#failure());
        },
        options,
      );
    });
  }

  #throwIfFailed(): void {
    if (this.element.error) throw this.#failure();
  }

  #failure(): Error {
    const error = this.element.error;
    const reason = error ? (ERRORS[error.code] ?? error.message) : 'it failed to load';
    return new Error(
      `Video ${this.src}: ${reason}. Play a format the browser knows, such as H.264 or VP9, ` +
        `or get the frames from the server with media: 'server'`,
    );
  }
}
