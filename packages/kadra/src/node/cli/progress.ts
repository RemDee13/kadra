import type { RenderProgress } from '../render-video.ts';

export interface Terminal {
  write(text: string): unknown;
  /** A terminal can redraw one line; a log file gets a line now and then. */
  readonly isTTY?: boolean | undefined;
}

const REDRAW_MS = 100;

/** Shows the progress of a render on one line, or as occasional lines in a log. */
export class ProgressLine {
  readonly #terminal: Terminal;
  readonly #label: string;
  readonly #now: () => number;
  #started: number | undefined;
  #lastDrawn = -Infinity;
  #lastTenth = -1;
  #drawn = false;

  constructor(terminal: Terminal, label: string, now: () => number = () => performance.now()) {
    this.#terminal = terminal;
    this.#label = label;
    this.#now = now;
  }

  update(progress: RenderProgress): void {
    const now = this.#now();
    this.#started ??= now;
    if (progress.stage === 'done') return;
    const text = describe(this.#label, progress, now - this.#started);
    if (this.#terminal.isTTY === true) {
      if (progress.stage === 'frames' && now - this.#lastDrawn < REDRAW_MS) return;
      this.#lastDrawn = now;
      this.#terminal.write(`\r\x1b[2K${text}`);
      this.#drawn = true;
      return;
    }
    const tenth =
      progress.stage === 'audio'
        ? 11
        : Math.floor((progress.encodedFrames / progress.totalFrames) * 10);
    if (tenth === this.#lastTenth) return;
    this.#lastTenth = tenth;
    this.#terminal.write(`${text}\n`);
  }

  /** Ends the line, so later output starts on a line of its own. */
  finish(): void {
    if (this.#drawn) this.#terminal.write('\r\x1b[2K');
    this.#drawn = false;
  }
}

export function describe(label: string, progress: RenderProgress, elapsedMs: number): string {
  if (progress.stage === 'audio') return `${label}: mixing the sound`;
  const { encodedFrames, totalFrames } = progress;
  const percent = Math.floor((encodedFrames / totalFrames) * 100);
  let text = `${label}: ${String(encodedFrames)}/${String(totalFrames)} frames (${String(percent)}%)`;
  if (encodedFrames > 0 && elapsedMs > 0) {
    const fps = encodedFrames / (elapsedMs / 1000);
    const left = Math.ceil((totalFrames - encodedFrames) / fps);
    text += `, ${fps.toFixed(1)} fps, ${duration(left)} left`;
  }
  return text;
}

export function duration(seconds: number): string {
  if (seconds < 60) return `${String(seconds)} s`;
  const minutes = Math.floor(seconds / 60);
  return `${String(minutes)} min ${String(seconds % 60).padStart(2, '0')} s`;
}
