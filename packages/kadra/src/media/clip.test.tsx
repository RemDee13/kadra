import type { ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { FrameRoot } from '../runtime/frame-root.tsx';
import { HoldRegistry } from '../runtime/holds.ts';
import { defineComposition } from '../timeline/composition.ts';
import { Sequence } from '../timeline/sequence.tsx';
import { Audio } from './audio.tsx';
import { useClipTime, type ClipTiming } from './clip.ts';

const METADATA = { width: 64, height: 48, fps: 30, durationInFrames: 100 };

function renderAt(frame: number, scene: () => ReactNode): string {
  const composition = defineComposition({
    id: 'test',
    component: scene,
    defaultProps: {},
    metadata: METADATA,
  });
  return renderToStaticMarkup(
    <FrameRoot
      composition={composition}
      props={{}}
      metadata={METADATA}
      frame={frame}
      holds={new HoldRegistry()}
      onError={() => undefined}
    />,
  );
}

function SourceTime(timing: ClipTiming) {
  const { sourceTime, halfFrame } = useClipTime('test', timing);
  return `${sourceTime.toFixed(4)}+${halfFrame.toFixed(4)}`;
}

describe('useClipTime', () => {
  it('counts from the start of the Sequence, after the trim, at the speed', () => {
    const html = renderAt(40, () => (
      <Sequence from={30}>
        <SourceTime trimStart={15} speed={2} />
      </Sequence>
    ));
    // (15 + 10 * 2) / 30 s, and half a frame is 1 / 30 s of the source at speed 2.
    expect(html).toContain(`${(35 / 30).toFixed(4)}+${(1 / 30).toFixed(4)}`);
  });

  it('refuses a negative trim and a speed that is not positive', () => {
    expect(() => renderAt(0, () => <SourceTime trimStart={-1} />)).toThrow(
      'test trimStart must be 0 or more, got -1',
    );
    expect(() => renderAt(0, () => <SourceTime speed={0} />)).toThrow(
      'test speed must be a positive number, got 0',
    );
  });
});

describe('Audio', () => {
  it('refuses a volume below 0, from a number or a function', () => {
    expect(() => renderAt(0, () => <Audio src="a.wav" volume={-1} />)).toThrow(
      '<Audio> volume must be 0 or more, got -1',
    );
    expect(() => renderAt(4, () => <Audio src="a.wav" volume={(frame) => frame - 5} />)).toThrow(
      '<Audio> volume must be 0 or more, got -1',
    );
  });

  it('draws nothing', () => {
    expect(renderAt(0, () => <Audio src="a.wav" />)).not.toContain('audio');
  });
});
