import { describe, expect, it } from 'vitest';
import { frameError } from './frame-root.tsx';

describe('frameError', () => {
  it('names the composition and the frame and keeps the cause', () => {
    const cause = new Error('LUT warm.cube: HTTP 404');
    const error = frameError('intro', 42, cause);
    expect(error.message).toBe('Composition "intro", frame 42: LUT warm.cube: HTTP 404');
    expect(error.cause).toBe(cause);
  });

  it('accepts a thrown value that is not an Error', () => {
    expect(frameError('intro', 0, 'boom').message).toBe('Composition "intro", frame 0: boom');
  });
});
