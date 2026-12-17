import { useContext, useId, useLayoutEffect } from 'react';
import { SoundContext } from '../runtime/sounds.ts';
import { useFrame } from '../timeline/hooks.ts';
import { useClipTime, type ClipTiming } from './clip.ts';

/** A gain (1 keeps the level), or one per frame counted from the start of the clip. */
export type Volume = number | ((frame: number) => number);

export interface SoundOptions extends ClipTiming {
  /** Default: 1. */
  volume?: Volume | undefined;
  muted?: boolean | undefined;
}

export interface AudioProps extends SoundOptions {
  src: string;
}

/** Registers the sound of a clip for the current frame; the render mixes them all. */
export function useSound(caller: string, src: string, options: SoundOptions): void {
  const sounds = useContext(SoundContext);
  const id = useId();
  const frame = useFrame();
  const { sourceTime, speed } = useClipTime(caller, options);
  const { volume = 1, muted = false } = options;
  const gain = typeof volume === 'function' ? volume(frame) : volume;
  if (!Number.isFinite(gain) || gain < 0) {
    throw new RangeError(`${caller} volume must be 0 or more, got ${String(gain)}`);
  }
  const audible = sounds !== null && !muted && gain > 0;
  useLayoutEffect(() => {
    if (!audible) return;
    // The render reads sounds outside the page, where a relative URL means nothing.
    const url = new URL(src, document.baseURI).href;
    sounds.set({ id, src: url, sourceTime, speed, volume: gain });
    return () => {
      sounds.delete(id);
    };
  }, [audible, sounds, id, src, sourceTime, speed, gain]);
}

/** Sound from a file. It draws nothing; the render mixes it into the output. */
export function Audio({ src, ...options }: AudioProps) {
  useSound('<Audio>', src, options);
  return null;
}
