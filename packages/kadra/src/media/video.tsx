import {
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ComponentProps,
} from 'react';
import { sitePath } from '../preview/site-path.ts';
import { MediaModeContext, type MediaMode } from '../runtime/media-mode.ts';
import { useHold } from '../runtime/use-hold.ts';
import { useSound, type SoundOptions } from './audio.tsx';
import { BrowserVideo } from './browser-video.ts';
import { useClipTime, type ClipTiming } from './clip.ts';

// Must match VIDEO_SEGMENT in node/server.ts.
const VIDEO_SEGMENT = '@video';
// A browser shows the frame that starts at or before the time it is at; ffmpeg's pick is
// the last one that starts before the middle of the composition's frame.
const BEFORE_S = 0.0001;

async function fetchFrame(src: string, before: number): Promise<ImageData> {
  const path = sitePath(src, document.baseURI);
  const url = `./${VIDEO_SEGMENT}?src=${encodeURIComponent(path)}&before=${String(before)}`;
  const response = await fetch(url);
  if (!response.ok) throw new Error(`Video ${src}: ${await response.text()}`);
  const width = Number(response.headers.get('x-kadra-width'));
  const height = Number(response.headers.get('x-kadra-height'));
  const pixels = new Uint8ClampedArray(await response.arrayBuffer());
  return new ImageData(pixels, width, height);
}

type Loaded = { key: string; frame: ImageData } | { key: string; error: unknown };

/** The frame ffmpeg decodes on the server, held until it is in; `null` when not `enabled`. */
function useServerFrame(
  src: string,
  timing: ClipTiming,
  enabled: boolean,
  caller: string,
): ImageData | null {
  const { sourceTime, halfFrame } = useClipTime(caller, timing);
  // The source frame shown is the last one that starts before the middle of this frame,
  // as ffmpeg's fps filter picks it.
  const before = sourceTime + halfFrame;
  const key = `${src}\n${String(before)}`;
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const pending = enabled && loaded?.key !== key;
  useHold(`Video ${src} at ${sourceTime.toFixed(3)} s`, pending);
  useEffect(() => {
    if (!pending) return;
    let current = true;
    fetchFrame(src, before).then(
      (frame) => {
        if (current) setLoaded({ key, frame });
      },
      (error: unknown) => {
        if (current) setLoaded({ key, error });
      },
    );
    return () => {
      current = false;
    };
  }, [pending, key, src, before]);
  if (!enabled) return null;
  if (loaded && 'error' in loaded) {
    if (!pending) throw loaded.error;
    return null;
  }
  return loaded?.frame ?? null;
}

type Settled =
  | { key: string; video: BrowserVideo; failed: false }
  | { key: string; video: BrowserVideo; failed: true; error: unknown };

/**
 * The browser's video element once it shows the current frame, held until then; `null`
 * while it gets there, and when not `enabled`.
 */
function useBrowserFrame(
  src: string,
  timing: ClipTiming,
  media: MediaMode,
  enabled: boolean,
  caller: string,
): { video: HTMLVideoElement; key: string } | null {
  const { sourceTime, halfFrame, speed } = useClipTime(caller, timing);
  const time = Math.max(0, sourceTime + halfFrame - BEFORE_S);
  const key = `${src}\n${String(time)}\n${String(media.live)}`;
  const [settled, setSettled] = useState<Settled | null>(null);
  // A video put away while disabled is not shown again.
  if (!enabled && settled !== null) setSettled(null);
  const pending = enabled && settled?.key !== key;
  useHold(`Video ${src} at ${sourceTime.toFixed(3)} s`, pending);
  const video = useRef<BrowserVideo | null>(null);
  useLayoutEffect(
    () => () => {
      video.current?.dispose();
      video.current = null;
    },
    [],
  );
  useLayoutEffect(() => {
    if (!enabled) {
      video.current?.dispose();
      video.current = null;
      return;
    }
    if (!pending) return;
    const url = new URL(src, document.baseURI).href;
    let current = video.current;
    if (current?.src !== url) {
      current?.dispose();
      current = new BrowserVideo(url);
      video.current = current;
    }
    const shown = current;
    let active = true;
    shown.settle(time, speed, media.live).then(
      () => {
        if (active) setSettled({ key, video: shown, failed: false });
      },
      (error: unknown) => {
        if (active) setSettled({ key, video: shown, failed: true, error });
      },
    );
    return () => {
      active = false;
    };
  }, [enabled, pending, key, src, time, speed, media.live]);
  // The same object until the next frame settles, so drawing from it runs once per frame.
  const shown = useMemo(
    () => (settled && !settled.failed ? { video: settled.video.element, key: settled.key } : null),
    [settled],
  );
  if (!enabled || pending || !settled) return null;
  if (settled.failed) throw settled.error;
  return shown;
}

/**
 * The frame of a video for the current frame of the composition, to draw yourself:
 * decoded by ffmpeg, or by the browser in a player that plays media there. While the next
 * one loads it returns the previous one, and the frame is held until the right one is in.
 */
export function useVideoFrame(src: string, timing: ClipTiming = {}): ImageData | null {
  const media = useContext(MediaModeContext);
  const browser = media.source === 'browser';
  const frame = useServerFrame(src, timing, !browser, 'useVideoFrame()');
  const shown = useBrowserFrame(src, timing, media, browser, 'useVideoFrame()');
  const fromBrowser = useMemo(() => (shown ? pixelsOf(shown.video, src) : null), [shown, src]);
  // The previous frame while the next one loads, as the server path does.
  const [last, setLast] = useState<ImageData | null>(null);
  if (browser && fromBrowser && fromBrowser !== last) setLast(fromBrowser);
  return browser ? (fromBrowser ?? last) : frame;
}

function pixelsOf(video: HTMLVideoElement, src: string): ImageData {
  const canvas = new OffscreenCanvas(video.videoWidth, video.videoHeight);
  const context = canvas.getContext('2d', { colorSpace: 'srgb' });
  if (!context) throw new Error(`Video ${src}: no 2D context to read the frame with`);
  context.drawImage(video, 0, 0);
  return context.getImageData(0, 0, canvas.width, canvas.height, { colorSpace: 'srgb' });
}

export type VideoProps = SoundOptions &
  Omit<ComponentProps<'canvas'>, 'width' | 'height' | 'children'> & { src: string };

/**
 * A video drawn on a canvas at its own size; size it with CSS, e.g. `object-fit`. Its
 * sound goes into the mix unless `muted`.
 */
export function Video({ src, trimStart, speed, volume, muted, ...canvas }: VideoProps) {
  const media = useContext(MediaModeContext);
  const browser = media.source === 'browser';
  const timing = { trimStart, speed };
  const frame = useServerFrame(src, timing, !browser, '<Video>');
  const shown = useBrowserFrame(src, timing, media, browser, '<Video>');
  useSound('<Video>', src, { trimStart, speed, volume, muted });
  const ref = useRef<HTMLCanvasElement>(null);
  useLayoutEffect(() => {
    const element = ref.current;
    const width = frame?.width ?? shown?.video.videoWidth;
    const height = frame?.height ?? shown?.video.videoHeight;
    if (!element || width === undefined || height === undefined) return;
    if (element.width !== width) element.width = width;
    if (element.height !== height) element.height = height;
    const context = element.getContext('2d', { colorSpace: 'srgb' });
    if (!context) throw new Error(`Video ${src}: the canvas has no 2D context`);
    if (frame) {
      context.putImageData(frame, 0, 0);
    } else if (shown) {
      context.clearRect(0, 0, width, height);
      context.drawImage(shown.video, 0, 0);
    }
  }, [frame, shown, src]);
  return <canvas {...canvas} ref={ref} />;
}
