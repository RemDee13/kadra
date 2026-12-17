import { createContext, useContext } from 'react';
import type { CompositionMetadata } from './composition.ts';

export interface FrameState {
  readonly compositionId: string;
  readonly metadata: CompositionMetadata;
  /** Frame from the start of the composition. */
  readonly frame: number;
}

/** Frames of the enclosing Sequence, from the start of the composition; `end` is exclusive. */
export interface SequenceRange {
  readonly start: number;
  readonly end: number;
}

export const FrameContext = createContext<FrameState | null>(null);
export const SequenceContext = createContext<SequenceRange | null>(null);

export function useFrameState(caller: string): FrameState {
  const state = useContext(FrameContext);
  if (!state) throw new Error(`${caller} must be used inside a kadra composition`);
  return state;
}

export function useSequenceRange(caller: string): SequenceRange {
  const range = useContext(SequenceContext);
  if (!range) throw new Error(`${caller} must be used inside a kadra composition`);
  return range;
}
