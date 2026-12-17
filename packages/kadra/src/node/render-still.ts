import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { z } from 'zod';
import { launchBrowser, type Browser, type LaunchBrowserOptions } from './browser/launch.ts';
import type { Page } from './browser/page.ts';
import type { Site } from './bundle.ts';

/** Props travel to Chrome as JSON, so they must be plain data. */
export type CompositionProps = Readonly<Record<string, unknown>>;

export interface CompositionMetadata {
  width: number;
  height: number;
  fps: number;
  durationInFrames: number;
}

export interface CompositionSummary {
  id: string;
  defaultProps: unknown;
  /** For the default props. */
  metadata: CompositionMetadata;
}

export interface BrowserChoice {
  /** A running browser to use; otherwise one is started and closed for this call. */
  browser?: Browser | undefined;
  /** Options for the browser started for this call. */
  launch?: LaunchBrowserOptions | undefined;
}

export interface RenderStillOptions extends BrowserChoice {
  site: Site;
  composition: string;
  /** Merged over the composition's default props. */
  props?: CompositionProps | undefined;
  /** Default: 0. */
  frame?: number | undefined;
  /** Transparent where the scene has no background; otherwise on white. */
  alpha?: boolean | undefined;
  /** Also write the PNG to this file. */
  output?: string | undefined;
  /** How long one hold may keep the frame. Default: 30 s. */
  holdTimeoutMs?: number | undefined;
}

const Metadata = z.object({
  width: z.number().int().positive(),
  height: z.number().int().positive(),
  fps: z.number().positive(),
  durationInFrames: z.number().int().positive(),
});
const Compositions = z.array(z.object({ id: z.string(), defaultProps: z.unknown() }));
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
const DEFAULT_HOLD_TIMEOUT_MS = 30_000;
const PAGE_MARGIN_MS = 30_000;
const MAX_DELAY_MS = 2_147_483_647;

/** Renders one frame of a composition to PNG. */
export async function renderStill(options: RenderStillOptions): Promise<Buffer> {
  const frame = options.frame ?? 0;
  const props = toJsonData(options.props ?? {});
  const holdTimeoutMs = options.holdTimeoutMs ?? DEFAULT_HOLD_TIMEOUT_MS;
  if (!(holdTimeoutMs > 0)) {
    throw new RangeError(`holdTimeoutMs must be a positive number, got ${String(holdTimeoutMs)}`);
  }
  return withSitePage(options.site, options, async (page) => {
    const metadata = Metadata.parse(await callPage(page, 'metadata', [options.composition, props]));
    await page.setSize(metadata);
    // The page gives up on a hold itself and says which one; the command timeout only
    // catches a page that stopped answering. JSON has no Infinity, and the page caps its
    // timer at the same longest delay anyway.
    ShownFrame.parse(
      await callPage(
        page,
        'show',
        [
          options.composition,
          props,
          frame,
          { holdTimeoutMs: Math.min(holdTimeoutMs, MAX_DELAY_MS) },
        ],
        holdTimeoutMs + PAGE_MARGIN_MS,
      ),
    );
    const png = await page.screenshot({ alpha: options.alpha === true });
    if (options.output !== undefined) {
      await mkdir(path.dirname(path.resolve(options.output)), { recursive: true });
      await writeFile(options.output, png);
    }
    return png;
  });
}

/** The compositions a site exports, with their metadata for the default props. */
export async function listCompositions(
  site: Site,
  choice: BrowserChoice = {},
): Promise<CompositionSummary[]> {
  return withSitePage(site, choice, async (page) => {
    const list = Compositions.parse(await callPage(page, 'compositions', []));
    const summaries: CompositionSummary[] = [];
    for (const { id, defaultProps } of list) {
      const metadata = Metadata.parse(await callPage(page, 'metadata', [id, {}]));
      summaries.push({ id, defaultProps, metadata });
    }
    return summaries;
  });
}

async function withSitePage<T>(
  site: Site,
  choice: BrowserChoice,
  run: (page: Page) => Promise<T>,
): Promise<T> {
  const browser = choice.browser ?? (await launchBrowser(choice.launch));
  try {
    const page = await browser.newPage({ width: 16, height: 16 });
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
      return await run(page);
    } finally {
      await page.close().catch(() => undefined);
    }
  } finally {
    if (!choice.browser) await browser.close();
  }
}

async function callPage(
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

function toJsonData(props: CompositionProps): CompositionProps {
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
