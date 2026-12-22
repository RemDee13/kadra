import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';
import type { Composition, CompositionMetadata } from '../timeline/composition.ts';
import { assertFrameInRange, FrameRoot, frameError as toFrameError } from './frame-root.tsx';
import { HoldRegistry } from './holds.ts';
import { SERVER_MEDIA, type MediaMode } from './media-mode.ts';
import { listenForPlayer } from './player-engine.ts';
import { pageEnvironment, waitUntilReady } from './ready.ts';
import { SoundRegistry, type SoundEntry } from './sounds.ts';

/** What every call from Node returns: errors travel as text, the page keeps running. */
export type PageResult<T> = { ok: true; value: T } | { ok: false; error: string };

export interface ShownFrame {
  sounds: SoundEntry[];
}

export interface CompositionInfo {
  id: string;
  defaultProps: unknown;
}

export interface ShowOptions {
  holdTimeoutMs?: number | undefined;
  /** Where `<Video>` gets its frames. Default: from ffmpeg on the server. */
  media?: MediaMode | undefined;
}

/** The render page's interface to Node, as `window.__kadra`. */
export interface RenderPage {
  compositions(): PageResult<CompositionInfo[]>;
  metadata(id: string, props: object): Promise<PageResult<CompositionMetadata>>;
  /** Draws `frame` and resolves once it can be captured, with the sounds it plays. */
  show(
    id: string,
    props: object,
    frame: number,
    options: ShowOptions,
  ): Promise<PageResult<ShownFrame>>;
}

declare global {
  interface Window {
    __kadra?: RenderPage;
  }
}

/**
 * Starts the render page for the compositions a project exports. The bundle that kadra
 * builds calls this; projects do not.
 */
export function startRenderPage(exported: unknown): void {
  const compositions = readCompositions(exported);
  const container = document.getElementById('root');
  if (!container) throw new Error('The render page has no #root element');
  const holds = new HoldRegistry();
  const sounds = new SoundRegistry();
  let uncaught: unknown;
  const root = createRoot(container, {
    // FrameRoot's error boundary reports these through onError.
    onCaughtError: () => undefined,
    onUncaughtError: (error) => {
      uncaught = error;
    },
  });

  const find = (id: string): Composition => {
    const composition = compositions.get(id);
    if (!composition) {
      throw new Error(
        `No composition "${id}"; the project has ${[...compositions.keys()].map((key) => `"${key}"`).join(', ')}`,
      );
    }
    return composition;
  };
  const withDefaults = (composition: Composition, props: object): object => ({
    ...composition.defaultProps,
    ...props,
  });

  const list = (): CompositionInfo[] =>
    [...compositions.values()].map(({ id, defaultProps }) => ({ id, defaultProps }));
  const metadata = async (id: string, props: object): Promise<CompositionMetadata> => {
    const composition = find(id);
    return composition.resolveMetadata(withDefaults(composition, props));
  };
  const show = async (
    id: string,
    props: object,
    frame: number,
    options: ShowOptions,
  ): Promise<ShownFrame> => {
    const composition = find(id);
    const fullProps = withDefaults(composition, props);
    const resolved = await composition.resolveMetadata(fullProps);
    assertFrameInRange(id, resolved, frame);
    let frameError: Error | undefined;
    uncaught = undefined;
    flushSync(() => {
      root.render(
        <FrameRoot
          composition={composition}
          props={fullProps}
          metadata={resolved}
          frame={frame}
          holds={holds}
          sounds={sounds}
          media={options.media ?? SERVER_MEDIA}
          onError={(error) => {
            frameError ??= error;
          }}
        />,
      );
    });
    const failure = (): unknown =>
      frameError ?? (uncaught === undefined ? undefined : toFrameError(id, frame, uncaught));
    if (failure() !== undefined) throw failure();
    try {
      await waitUntilReady(pageEnvironment(holds), options);
    } catch (error) {
      throw toFrameError(id, frame, error);
    }
    // A component may fail after it loaded something, while the page was waiting.
    if (failure() !== undefined) throw failure();
    return { sounds: sounds.list() };
  };

  window.__kadra = {
    compositions: () => attempt(list),
    metadata: (id, props) => attemptAsync(() => metadata(id, props)),
    show: (id, props, frame, options) => attemptAsync(() => show(id, props, frame, options)),
  };
  listenForPlayer({ compositions: list, metadata, show });
}

function readCompositions(exported: unknown): Map<string, Composition> {
  const list = Array.isArray(exported) ? (exported as unknown[]) : [exported];
  const compositions = new Map<string, Composition>();
  for (const item of list) {
    if (!isComposition(item)) {
      throw new TypeError(
        'The entry must export default a composition or an array of them, made with defineComposition()',
      );
    }
    if (compositions.has(item.id)) throw new Error(`Two compositions have the id "${item.id}"`);
    compositions.set(item.id, item);
  }
  if (compositions.size === 0) throw new Error('The entry exports no compositions');
  return compositions;
}

function isComposition(value: unknown): value is Composition {
  return (
    typeof value === 'object' &&
    value !== null &&
    'kind' in value &&
    value.kind === 'kadra.composition'
  );
}

function attempt<T>(run: () => T): PageResult<T> {
  try {
    return { ok: true, value: run() };
  } catch (error) {
    return { ok: false, error: describe(error) };
  }
}

async function attemptAsync<T>(run: () => Promise<T>): Promise<PageResult<T>> {
  try {
    return { ok: true, value: await run() };
  } catch (error) {
    return { ok: false, error: describe(error) };
  }
}

function describe(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
