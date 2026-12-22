import {
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  type CSSProperties,
  type Ref,
} from 'react';
import {
  createPlayer,
  type PlayerController,
  type PlayerOptions,
  type PlayerUpdate,
} from './create-player.ts';

/** What a `<Player>` ref can do. */
export interface PlayerHandle {
  readonly frame: number;
  readonly playing: boolean;
  /** Call it from a click or a key press, so the browser lets sound play. */
  play(): void;
  pause(): void;
  toggle(): void;
  seek(frame: number): void;
}

export interface PlayerProps extends PlayerOptions {
  className?: string | undefined;
  /** The player fills this box; give it a size. */
  style?: CSSProperties | undefined;
  ref?: Ref<PlayerHandle> | undefined;
}

type Callbacks = Pick<
  PlayerOptions,
  'onFrame' | 'onPlayingChange' | 'onMetadata' | 'onError' | 'onReady'
>;

/**
 * A composition of a kadra site, playing in this page: `createPlayer()` as a component.
 * A new `src` loads the site again; other props apply as they change.
 */
export function Player({ className, style, ref, ...options }: PlayerProps) {
  const box = useRef<HTMLDivElement>(null);
  const controller = useRef<PlayerController | null>(null);
  // The latest callbacks, so a new function on each render does not reach the page.
  const callbacks = useRef<Callbacks>(options);
  const { src, composition, props, media, loop, everyFrame, volume, muted } = options;
  const firstFrame = useRef(options.frame);
  const settings: PlayerUpdate & { composition: string } = {
    composition,
    props,
    media,
    loop,
    everyFrame,
    volume,
    muted,
  };
  const latestSettings = useRef(settings);
  // Before the effects below, which read them.
  useLayoutEffect(() => {
    callbacks.current = options;
    latestSettings.current = settings;
  });

  useEffect(() => {
    const element = box.current;
    if (!element) return;
    const created = createPlayer(element, {
      ...latestSettings.current,
      src,
      frame: firstFrame.current,
      onFrame: (frame) => callbacks.current.onFrame?.(frame),
      onPlayingChange: (playing) => callbacks.current.onPlayingChange?.(playing),
      onMetadata: (metadata) => callbacks.current.onMetadata?.(metadata),
      onError: (message) => callbacks.current.onError?.(message),
      onReady: (compositions) => callbacks.current.onReady?.(compositions),
    });
    controller.current = created;
    return () => {
      created.destroy();
      controller.current = null;
    };
  }, [src]);

  useEffect(() => {
    controller.current?.update(latestSettings.current);
  }, [composition, props, media, loop, everyFrame, volume, muted]);

  useImperativeHandle(
    ref,
    () => ({
      get frame() {
        return controller.current?.frame ?? 0;
      },
      get playing() {
        return controller.current?.playing ?? false;
      },
      play: () => controller.current?.play(),
      pause: () => controller.current?.pause(),
      toggle: () => controller.current?.toggle(),
      seek: (frame) => controller.current?.seek(frame),
    }),
    [],
  );

  return <div ref={box} className={className} style={style} />;
}
