import { useFrameState, useSequenceRange } from './context.ts';

export interface Timeline {
  readonly compositionId: string;
  readonly width: number;
  readonly height: number;
  readonly fps: number;
  readonly durationInFrames: number;
  /** Frame from the start of the composition. */
  readonly frame: number;
  /** Where the enclosing Sequence starts in the composition and how many frames it shows. */
  readonly sequence: { readonly from: number; readonly duration: number };
}

/** The current frame, counted from the start of the enclosing Sequence. */
export function useFrame(): number {
  const { frame } = useFrameState('useFrame()');
  const { start } = useSequenceRange('useFrame()');
  return frame - start;
}

export function useTimeline(): Timeline {
  const { compositionId, metadata, frame } = useFrameState('useTimeline()');
  const { start, end } = useSequenceRange('useTimeline()');
  return {
    compositionId,
    width: metadata.width,
    height: metadata.height,
    fps: metadata.fps,
    durationInFrames: metadata.durationInFrames,
    frame,
    sequence: { from: start, duration: end - start },
  };
}
