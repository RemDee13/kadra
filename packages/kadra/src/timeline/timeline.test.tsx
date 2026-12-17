import type { ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { FrameRoot } from '../runtime/frame-root.tsx';
import { HoldRegistry } from '../runtime/holds.ts';
import { defineComposition } from './composition.ts';
import { useFrame, useTimeline } from './hooks.ts';
import { Layer } from './layer.tsx';
import { Sequence } from './sequence.tsx';

const METADATA = { width: 640, height: 360, fps: 30, durationInFrames: 100 };

/** Static markup of `scene` at `frame`, inside the frame root's wrapper div. */
function renderAt(frame: number, scene: () => ReactNode): string {
  const composition = defineComposition({
    id: 'test',
    component: scene,
    defaultProps: {},
    metadata: METADATA,
  });
  const html = renderToStaticMarkup(
    <FrameRoot
      composition={composition}
      props={{}}
      metadata={METADATA}
      frame={frame}
      holds={new HoldRegistry()}
      onError={() => undefined}
    />,
  );
  const inner = /^<div style="[^"]*">(.*)<\/div>$/s.exec(html)?.[1];
  if (inner === undefined) throw new Error(`Unexpected markup: ${html}`);
  return inner;
}

function FrameNumber({ label = 'f' }: { label?: string }) {
  return `${label}${String(useFrame())};`;
}

describe('FrameRoot', () => {
  it('sizes the frame and counts frames from the composition start', () => {
    const composition = defineComposition({
      id: 'size',
      component: () => <FrameNumber />,
      defaultProps: {},
      metadata: METADATA,
    });
    const html = renderToStaticMarkup(
      <FrameRoot
        composition={composition}
        props={{}}
        metadata={METADATA}
        frame={42}
        holds={new HoldRegistry()}
        onError={() => undefined}
      />,
    );
    expect(html).toBe(
      '<div style="position:relative;width:640px;height:360px;overflow:hidden">f42;</div>',
    );
  });

  it.each([-1, 100, 1.5])('rejects frame %s outside the composition', (frame) => {
    expect(() => renderAt(frame, () => null)).toThrow(/has frames 0…99/);
  });
});

describe('Sequence', () => {
  const scene = () => (
    <Sequence from={10} duration={20}>
      <FrameNumber />
    </Sequence>
  );

  it('shows its children only during its frames', () => {
    expect(renderAt(9, scene)).toBe('');
    expect(renderAt(10, scene)).toBe('f0;');
    expect(renderAt(29, scene)).toBe('f19;');
    expect(renderAt(30, scene)).toBe('');
  });

  it('lasts until the enclosing sequence ends without a duration', () => {
    const open = () => (
      <Sequence from={90}>
        <FrameNumber />
      </Sequence>
    );
    expect(renderAt(99, open)).toBe('f9;');
  });

  it('adds up the offsets of nested sequences and ends with the outer one', () => {
    const nested = () => (
      <Sequence from={10} duration={20}>
        <FrameNumber label="outer" />
        <Sequence from={5} duration={100}>
          <FrameNumber label="inner" />
        </Sequence>
      </Sequence>
    );
    expect(renderAt(14, nested)).toBe('outer4;');
    expect(renderAt(15, nested)).toBe('outer5;inner0;');
    expect(renderAt(29, nested)).toBe('outer19;inner14;');
    expect(renderAt(30, nested)).toBe('');
  });

  it('starts before its parent with a negative from', () => {
    const trimmed = () => (
      <Sequence from={10}>
        <Sequence from={-5} duration={10}>
          <FrameNumber />
        </Sequence>
      </Sequence>
    );
    expect(renderAt(10, trimmed)).toBe('f5;');
    expect(renderAt(14, trimmed)).toBe('f9;');
    expect(renderAt(15, trimmed)).toBe('');
  });

  it('adds nothing to the markup', () => {
    const plain = () => (
      <Sequence>
        <span>a</span>
      </Sequence>
    );
    expect(renderAt(0, plain)).toBe('<span>a</span>');
  });

  it.each([
    [{ from: 1.5 }, 'from must be an integer'],
    [{ duration: 0 }, 'duration must be a positive integer'],
    [{ duration: 2.5 }, 'duration must be a positive integer'],
  ])('rejects %j', (props, message) => {
    expect(() => renderAt(0, () => <Sequence {...props} />)).toThrow(message);
  });
});

describe('useTimeline', () => {
  it('reports the composition, the absolute frame and the enclosing sequence', () => {
    function Probe() {
      return JSON.stringify(useTimeline());
    }
    const html = renderAt(25, () => (
      <Sequence from={20} duration={30}>
        <Probe />
      </Sequence>
    ));
    expect(JSON.parse(html.replaceAll('&quot;', '"'))).toEqual({
      compositionId: 'test',
      width: 640,
      height: 360,
      fps: 30,
      durationInFrames: 100,
      frame: 25,
      sequence: { from: 20, duration: 30 },
    });
  });
});

describe('hooks outside a composition', () => {
  it('fail with a clear message', () => {
    expect(() => renderToStaticMarkup(<FrameNumber />)).toThrow(
      'useFrame() must be used inside a kadra composition',
    );
    expect(() => renderToStaticMarkup(<Sequence />)).toThrow(
      '<Sequence> must be used inside a kadra composition',
    );
  });
});

describe('Layer', () => {
  it('fills the frame and keeps its own props and style', () => {
    expect(
      renderAt(0, () => (
        <>
          <Layer />
          <Layer className="top" style={{ zIndex: 2, inset: 10 }}>
            x
          </Layer>
        </>
      )),
    ).toBe(
      '<div style="position:absolute;inset:0"></div>' +
        '<div class="top" style="position:absolute;inset:10px;z-index:2">x</div>',
    );
  });
});
