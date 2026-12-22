import type { CompositionMetadata } from '../timeline/composition.ts';

// Messages between the player and the render page in its frame. The player sends a port
// with the connect message; everything else goes through it, so the page and the player
// may be on different origins.

/** Changes when a message changes meaning; the page refuses a player of another one. */
export const PLAYER_PROTOCOL = 1;

/** Sent to the frame's window with a MessagePort, to take control of the page. */
export interface PlayerConnect {
  readonly kadra: 'player';
  readonly protocol: number;
}

/** Where `<Video>` gets its frames and `<Audio>` its sound during playback. */
export type PlayerMedia = 'browser' | 'server';

export interface PlayerSettings {
  readonly media: PlayerMedia;
  /** Start again from the first frame after the last one. */
  readonly loop: boolean;
  /** Draw every frame, slower than real time when drawing takes long, and without sound. */
  readonly everyFrame: boolean;
  /** Gain of all the sound: 1 keeps the level. */
  readonly volume: number;
  readonly muted: boolean;
}

export type PlayerCommand =
  | {
      readonly type: 'open';
      readonly composition: string;
      readonly props: Record<string, unknown>;
      readonly frame: number;
    }
  | { readonly type: 'props'; readonly props: Record<string, unknown> }
  | { readonly type: 'seek'; readonly frame: number }
  | { readonly type: 'play' }
  | { readonly type: 'pause' }
  | { readonly type: 'settings'; readonly settings: PlayerSettings };

export interface PlayerComposition {
  readonly id: string;
  readonly defaultProps: unknown;
}

export type PlayerEvent =
  | {
      readonly type: 'ready';
      readonly protocol: number;
      readonly compositions: readonly PlayerComposition[];
    }
  | { readonly type: 'metadata'; readonly metadata: CompositionMetadata }
  /** A frame is on screen. */
  | { readonly type: 'frame'; readonly frame: number }
  | { readonly type: 'playing'; readonly playing: boolean }
  /** `null` once frames draw again; `fatal` when the page cannot play at all. */
  | { readonly type: 'error'; readonly message: string | null; readonly fatal: boolean };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isFrame(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0;
}

export function isConnect(data: unknown): data is PlayerConnect {
  return isRecord(data) && data.kadra === 'player' && typeof data.protocol === 'number';
}

function readSettings(value: unknown): PlayerSettings | undefined {
  if (!isRecord(value)) return undefined;
  const { media, loop, everyFrame, volume, muted } = value;
  if (media !== 'browser' && media !== 'server') return undefined;
  if (typeof loop !== 'boolean' || typeof everyFrame !== 'boolean') return undefined;
  if (typeof volume !== 'number' || !Number.isFinite(volume) || volume < 0) return undefined;
  if (typeof muted !== 'boolean') return undefined;
  return { media, loop, everyFrame, volume, muted };
}

/** A command as the page reads it from the player; `undefined` for anything else. */
export function readCommand(data: unknown): PlayerCommand | undefined {
  if (!isRecord(data)) return undefined;
  switch (data.type) {
    case 'open': {
      const { composition, props, frame } = data;
      if (typeof composition !== 'string' || !isRecord(props) || !isFrame(frame)) return undefined;
      return { type: 'open', composition, props, frame };
    }
    case 'props':
      return isRecord(data.props) ? { type: 'props', props: data.props } : undefined;
    case 'seek':
      return isFrame(data.frame) ? { type: 'seek', frame: data.frame } : undefined;
    case 'play':
    case 'pause':
      return { type: data.type };
    case 'settings': {
      const settings = readSettings(data.settings);
      return settings ? { type: 'settings', settings } : undefined;
    }
    default:
      return undefined;
  }
}

function readMetadata(value: unknown): CompositionMetadata | undefined {
  if (!isRecord(value)) return undefined;
  const { width, height, fps, durationInFrames } = value;
  const positive = (n: unknown): n is number => typeof n === 'number' && n > 0;
  if (!positive(width) || !positive(height) || !positive(fps) || !positive(durationInFrames)) {
    return undefined;
  }
  return { width, height, fps, durationInFrames };
}

function readCompositions(value: unknown): PlayerComposition[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const list: PlayerComposition[] = [];
  for (const item of value as unknown[]) {
    if (!isRecord(item) || typeof item.id !== 'string') return undefined;
    list.push({ id: item.id, defaultProps: item.defaultProps });
  }
  return list;
}

/** An event as the player reads it from the page; `undefined` for anything else. */
export function readEvent(data: unknown): PlayerEvent | undefined {
  if (!isRecord(data)) return undefined;
  switch (data.type) {
    case 'ready': {
      const compositions = readCompositions(data.compositions);
      return typeof data.protocol === 'number' && compositions
        ? { type: 'ready', protocol: data.protocol, compositions }
        : undefined;
    }
    case 'metadata': {
      const metadata = readMetadata(data.metadata);
      return metadata ? { type: 'metadata', metadata } : undefined;
    }
    case 'frame':
      return isFrame(data.frame) ? { type: 'frame', frame: data.frame } : undefined;
    case 'playing':
      return typeof data.playing === 'boolean'
        ? { type: 'playing', playing: data.playing }
        : undefined;
    case 'error': {
      const { message, fatal } = data;
      if ((typeof message !== 'string' && message !== null) || typeof fatal !== 'boolean') {
        return undefined;
      }
      return { type: 'error', message, fatal };
    }
    default:
      return undefined;
  }
}
