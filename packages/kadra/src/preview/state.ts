// The preview page's logic that does not touch the page, so it can be tested on its own.

/** The nearest frame of a composition `total` frames long. */
export function clampFrame(frame: number, total: number): number {
  if (!Number.isFinite(frame) || total <= 0) return 0;
  return Math.min(Math.max(0, Math.round(frame)), total - 1);
}

/** The start time of a frame, as `m:ss.mmm`, or `h:mm:ss.mmm` past an hour. */
export function timecode(frame: number, fps: number): string {
  const totalMs = Math.round((frame / fps) * 1000);
  const ms = totalMs % 1000;
  const totalSeconds = Math.floor(totalMs / 1000);
  const seconds = totalSeconds % 60;
  const minutes = Math.floor(totalSeconds / 60) % 60;
  const hours = Math.floor(totalSeconds / 3600);
  const rest = `${String(seconds).padStart(2, '0')}.${String(ms).padStart(3, '0')}`;
  return hours > 0
    ? `${String(hours)}:${String(minutes).padStart(2, '0')}:${rest}`
    : `${String(minutes)}:${rest}`;
}

export type ParsedProps =
  { ok: true; props: Record<string, unknown> } | { ok: false; error: string };

/** Props as typed in the editor: a JSON object. */
export function parseProps(text: string): ParsedProps {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : String(error) };
  }
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return { ok: false, error: 'Props must be a JSON object, like {"title": "Hello"}' };
  }
  return { ok: true, props: value as Record<string, unknown> };
}

/** The scale that fits a frame into a box, never above full size. */
export function fitScale(
  width: number,
  height: number,
  boxWidth: number,
  boxHeight: number,
): number {
  if (width <= 0 || height <= 0 || boxWidth <= 0 || boxHeight <= 0) return 1;
  return Math.min(1, boxWidth / width, boxHeight / height);
}

export type FrameMove = { by: number } | { to: 'first' | 'last' };

/** What a key does to the frame: arrows step one frame, or one second with Shift. */
export function frameMove(key: string, shiftKey: boolean, fps: number): FrameMove | undefined {
  const step = shiftKey ? Math.max(1, Math.round(fps)) : 1;
  switch (key) {
    case 'ArrowLeft':
      return { by: -step };
    case 'ArrowRight':
      return { by: step };
    case 'Home':
      return { to: 'first' };
    case 'End':
      return { to: 'last' };
    default:
      return undefined;
  }
}

/**
 * Runs one task at a time and, of the tasks asked for meanwhile, only the last: dragging
 * the slider draws the frame it stops on, not every frame it passed.
 */
export class LatestOnly {
  #running = false;
  #next: (() => Promise<void>) | undefined;

  run(task: () => Promise<void>): void {
    this.#next = task;
    if (!this.#running) void this.#drain();
  }

  get busy(): boolean {
    return this.#running;
  }

  async #drain(): Promise<void> {
    this.#running = true;
    try {
      while (this.#next) {
        const task = this.#next;
        this.#next = undefined;
        await task().catch(() => undefined);
      }
    } finally {
      this.#running = false;
    }
  }
}
