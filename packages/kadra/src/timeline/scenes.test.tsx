import type { ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { FrameRoot } from '../runtime/frame-root.tsx';
import { HoldRegistry } from '../runtime/holds.ts';
import { defineComposition } from './composition.ts';
import { useFrame } from './hooks.ts';
import {
  overlapProgress,
  Scene,
  Scenes,
  scenesDuration,
  useSceneTransition,
  type SceneTransition,
} from './scenes.tsx';
import { Sequence } from './sequence.tsx';

const METADATA = { width: 640, height: 360, fps: 30, durationInFrames: 200 };

function renderAt(frame: number, scene: () => ReactNode): string {
  const composition = defineComposition({
    id: 'scenes',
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

function Label({ name }: { name: string }) {
  return `${name}${String(useFrame())}`;
}

function three(second?: SceneTransition, third?: SceneTransition) {
  return () => (
    <Scenes>
      <Scene duration={30}>
        <Label name="a" />
      </Scene>
      <Scene duration={40} transition={second}>
        <Label name="b" />
      </Scene>
      <Scene duration={20} transition={third}>
        <Label name="c" />
      </Scene>
    </Scenes>
  );
}

const LAYER = 'position:absolute;inset:0';

describe('Scenes', () => {
  it('cuts from one scene to the next, each counting its own frames', () => {
    const scenes = three();
    expect(renderAt(0, scenes)).toBe(`<div style="${LAYER}">a0</div>`);
    expect(renderAt(29, scenes)).toBe(`<div style="${LAYER}">a29</div>`);
    expect(renderAt(30, scenes)).toBe(`<div style="${LAYER}">b0</div>`);
    expect(renderAt(70, scenes)).toBe(`<div style="${LAYER}">c0</div>`);
    expect(renderAt(90, scenes)).toBe('');
  });

  it('starts a scene early by its transition and fades it in over the one before', () => {
    const scenes = three({ type: 'crossfade', frames: 9, easing: 'linear' });
    expect(renderAt(20, scenes)).toBe(`<div style="${LAYER}">a20</div>`);
    expect(renderAt(21, scenes)).toBe(
      `<div style="${LAYER}">a21</div><div style="${LAYER};opacity:0.1">b0</div>`,
    );
    expect(renderAt(29, scenes)).toBe(
      `<div style="${LAYER}">a29</div><div style="${LAYER};opacity:0.9">b8</div>`,
    );
    expect(renderAt(30, scenes)).toBe(`<div style="${LAYER}">b9</div>`);
    expect(renderAt(61, scenes)).toBe(`<div style="${LAYER}">c0</div>`);
  });

  it('slides, pushes and wipes from the side it is told', () => {
    const at = (transition: SceneTransition) =>
      renderAt(25, three({ ...transition, frames: 9, easing: 'linear' }));
    expect(at({ type: 'slide', frames: 9 })).toBe(
      `<div style="${LAYER}">a25</div><div style="${LAYER};transform:translateX(50%)">b4</div>`,
    );
    expect(at({ type: 'push', frames: 9, from: 'bottom' })).toBe(
      `<div style="${LAYER};transform:translateY(-50%)">a25</div>` +
        `<div style="${LAYER};transform:translateY(50%)">b4</div>`,
    );
    expect(at({ type: 'wipe', frames: 9, from: 'left' })).toBe(
      `<div style="${LAYER}">a25</div><div style="${LAYER};clip-path:inset(0 50% 0 0)">b4</div>`,
    );
    expect(at({ type: 'custom', frames: 9 })).toBe(
      `<div style="${LAYER}">a25</div><div style="${LAYER}">b4</div>`,
    );
  });

  it('tells each scene where it is in its transitions', () => {
    function Progress({ name }: { name: string }) {
      const { entering, leaving } = useSceneTransition();
      return `${name}:${entering.toFixed(2)}/${leaving.toFixed(2)};`;
    }
    const scenes = () => (
      <Scenes>
        <Scene duration={10}>
          <Progress name="a" />
        </Scene>
        <Scene duration={10} transition={{ type: 'custom', frames: 3, easing: 'linear' }}>
          <Progress name="b" />
        </Scene>
      </Scenes>
    );
    expect(renderAt(8, scenes)).toContain('a:1.00/0.50;');
    expect(renderAt(8, scenes)).toContain('b:0.50/0.00;');
    expect(renderAt(12, scenes)).toBe(`<div style="${LAYER}">b:1.00/0.00;</div>`);
    expect(renderAt(0, () => <Progress name="x" />)).toBe('x:1.00/0.00;');
  });

  it('counts frames from the enclosing Sequence', () => {
    const scenes = three({ type: 'crossfade', frames: 10 });
    expect(renderAt(105, () => <Sequence from={100}>{scenes()}</Sequence>)).toBe(
      `<div style="${LAYER}">a5</div>`,
    );
  });

  it('adds up the length, less the overlaps', () => {
    expect(scenesDuration([])).toBe(0);
    expect(
      scenesDuration([
        { duration: 30 },
        { duration: 40, transition: { type: 'crossfade', frames: 10 } },
        { duration: 20, transition: { type: 'wipe', frames: 5 } },
      ]),
    ).toBe(75);
  });

  it('refuses scenes and transitions that cannot play', () => {
    expect(() => renderAt(0, three({ type: 'crossfade', frames: 31 }))).toThrow(
      'Scene 2: its 31-frame transition and the one before (0 frames) do not fit in the 30 frames of scene 1',
    );
    expect(() =>
      renderAt(0, three({ type: 'crossfade', frames: 25 }, { type: 'crossfade', frames: 20 })),
    ).toThrow('Scene 3: its 20-frame transition and the one before (25 frames) do not fit');
    expect(() =>
      scenesDuration([{ duration: 10, transition: { type: 'crossfade', frames: 5 } }]),
    ).toThrow('Scene 1: the first scene has nothing to come in over');
    expect(() =>
      scenesDuration([
        { duration: 10 },
        // @ts-expect-error a type kadra does not have
        { duration: 10, transition: { type: 'zoom', frames: 5 } },
      ]),
    ).toThrow(
      'Scene 2: unknown transition "zoom"; kadra has crossfade, slide, push, wipe and custom',
    );
    expect(() => scenesDuration([{ duration: 1.5 }])).toThrow(
      'Scene 1: duration must be a positive integer, got 1.5',
    );
    expect(() =>
      renderAt(0, () => (
        <Scenes>
          <div />
        </Scenes>
      )),
    ).toThrow('<Scenes> takes only <Scene> children');
    expect(() => renderAt(0, () => <Scene duration={10} />)).toThrow(
      '<Scene duration={10}> must be a direct child of <Scenes>',
    );
  });
});

describe('overlapProgress', () => {
  it('shows neither a frame of nothing new nor one already finished', () => {
    expect(overlapProgress(0, 1, 'linear')).toBe(0.5);
    expect(overlapProgress(0, 3, 'linear')).toBe(0.25);
    expect(overlapProgress(2, 3, 'linear')).toBe(0.75);
  });
});
