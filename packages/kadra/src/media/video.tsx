import { useEffect, useLayoutEffect, useRef, useState, type ComponentProps } from 'react';
import { useHold } from '../runtime/use-hold.ts';
import { useSound, type SoundOptions } from './audio.tsx';
import { useClipTime, type ClipTiming } from './clip.ts';

// Must match VIDEO_SEGMENT in node/server.ts.
const VIDEO_SEGMENT = '@video';

async function fetchFrame(src: string, before: number): Promise<ImageData> {
  const absolute = new URL(src, document.baseURI).href;
  const url = `./${VIDEO_SEGMENT}?src=${encodeURIComponent(absolute)}&before=${String(before)}`;
  const response = await fetch(url);
  if (!response.ok) throw new Error(`Video ${src}: ${await response.text()}`);
  const width = Number(response.headers.get('x-kadra-width'));
  const height = Number(response.headers.get('x-kadra-height'));
  const pixels = new Uint8ClampedArray(await response.arrayBuffer());
  return new ImageData(pixels, width, height);
}

type Loaded = { key: string; frame: ImageData } | { key: string; error: unknown };

/**
 * The frame of a video for the current frame of the composition, decoded by ffmpeg, to
 * draw yourself. While the next one loads it returns the previous one, and the frame is
 * held until the right one is in.
 */
export function useVideoFrame(src: string, timing: ClipTiming = {}): ImageData | null {
  const { sourceTime, halfFrame } = useClipTime('useVideoFrame()', timing);
  // The source frame shown is the last one that starts before the middle of this frame,
  // as ffmpeg's fps filter picks it.
  const before = sourceTime + halfFrame;
  const key = `${src}\n${String(before)}`;
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const pending = loaded?.key !== key;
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
  if (loaded && 'error' in loaded) {
    if (!pending) throw loaded.error;
    return null;
  }
  return loaded?.frame ?? null;
}

export type VideoProps = SoundOptions &
  Omit<ComponentProps<'canvas'>, 'width' | 'height' | 'children'> & { src: string };

/**
 * A video drawn on a canvas at its own size; size it with CSS, e.g. `object-fit`. Its
 * sound goes into the mix unless `muted`.
 */
export function Video({ src, trimStart, speed, volume, muted, ...canvas }: VideoProps) {
  const frame = useVideoFrame(src, { trimStart, speed });
  useSound('<Video>', src, { trimStart, speed, volume, muted });
  const ref = useRef<HTMLCanvasElement>(null);
  useLayoutEffect(() => {
    const element = ref.current;
    if (!element || !frame) return;
    if (element.width !== frame.width) element.width = frame.width;
    if (element.height !== frame.height) element.height = frame.height;
    const context = element.getContext('2d', { colorSpace: 'srgb' });
    if (!context) throw new Error(`Video ${src}: the canvas has no 2D context`);
    context.putImageData(frame, 0, 0);
  }, [frame, src]);
  return <canvas {...canvas} ref={ref} />;
}
