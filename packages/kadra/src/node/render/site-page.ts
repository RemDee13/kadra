import { z } from 'zod';
import { launchBrowser, type Browser, type LaunchBrowserOptions } from '../browser/launch.ts';
import type { Page } from '../browser/page.ts';
import type { Site } from '../bundle.ts';

// Talking to the render page of a site: starting it, and calling window.__kadra.

/** Props travel to Chrome as JSON, so they must be plain data. */
export type CompositionProps = Readonly<Record<string, unknown>>;

export interface CompositionMetadata {
  width: number;
  height: number;
  fps: number;
  durationInFrames: number;
}

export interface BrowserChoice {
  /** A running browser to use; otherwise one is started and closed for this call. */
  browser?: Browser | undefined;
  /** Options for the browser started for this call. */
  launch?: LaunchBrowserOptions | undefined;
}

/** A sound playing during a frame, as the page reports it. */
export interface FrameSound {
  id: string;
  /** Absolute URL of the file. */
  src: string;
  /** Seconds into the source where the frame starts. */
  sourceTime: number;
  speed: number;
  volume: number;
}

export const Metadata = z.object({
  width: z.number().int().positive(),
  height: z.number().int().positive(),
  fps: z.number().positive(),
  durationInFrames: z.number().int().positive(),
});
const PageResult = z.union([
  z.object({ ok: z.literal(true), value: z.unknown() }),
  z.object({ ok: z.literal(false), error: z.string() }),
]);
const ShownFrame = z.object({
  sounds: z.array(
    z.object({
      id: z.string(),
      src: z.string(),
      sourceTime: z.number(),
      speed: z.number(),
      volume: z.number(),
    }),
  ),
});
const StartupState = z.object({ ready: z.boolean(), error: z.string().nullable() });

const STARTUP_TIMEOUT_MS = 30_000;
/** Matches DEFAULT_HOLD_TIMEOUT_MS of the render page. */
export const DEFAULT_HOLD_TIMEOUT_MS = 30_000;
const PAGE_MARGIN_MS = 30_000;
const MAX_DELAY_MS = 2_147_483_647;

export function checkHoldTimeout(holdTimeoutMs: number | undefined): number {
  const value = holdTimeoutMs ?? DEFAULT_HOLD_TIMEOUT_MS;
  if (!(value > 0)) {
    throw new RangeError(`holdTimeoutMs must be a positive number, got ${String(value)}`);
  }
  return value;
}

/** Runs `run` with the chosen browser, or with one started for it and closed after. */
export async function withBrowser<T>(
  choice: BrowserChoice,
  run: (browser: Browser) => Promise<T>,
): Promise<T> {
  const browser = choice.browser ?? (await launchBrowser(choice.launch));
  try {
    return await run(browser);
  } finally {
    if (!choice.browser) await browser.close();
  }
}

/** A new tab with the site's render page, started and ready for calls. */
export async function openSitePage(site: Site, browser: Browser): Promise<Page> {
  // Under network: 'local' the page may reach its own server and nothing else.
  const page = await browser.newPage({ width: 16, height: 16 }, { origin: site.url });
  try {
    await page.goto(site.url);
    // An entry with top-level await may still be starting after the load event.
    const state = StartupState.parse(
      await page.evaluate(
        `new Promise((resolve) => {
          const started = Date.now();
          const check = () => {
            const ready = typeof window.__kadra === 'object';
            const error = window.__kadraStartupError ?? null;
            if (ready || error !== null || Date.now() - started > ${String(STARTUP_TIMEOUT_MS)}) {
              resolve({ ready, error });
            } else {
              setTimeout(check, 10);
            }
          };
          check();
        })`,
        { timeoutMs: STARTUP_TIMEOUT_MS + PAGE_MARGIN_MS },
      ),
    );
    if (!state.ready) {
      throw new Error(
        `The project did not start in Chrome: ${state.error ?? `no answer in ${String(STARTUP_TIMEOUT_MS / 1000)} s`}`,
      );
    }
    return page;
  } catch (error) {
    await page.close().catch(() => undefined);
    throw error;
  }
}

/** Calls `window.__kadra[method]` and returns its value, or throws its error. */
export async function callPage(
  page: Page,
  method: string,
  args: readonly unknown[],
  timeoutMs?: number,
): Promise<unknown> {
  const call = `window.__kadra.${method}(${args.map((arg) => JSON.stringify(arg)).join(', ')})`;
  const result = PageResult.parse(await page.evaluate(call, { timeoutMs }));
  if (!result.ok) throw new Error(result.error);
  return result.value;
}

export async function compositionMetadata(
  page: Page,
  composition: string,
  props: CompositionProps,
): Promise<CompositionMetadata> {
  return Metadata.parse(await callPage(page, 'metadata', [composition, props]));
}

/** Draws `frame` and resolves once it can be captured, with the sounds it plays. */
export async function showFrame(
  page: Page,
  composition: string,
  props: CompositionProps,
  frame: number,
  holdTimeoutMs: number,
): Promise<FrameSound[]> {
  // The page gives up on a hold itself and says which one; the command timeout only
  // catches a page that stopped answering. JSON has no Infinity, and the page caps its
  // timer at the same longest delay anyway.
  const shown = ShownFrame.parse(
    await callPage(
      page,
      'show',
      [composition, props, frame, { holdTimeoutMs: Math.min(holdTimeoutMs, MAX_DELAY_MS) }],
      holdTimeoutMs + PAGE_MARGIN_MS,
    ),
  );
  return shown.sounds;
}

export function toJsonData(props: CompositionProps): CompositionProps {
  const json = JSON.stringify(props);
  const parsed: unknown = JSON.parse(json);
  if (!isDeepEqual(parsed, props)) {
    throw new TypeError(
      'Props must be plain JSON data: no functions, dates, Maps, undefined or NaN',
    );
  }
  return props;
}

function isDeepEqual(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  if (Object.getPrototypeOf(b) !== Object.prototype && !Array.isArray(b)) return false;
  const keysA = Object.keys(a);
  const keysB = Object.keys(b);
  if (keysA.length !== keysB.length) return false;
  return keysA.every((key) =>
    isDeepEqual((a as Record<string, unknown>)[key], (b as Record<string, unknown>)[key]),
  );
}
