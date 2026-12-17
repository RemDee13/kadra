import { defineComposition } from '@kadra/core';

// Top-level await: the entry finishes after the page's load event.
await new Promise((resolve) => setTimeout(resolve, 300));

export default defineComposition({
  id: 'slow-start',
  component: () => null,
  defaultProps: {},
  metadata: { width: 8, height: 8, fps: 1, durationInFrames: 1 },
});
