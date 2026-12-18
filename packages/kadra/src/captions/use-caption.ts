import { useFrame, useTimeline } from '../timeline/hooks.ts';
import { captionAt, wordAt, type Caption } from './captions.ts';

/** The caption on screen, and the word being spoken when the captions time words. */
export interface CurrentCaption extends Caption {
  /** Index in `words` of the word being spoken, or of the last one spoken. */
  readonly word: number | undefined;
}

/**
 * The caption on screen at this frame, counting time from the start of the enclosing
 * Sequence, so captions line up with a clip placed in the same Sequence.
 */
export function useCaption(captions: readonly Caption[]): CurrentCaption | undefined {
  const frame = useFrame();
  const { fps } = useTimeline();
  const time = frame / fps;
  const caption = captionAt(captions, time);
  return caption ? { ...caption, word: wordAt(caption, time) } : undefined;
}
