import { describe, expect, it } from 'vitest';
import type { Site } from './bundle.ts';
import { renderStill } from './render-still.ts';

// Checked before any browser starts, so these need no Chrome.
const site: Site = {
  url: 'http://127.0.0.1:1/',
  dir: '/nowhere',
  dispose: () => Promise.resolve(),
};

describe('renderStill options', () => {
  it('needs a positive hold timeout', async () => {
    for (const holdTimeoutMs of [0, -1, Number.NaN]) {
      await expect(renderStill({ site, composition: 'any', holdTimeoutMs })).rejects.toThrow(
        `holdTimeoutMs must be a positive number, got ${String(holdTimeoutMs)}`,
      );
    }
  });

  it('accepts only plain JSON data', async () => {
    for (const props of [
      { at: new Date(0) },
      { onDone: () => undefined },
      { list: [1, undefined] },
      { nested: { missing: undefined } },
      { big: Number.NaN },
    ]) {
      await expect(renderStill({ site, composition: 'any', props })).rejects.toThrow(
        'Props must be plain JSON data: no functions, dates, Maps, undefined or NaN',
      );
    }
  });
});
