import { useMemo, type ReactNode } from 'react';
import { SequenceContext, useFrameState, useSequenceRange } from './context.ts';

export interface SequenceProps {
  /** First frame, counted from the start of the enclosing Sequence. May be negative. */
  from?: number | undefined;
  /** How many frames to show. Default: until the enclosing Sequence ends. */
  duration?: number | undefined;
  children?: ReactNode;
}

/**
 * Shows its children only during its frames and restarts their frame count at `from`.
 * It is time only: it adds nothing to the page, so the layout stays with the children.
 */
export function Sequence({ from = 0, duration, children }: SequenceProps) {
  const parent = useSequenceRange('<Sequence>');
  const { frame } = useFrameState('<Sequence>');
  if (!Number.isInteger(from)) {
    throw new RangeError(`<Sequence> from must be an integer, got ${String(from)}`);
  }
  if (duration !== undefined && !(Number.isInteger(duration) && duration > 0)) {
    throw new RangeError(`<Sequence> duration must be a positive integer, got ${String(duration)}`);
  }
  const start = parent.start + from;
  const end = Math.min(parent.end, duration === undefined ? parent.end : start + duration);
  const range = useMemo(() => ({ start, end }), [start, end]);
  if (frame < start || frame >= end) return null;
  return <SequenceContext value={range}>{children}</SequenceContext>;
}
