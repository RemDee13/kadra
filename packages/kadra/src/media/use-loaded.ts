import { useEffect, useReducer } from 'react';
import { useHold } from '../runtime/use-hold.ts';

type Entry =
  | { status: 'pending'; promise: Promise<unknown> }
  | { status: 'done'; value: unknown }
  | { status: 'failed'; error: unknown };

// One load per key for the life of the page: every frame of a render shows the same
// images and fonts, so they load once, not once per frame.
const entries = new Map<string, Entry>();

function entryFor(key: string, load: () => Promise<unknown>): Entry {
  let entry = entries.get(key);
  if (!entry) {
    const pending: Entry = {
      status: 'pending',
      promise: load().then(
        (value) => {
          entries.set(key, { status: 'done', value });
        },
        (error: unknown) => {
          entries.set(key, { status: 'failed', error });
        },
      ),
    };
    entry = pending;
    entries.set(key, entry);
  }
  return entry;
}

/**
 * The result of `load`, holding the frame while it runs; `null` until then. A failed load
 * is thrown during render, so the frame fails with its message.
 */
export function useLoaded<T>(label: string, key: string, load: () => Promise<T>): T | null {
  const entry = entryFor(key, load);
  const [, rerender] = useReducer((count: number) => count + 1, 0);
  useHold(label, entry.status === 'pending');
  useEffect(() => {
    if (entry.status !== 'pending') return;
    let mounted = true;
    void entry.promise.then(() => {
      if (mounted) rerender();
    });
    return () => {
      mounted = false;
    };
  }, [entry]);
  if (entry.status === 'failed') throw entry.error;
  return entry.status === 'done' ? (entry.value as T) : null;
}
