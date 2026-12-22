import type { CompositionInfo, PageResult, RenderPage } from '../runtime/page.tsx';
import type { CompositionMetadata } from '../timeline/composition.ts';
import { FrameRate, Playback } from './playback.ts';
import { sitePath } from './site-path.ts';
import { SoundPlayer } from './sound.ts';
import { clampFrame, fitScale, frameMove, LatestOnly, parseProps, timecode } from './state.ts';

// The preview page. The render page runs in the frame, and Vite reloads only the frame
// when a scene changes, so this page keeps the composition, frame and props across edits.

declare global {
  interface Window {
    __kadraStartupError?: string;
    __kadraBuildError?: string;
  }
}

const STARTUP_TIMEOUT_MS = 30_000;
// Vite's message on why a scene did not compile may come just after the failed import.
const BUILD_ERROR_WAIT_MS = 500;
const PROPS_DELAY_MS = 250;
const STAGE_PADDING_PX = 32;

function element<T extends HTMLElement>(id: string, type: abstract new () => T): T {
  const found = document.getElementById(id);
  if (!(found instanceof type)) throw new Error(`The preview page has no #${id}`);
  return found;
}

const view = {
  render: element('render', HTMLIFrameElement),
  frame: element('frame', HTMLElement),
  stage: element('stage', HTMLElement),
  error: element('error', HTMLElement),
  composition: element('composition', HTMLSelectElement),
  meta: element('meta', HTMLElement),
  status: element('status', HTMLElement),
  props: element('props', HTMLTextAreaElement),
  propsError: element('props-error', HTMLElement),
  resetProps: element('reset-props', HTMLButtonElement),
  play: element('play', HTMLButtonElement),
  loop: element('loop', HTMLInputElement),
  everyFrame: element('every-frame', HTMLInputElement),
  slider: element('slider', HTMLInputElement),
  frameNumber: element('frame-number', HTMLInputElement),
  time: element('time', HTMLElement),
};

/** A render page that has started, until the frame reloads. */
interface Connection {
  page: RenderPage;
  /** Rejects once the page unloads: its pending calls never settle after that. */
  gone: Promise<never>;
}

class PageGone extends Error {}

const initial = new URL(location.href).searchParams;
const state = {
  connection: undefined as Connection | undefined,
  compositions: [] as CompositionInfo[],
  id: initial.get('composition') ?? undefined,
  props: {} as Record<string, unknown>,
  metadata: undefined as CompositionMetadata | undefined,
  metadataStale: true,
  frame: Number(initial.get('frame') ?? 0) || 0,
  playback: undefined as Playback | undefined,
};
const queue = new LatestOnly();
const renderPage = new URL('./render/', location.href).href;
const sounds = new SoundPlayer(
  (src) =>
    new URL(`./@sound?src=${encodeURIComponent(sitePath(src, renderPage))}`, renderPage).href,
);
let generation = 0;

function message(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function setStatus(text: string): void {
  view.status.textContent = text;
}

function showError(text: string): void {
  view.error.textContent = text;
}

async function call<T>(
  connection: Connection,
  run: (page: RenderPage) => PageResult<T> | Promise<PageResult<T>>,
): Promise<T> {
  const result = await Promise.race([Promise.resolve(run(connection.page)), connection.gone]);
  if (!result.ok) throw new Error(result.error);
  return result.value;
}

async function waitForPage(win: Window, current: number): Promise<RenderPage | undefined> {
  const started = performance.now();
  for (;;) {
    if (current !== generation) return undefined;
    if (win.__kadra) return win.__kadra;
    if (win.__kadraStartupError !== undefined) {
      const failed = performance.now();
      while (
        win.__kadraBuildError === undefined &&
        performance.now() - failed < BUILD_ERROR_WAIT_MS
      ) {
        await delay(50);
      }
      throw new Error(win.__kadraBuildError ?? win.__kadraStartupError);
    }
    if (performance.now() - started > STARTUP_TIMEOUT_MS) {
      throw new Error(`The render page did not start in ${String(STARTUP_TIMEOUT_MS / 1000)} s`);
    }
    await delay(50);
  }
}

async function connect(): Promise<void> {
  generation += 1;
  const current = generation;
  state.connection = undefined;
  stopPlayback();
  sounds.reset();
  const win = view.render.contentWindow;
  if (!win) return;
  setStatus('Loading scenes…');
  let page: RenderPage | undefined;
  try {
    page = await waitForPage(win, current);
  } catch (error) {
    showError(`${message(error)}\n\nFix it and save: the preview reloads.`);
    setStatus('Error');
    return;
  }
  if (!page) return;
  let leave: (reason: unknown) => void = () => undefined;
  const gone = new Promise<never>((_resolve, reject) => {
    leave = reject;
  });
  gone.catch(() => undefined);
  win.addEventListener('pagehide', () => {
    stopPlayback();
    leave(new PageGone('The scenes are reloading'));
    setStatus('Reloading…');
  });
  const connection: Connection = { page, gone };
  try {
    state.compositions = await call(connection, (p) => p.compositions());
  } catch (error) {
    showError(message(error));
    setStatus('Error');
    return;
  }
  state.connection = connection;
  listCompositions();
  const found = state.compositions.find((item) => item.id === state.id);
  // Without a composition in the URL, the frame in it is for the first one.
  selectComposition(
    (found ?? state.compositions[0])?.id,
    found !== undefined || state.id === undefined,
  );
}

function listCompositions(): void {
  view.composition.replaceChildren(
    ...state.compositions.map(({ id }) => {
      const option = document.createElement('option');
      option.value = id;
      option.textContent = id;
      return option;
    }),
  );
}

function propsKey(id: string): string {
  return `kadra-preview:props:${id}`;
}

function defaultPropsText(id: string): string {
  const info = state.compositions.find((item) => item.id === id);
  return JSON.stringify(info?.defaultProps ?? {}, null, 2);
}

function selectComposition(id: string | undefined, keepFrame: boolean): void {
  if (id === undefined) return;
  if (!keepFrame) state.frame = 0;
  state.id = id;
  view.composition.value = id;
  view.props.value = sessionStorage.getItem(propsKey(id)) ?? defaultPropsText(id);
  readProps();
  saveUrl();
}

function readProps(): boolean {
  const parsed = parseProps(view.props.value);
  view.props.setAttribute('aria-invalid', String(!parsed.ok));
  view.propsError.textContent = parsed.ok ? '' : parsed.error;
  if (!parsed.ok) return false;
  state.props = parsed.props;
  state.metadataStale = true;
  draw();
  return true;
}

function saveUrl(): void {
  const url = new URL(location.href);
  if (state.id !== undefined) url.searchParams.set('composition', state.id);
  url.searchParams.set('frame', String(state.frame));
  history.replaceState(null, '', url);
}

function applyMetadata(): void {
  const metadata = state.metadata;
  if (!metadata) return;
  const last = Math.max(0, metadata.durationInFrames - 1);
  view.slider.max = String(last);
  view.frameNumber.max = String(last);
  view.render.style.width = `${String(metadata.width)}px`;
  view.render.style.height = `${String(metadata.height)}px`;
  layout();
}

function layout(): void {
  const metadata = state.metadata;
  if (!metadata) return;
  const box = view.stage.getBoundingClientRect();
  const scale = fitScale(
    metadata.width,
    metadata.height,
    box.width - STAGE_PADDING_PX,
    box.height - STAGE_PADDING_PX,
  );
  view.render.style.transform = `scale(${String(scale)})`;
  view.frame.style.width = `${String(metadata.width * scale)}px`;
  view.frame.style.height = `${String(metadata.height * scale)}px`;
  view.meta.textContent = [
    `${String(metadata.width)}×${String(metadata.height)}`,
    `${String(metadata.fps)} fps`,
    `${String(metadata.durationInFrames)} frames (${timecode(metadata.durationInFrames, metadata.fps)})`,
    `${String(Math.round(scale * 100))}%`,
  ].join(' · ');
}

function showFrameNumber(): void {
  view.slider.value = String(state.frame);
  view.frameNumber.value = String(state.frame);
  const fps = state.metadata?.fps;
  view.time.textContent = fps === undefined ? '' : timecode(state.frame, fps);
}

function goTo(frame: number): void {
  const total = state.metadata?.durationInFrames;
  state.frame = total === undefined ? Math.max(0, Math.round(frame)) : clampFrame(frame, total);
  showFrameNumber();
  if (state.playback) {
    state.playback.seek(state.frame, performance.now());
    return;
  }
  saveUrl();
  draw();
}

/** The composition's metadata for the current props, read again after they change. */
async function currentMetadata(
  connection: Connection,
  id: string,
): Promise<CompositionMetadata | undefined> {
  if (state.metadataStale) {
    state.metadataStale = false;
    try {
      state.metadata = await call(connection, (page) => page.metadata(id, state.props));
    } catch (error) {
      state.metadataStale = true;
      throw error;
    }
    applyMetadata();
  }
  return state.metadata;
}

/** Draws the current frame; of the draws asked for while one runs, only the last runs. */
function draw(): void {
  // Playback draws the frames itself, with the props as they are at each frame.
  if (state.playback) return;
  queue.run(async () => {
    const connection = state.connection;
    const id = state.id;
    if (!connection || id === undefined) return;
    setStatus('Drawing…');
    try {
      const metadata = await currentMetadata(connection, id);
      if (!metadata) return;
      state.frame = clampFrame(state.frame, metadata.durationInFrames);
      showFrameNumber();
      const frame = state.frame;
      const started = performance.now();
      await call(connection, (page) => page.show(id, state.props, frame, {}));
      showError('');
      setStatus(`Frame ${String(frame)} · ${String(Math.round(performance.now() - started))} ms`);
      view.stage.dataset.shown = `${id}:${String(frame)}`;
    } catch (error) {
      if (error instanceof PageGone) return;
      showError(message(error));
      setStatus('Error');
    }
  });
}

function togglePlayback(): void {
  if (state.playback) {
    stopPlayback();
    setStatus(`Paused at frame ${String(state.frame)}`);
  } else {
    startPlayback();
  }
}

function startPlayback(): void {
  const metadata = state.metadata;
  if (!state.connection || state.id === undefined || !metadata || state.playback) return;
  // Called from a click or key press, which is when a browser lets a page start sound.
  sounds.unlock();
  const playback = new Playback(
    {
      fps: metadata.fps,
      total: metadata.durationInFrames,
      everyFrame: view.everyFrame.checked,
      loop: view.loop.checked,
    },
    state.frame,
    performance.now(),
  );
  state.playback = playback;
  view.play.textContent = 'Pause';
  view.play.setAttribute('aria-pressed', 'true');
  queue.run(() => play(playback));
}

function stopPlayback(): void {
  if (!state.playback) return;
  state.playback = undefined;
  sounds.stop();
  view.play.textContent = 'Play';
  view.play.setAttribute('aria-pressed', 'false');
  saveUrl();
}

/** Draws the frames `playback` asks for, with their sounds, until it stops. */
async function play(playback: Playback): Promise<void> {
  const rate = new FrameRate();
  try {
    while (state.playback === playback) {
      const connection = state.connection;
      const id = state.id;
      if (!connection || id === undefined) break;
      const metadata = await currentMetadata(connection, id);
      if (!metadata || state.playback !== playback) break;
      const { options } = playback;
      if (metadata.fps !== options.fps || metadata.durationInFrames !== options.total) {
        // New props changed the length or the rate: go on from the same frame.
        options.fps = metadata.fps;
        options.total = metadata.durationInFrames;
        playback.seek(clampFrame(state.frame, metadata.durationInFrames), performance.now());
      }
      const step = playback.next(performance.now());
      if ('end' in step) {
        state.frame = step.end;
        stopPlayback();
        // The last frame, which playback may have skipped.
        draw();
        break;
      }
      if ('wait' in step) {
        await delay(step.wait);
        continue;
      }
      const frame = step.draw;
      const shown = await call(connection, (page) => page.show(id, state.props, frame, {}));
      if (state.playback !== playback) break;
      playback.drawn(frame);
      state.frame = frame;
      showFrameNumber();
      showError('');
      view.stage.dataset.shown = `${id}:${String(frame)}`;
      rate.add(performance.now());
      if (options.everyFrame) {
        sounds.stop();
      } else {
        sounds.sync(shown.sounds, frame, options.fps, playback.position(performance.now()));
      }
      setStatus(
        `Playing${options.everyFrame ? ' every frame' : ''} · ${String(rate.value)} fps of ${String(options.fps)}`,
      );
    }
  } catch (error) {
    if (state.playback === playback) stopPlayback();
    if (error instanceof PageGone) return;
    showError(message(error));
    setStatus('Error');
  }
}

view.play.addEventListener('click', togglePlayback);
view.loop.addEventListener('change', () => {
  if (state.playback) state.playback.options.loop = view.loop.checked;
});
view.everyFrame.addEventListener('change', () => {
  const playback = state.playback;
  if (!playback) return;
  playback.options.everyFrame = view.everyFrame.checked;
  // The clock starts again from the frame on screen in the other mode.
  playback.seek(state.frame, performance.now());
});

view.render.addEventListener('load', () => {
  void connect();
});
view.composition.addEventListener('change', () => {
  stopPlayback();
  selectComposition(view.composition.value, false);
  showFrameNumber();
});
view.slider.addEventListener('input', () => {
  goTo(Number(view.slider.value));
});
view.frameNumber.addEventListener('change', () => {
  goTo(Number(view.frameNumber.value));
});

let propsTimer: ReturnType<typeof setTimeout> | undefined;
view.props.addEventListener('input', () => {
  clearTimeout(propsTimer);
  propsTimer = setTimeout(() => {
    if (state.id === undefined) return;
    if (readProps()) sessionStorage.setItem(propsKey(state.id), view.props.value);
  }, PROPS_DELAY_MS);
});
view.resetProps.addEventListener('click', () => {
  if (state.id === undefined) return;
  sessionStorage.removeItem(propsKey(state.id));
  view.props.value = defaultPropsText(state.id);
  readProps();
});

document.addEventListener('keydown', (event) => {
  const target = event.target;
  if (
    target instanceof HTMLTextAreaElement ||
    target instanceof HTMLSelectElement ||
    (target instanceof HTMLInputElement && target.type !== 'range')
  ) {
    return;
  }
  if (event.key === ' ') {
    // A focused button takes Space as its own click.
    if (target instanceof HTMLButtonElement) return;
    event.preventDefault();
    togglePlayback();
    return;
  }
  const move = frameMove(event.key, event.shiftKey, state.metadata?.fps ?? 30);
  if (!move) return;
  event.preventDefault();
  const last = Math.max(0, (state.metadata?.durationInFrames ?? 1) - 1);
  if ('by' in move) goTo(state.frame + move.by);
  else goTo(move.to === 'first' ? 0 : last);
});

new ResizeObserver(layout).observe(view.stage);
showFrameNumber();
// The frame may have loaded before this module ran.
if (view.render.contentDocument?.readyState === 'complete') void connect();
