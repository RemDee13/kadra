import type { ActiveHold, HoldRegistry } from './holds.ts';

export const DEFAULT_HOLD_TIMEOUT_MS = 30_000;
const MAX_TIMEOUT_MS = 2_147_483_647;

export interface DecodableImage {
  readonly src: string;
  decode(): Promise<void>;
}

/** What the readiness rule needs from the page; tests pass a fake one. */
export interface ReadinessEnvironment {
  readonly holds: HoldRegistry;
  fontsReady(): Promise<unknown>;
  images(): Iterable<DecodableImage>;
  nextPaint(): Promise<void>;
  delay(ms: number): Promise<void>;
}

export interface ReadinessOptions {
  /** How long one hold may keep the frame before the render fails. */
  holdTimeoutMs?: number | undefined;
}

export class HoldTimeoutError extends Error {
  readonly holds: readonly ActiveHold[];

  constructor(holds: readonly ActiveHold[], now: number, timeoutMs: number) {
    const list = holds
      .map((hold) => `"${hold.label}" (${((now - hold.since) / 1000).toFixed(1)} s)`)
      .join(', ');
    super(`Frame not ready after ${String(timeoutMs)} ms, still held by ${list}`);
    this.name = 'HoldTimeoutError';
    this.holds = holds;
  }
}

/**
 * Resolves once the frame React has committed can be captured: no holds, fonts loaded,
 * images decoded and two paints done. A hold that appears meanwhile starts the check over.
 */
export async function waitUntilReady(
  env: ReadinessEnvironment,
  options: ReadinessOptions = {},
): Promise<void> {
  const timeoutMs = options.holdTimeoutMs ?? DEFAULT_HOLD_TIMEOUT_MS;
  if (Number.isNaN(timeoutMs) || timeoutMs <= 0) {
    throw new RangeError(`holdTimeoutMs must be a positive number, got ${String(timeoutMs)}`);
  }
  for (;;) {
    await waitForHolds(env.holds, env, timeoutMs);
    await env.fontsReady();
    await decodeImages(env.images());
    // A requestAnimationFrame callback runs before the next paint, so only the second
    // one is sure to come after the committed frame has been painted.
    await env.nextPaint();
    await env.nextPaint();
    if (env.holds.size === 0) return;
  }
}

async function waitForHolds(
  holds: HoldRegistry,
  env: ReadinessEnvironment,
  timeoutMs: number,
): Promise<void> {
  for (;;) {
    const oldest = holds.oldest();
    if (!oldest) return;
    const now = holds.now();
    const age = now - oldest.since;
    if (age >= timeoutMs) throw new HoldTimeoutError(holds.list(), now, timeoutMs);
    const remaining = timeoutMs - age;
    await (Number.isFinite(remaining)
      ? Promise.race([holds.whenEmpty(), env.delay(remaining)])
      : holds.whenEmpty());
  }
}

async function decodeImages(images: Iterable<DecodableImage>): Promise<void> {
  await Promise.all(
    Array.from(images, (image) =>
      image.decode().catch((error: unknown) => {
        throw new Error(`Image ${image.src} failed to load or decode`, { cause: error });
      }),
    ),
  );
}

/** The readiness environment of a real page. */
export function pageEnvironment(holds: HoldRegistry): ReadinessEnvironment {
  return {
    holds,
    fontsReady: () => document.fonts.ready,
    // An <img> without a source has nothing to decode, and decode() would reject.
    images: () => Array.from(document.images).filter((image) => image.src !== ''),
    nextPaint: () =>
      new Promise((resolve) => {
        requestAnimationFrame(() => {
          resolve();
        });
      }),
    // Browsers fire a longer timeout at once instead of waiting.
    delay: (ms) =>
      new Promise((resolve) => {
        setTimeout(resolve, Math.min(ms, MAX_TIMEOUT_MS));
      }),
  };
}
