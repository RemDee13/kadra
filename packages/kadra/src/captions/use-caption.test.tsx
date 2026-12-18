import type { ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it } from 'vitest';
import { FrameRoot } from '../runtime/frame-root.tsx';
import { HoldRegistry } from '../runtime/holds.ts';
import { defineComposition } from '../timeline/composition.ts';
import { Sequence } from '../timeline/sequence.tsx';
import { parseCaptions } from './captions.ts';
import { useCaption } from './use-caption.ts';

const METADATA = { width: 640, height: 360, fps: 30, durationInFrames: 300 };

function renderAt(frame: number, scene: () => ReactNode): string {
  const composition = defineComposition({
    id: 'captions',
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
  ).replace(/^<div style="[^"]*">(.*)<\/div>$/s, '$1');
}

const captions = parseCaptions(
  'WEBVTT\n\n00:00.500 --> 00:01.500\nOne <00:01.000>two\n\n00:02.000 --> 00:03.000\nThree\n',
);

function Shown() {
  const caption = useCaption(captions);
  if (!caption) return '-';
  return `${caption.text}@${String(caption.word ?? 'none')}`;
}

it('shows the caption of the frame, with the word being spoken', () => {
  expect(renderAt(14, () => <Shown />)).toBe('-');
  expect(renderAt(15, () => <Shown />)).toBe('One two@0');
  expect(renderAt(30, () => <Shown />)).toBe('One two@1');
  expect(renderAt(45, () => <Shown />)).toBe('-');
  expect(renderAt(60, () => <Shown />)).toBe('Three@none');
});

it('counts time from the start of the enclosing Sequence', () => {
  const later = () => (
    <Sequence from={100}>
      <Shown />
    </Sequence>
  );
  expect(renderAt(115, later)).toBe('One two@0');
});
