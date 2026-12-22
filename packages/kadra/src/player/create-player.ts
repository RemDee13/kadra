import type { CompositionMetadata } from '../timeline/composition.ts';
import {
  PLAYER_PROTOCOL,
  readEvent,
  type PlayerCommand,
  type PlayerComposition,
  type PlayerConnect,
  type PlayerEvent,
  type PlayerMedia,
  type PlayerSettings,
} from './protocol.ts';

export interface PlayerOptions {
  /**
   * The URL of a built kadra site: where `createSiteHandler()` serves it, or `serveSite()`
   * and `bundle()` give it.
   */
  src: string;
  /** The id of the composition to play. */
  composition: string;
  /** Merged over the composition's default props. Must survive `structuredClone`. */
  props?: Record<string, unknown> | undefined;
  /**
   * Where videos and sounds play from. `browser` (default): the browser plays the files,
   * which needs only file serving and suits a server across the network; a format the
   * browser cannot play fails. `server`: ffmpeg decodes them on the server, exactly as the
   * render does, at the cost of raw frames over the network.
   */
  media?: PlayerMedia | undefined;
  /** Start again from the first frame after the last one. Default: false. */
  loop?: boolean | undefined;
  /** Draw every frame, slower than real time when drawing takes long, and without sound. */
  everyFrame?: boolean | undefined;
  /** Gain of all the sound: 1 (default) keeps the level. */
  volume?: number | undefined;
  muted?: boolean | undefined;
  /** The frame to show first. Default: 0. */
  frame?: number | undefined;
  /** A frame is on screen: during playback, after a seek, and once loaded. */
  onFrame?: ((frame: number) => void) | undefined;
  onPlayingChange?: ((playing: boolean) => void) | undefined;
  /** The composition's size, rate and length for the props, and again when they change. */
  onMetadata?: ((metadata: CompositionMetadata) => void) | undefined;
  /** A frame failed to draw, or the site could not be played; `null` once frames draw again. */
  onError?: ((message: string | null) => void) | undefined;
  /** The site's compositions, once it has loaded. */
  onReady?: ((compositions: readonly PlayerComposition[]) => void) | undefined;
}

/** What `update()` can change: everything but `src`. */
export type PlayerUpdate = Partial<Omit<PlayerOptions, 'src'>>;

export interface PlayerController {
  /** The frame on screen, or the one being drawn after a seek. */
  readonly frame: number;
  readonly playing: boolean;
  /** `undefined` until the composition has loaded. */
  readonly metadata: CompositionMetadata | undefined;
  /**
   * Starts playback. Call it from a click or a key press: browsers play sound only after
   * the user has done something on the page.
   */
  play(): void;
  pause(): void;
  toggle(): void;
  /** Shows `frame`, or goes on playing from it. */
  seek(frame: number): void;
  update(options: PlayerUpdate): void;
  /** Removes the player from the page. */
  destroy(): void;
}

const CONNECT_EVERY_MS = 100;
const CONNECT_TIMEOUT_MS = 30_000;

/** The scale and offset that fit a frame into a box and center it. */
export function fitFrame(
  width: number,
  height: number,
  boxWidth: number,
  boxHeight: number,
): { scale: number; left: number; top: number } {
  if (width <= 0 || height <= 0 || boxWidth <= 0 || boxHeight <= 0) {
    return { scale: 1, left: 0, top: 0 };
  }
  const scale = Math.min(boxWidth / width, boxHeight / height);
  return {
    scale,
    left: (boxWidth - width * scale) / 2,
    top: (boxHeight - height * scale) / 2,
  };
}

/**
 * The URL of the site's page: a folder, as the page loads its files relative to it, so
 * `/kadra` becomes `/kadra/`.
 */
export function siteUrl(src: string, baseUrl: string): string {
  const url = new URL(src, baseUrl);
  if (!url.pathname.endsWith('/') && !url.pathname.endsWith('/index.html')) url.pathname += '/';
  return url.href;
}

/**
 * Plays a composition of a kadra site in `container`, scaled to fit it: the render page in
 * a frame, driven through messages, so the site may be on another origin. The container
 * needs a size of its own; the player brings no controls.
 */
export function createPlayer(container: HTMLElement, options: PlayerOptions): PlayerController {
  let current: PlayerOptions = { ...options };
  let frame = options.frame ?? 0;
  let playing = false;
  let metadata: CompositionMetadata | undefined;
  let port: MessagePort | undefined;
  let destroyed = false;
  let connecting: ReturnType<typeof setInterval> | undefined;
  let sentProps = '';
  let sentSettings = '';

  const box = document.createElement('div');
  box.style.cssText = 'position: relative; width: 100%; height: 100%; overflow: hidden;';
  const frameElement = document.createElement('iframe');
  frameElement.title = 'kadra player';
  // Sound in the frame starts when the page lets it, once the user has clicked on it.
  frameElement.allow = 'autoplay';
  frameElement.style.cssText = [
    'position: absolute',
    'top: 0',
    'left: 0',
    'border: 0',
    'transform-origin: 0 0',
    'background: transparent',
    // The page's own events go to the page; the frame only shows.
    'pointer-events: none',
    'visibility: hidden',
    // The scheme of the render page. With another one, such as `normal` on a page whose
    // <meta name="color-scheme"> is dark, the frame is white under transparent scenes.
    'color-scheme: light',
  ].join('; ');
  box.append(frameElement);
  container.append(box);

  const settings = (): PlayerSettings => ({
    media: current.media ?? 'browser',
    loop: current.loop ?? false,
    everyFrame: current.everyFrame ?? false,
    volume: current.volume ?? 1,
    muted: current.muted ?? false,
  });

  const send = (command: PlayerCommand): void => {
    port?.postMessage(command);
  };

  const sendSettings = (): void => {
    const next = settings();
    const text = JSON.stringify(next);
    if (text === sentSettings) return;
    sentSettings = text;
    send({ type: 'settings', settings: next });
  };

  const layout = (): void => {
    if (!metadata) return;
    const { width, height } = metadata;
    const fit = fitFrame(width, height, box.clientWidth, box.clientHeight);
    frameElement.style.width = `${String(width)}px`;
    frameElement.style.height = `${String(height)}px`;
    frameElement.style.transform = `translate(${String(fit.left)}px, ${String(fit.top)}px) scale(${String(fit.scale)})`;
    frameElement.style.visibility = 'visible';
  };

  const fail = (message: string | null): void => {
    current.onError?.(message);
  };

  const onEvent = (event: PlayerEvent): void => {
    switch (event.type) {
      case 'ready':
        stopConnecting();
        current.onReady?.(event.compositions);
        sentSettings = '';
        sendSettings();
        sentProps = JSON.stringify(current.props ?? {});
        send({
          type: 'open',
          composition: current.composition,
          props: current.props ?? {},
          frame: Math.max(0, Math.round(frame)),
        });
        if (playing) send({ type: 'play' });
        return;
      case 'metadata':
        metadata = event.metadata;
        layout();
        current.onMetadata?.(event.metadata);
        return;
      case 'frame':
        frame = event.frame;
        current.onFrame?.(event.frame);
        return;
      case 'playing':
        playing = event.playing;
        current.onPlayingChange?.(event.playing);
        return;
      case 'error':
        if (event.fatal) stopConnecting();
        fail(event.message);
        return;
    }
  };

  const stopConnecting = (): void => {
    clearInterval(connecting);
    connecting = undefined;
  };

  // The page answers once its scripts have run, so the player asks until it does.
  const connect = (): void => {
    stopConnecting();
    port?.close();
    port = undefined;
    const target = frameElement.contentWindow;
    if (!target || destroyed) return;
    const origin = new URL(frameElement.src).origin;
    const started = performance.now();
    const attempt = (): void => {
      if (performance.now() - started > CONNECT_TIMEOUT_MS) {
        stopConnecting();
        fail(`The kadra site at ${frameElement.src} did not answer; is it a site built by kadra?`);
        return;
      }
      const channel = new MessageChannel();
      channel.port1.onmessage = (message: MessageEvent<unknown>) => {
        const event = readEvent(message.data);
        if (!event || destroyed) return;
        if (event.type === 'ready' || event.type === 'error') {
          // The first answer wins; the other channels were asked in vain.
          if (port !== channel.port1) {
            port?.close();
            port = channel.port1;
          }
        }
        if (port === channel.port1) onEvent(event);
      };
      const hello: PlayerConnect = { kadra: 'player', protocol: PLAYER_PROTOCOL };
      target.postMessage(hello, origin, [channel.port2]);
    };
    attempt();
    connecting = setInterval(attempt, CONNECT_EVERY_MS);
  };

  frameElement.addEventListener('load', connect);
  frameElement.src = siteUrl(options.src, document.baseURI);

  const observer = new ResizeObserver(layout);
  observer.observe(box);

  const controller: PlayerController = {
    get frame() {
      return frame;
    },
    get playing() {
      return playing;
    },
    get metadata() {
      return metadata;
    },
    play() {
      if (playing) return;
      playing = true;
      send({ type: 'play' });
    },
    pause() {
      if (!playing) return;
      playing = false;
      send({ type: 'pause' });
    },
    toggle() {
      if (playing) controller.pause();
      else controller.play();
    },
    seek(to) {
      frame = Math.max(0, Math.round(to));
      send({ type: 'seek', frame });
    },
    update(update) {
      const before = current;
      current = { ...current, ...update };
      if (update.composition !== undefined && update.composition !== before.composition) {
        metadata = undefined;
        frameElement.style.visibility = 'hidden';
        sentProps = JSON.stringify(current.props ?? {});
        playing = false;
        frame = update.frame ?? 0;
        send({
          type: 'open',
          composition: current.composition,
          props: current.props ?? {},
          frame,
        });
      } else if (update.props !== undefined) {
        const text = JSON.stringify(update.props);
        if (text !== sentProps) {
          sentProps = text;
          send({ type: 'props', props: update.props });
        }
      }
      sendSettings();
    },
    destroy() {
      if (destroyed) return;
      destroyed = true;
      stopConnecting();
      observer.disconnect();
      port?.close();
      port = undefined;
      box.remove();
    },
  };
  return controller;
}
