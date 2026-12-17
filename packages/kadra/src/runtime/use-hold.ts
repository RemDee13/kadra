import { createContext, useContext, useLayoutEffect } from 'react';
import type { HoldRegistry } from './holds.ts';

export const HoldContext = createContext<HoldRegistry | null>(null);

/**
 * Keeps the frame from being captured while `active` is true, e.g. until an asset has
 * loaded. To fail the render instead, throw from the component.
 */
export function useHold(label: string, active: boolean): void {
  const holds = useContext(HoldContext);
  if (!holds) throw new Error('useHold() must be used inside a kadra composition');
  // A layout effect runs in the same commit as the change, before anything can be painted,
  // so a hold handed over between two components never leaves a moment with no hold.
  useLayoutEffect(() => {
    if (!active) return;
    const id = holds.add(label);
    return () => {
      holds.remove(id);
    };
  }, [holds, label, active]);
}
