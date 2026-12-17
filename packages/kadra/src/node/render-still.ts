import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { z } from 'zod';
import type { Browser } from './browser/launch.ts';
import type { Page } from './browser/page.ts';
import type { Site } from './bundle.ts';
import {
  callPage,
  checkHoldTimeout,
  compositionMetadata,
  Metadata,
  openSitePage,
  showFrame,
  toJsonData,
  withBrowser,
  type BrowserChoice,
  type CompositionMetadata,
  type CompositionProps,
} from './render/site-page.ts';

export type { BrowserChoice, CompositionMetadata, CompositionProps } from './render/site-page.ts';

export interface CompositionSummary {
  id: string;
  defaultProps: unknown;
  /** For the default props. */
  metadata: CompositionMetadata;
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

const Compositions = z.array(z.object({ id: z.string(), defaultProps: z.unknown() }));

/** Renders one frame of a composition to PNG. */
export async function renderStill(options: RenderStillOptions): Promise<Buffer> {
  const frame = options.frame ?? 0;
  const props = toJsonData(options.props ?? {});
  const holdTimeoutMs = checkHoldTimeout(options.holdTimeoutMs);
  return withSitePage(options.site, options, async (page) => {
    const metadata = await compositionMetadata(page, options.composition, props);
    await page.setSize(metadata);
    await showFrame(page, options.composition, props, frame, holdTimeoutMs);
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

function withSitePage<T>(
  site: Site,
  choice: BrowserChoice,
  run: (page: Page) => Promise<T>,
): Promise<T> {
  return withBrowser(choice, async (browser: Browser) => {
    const page = await openSitePage(site, browser);
    try {
      return await run(page);
    } finally {
      await page.close().catch(() => undefined);
    }
  });
}
