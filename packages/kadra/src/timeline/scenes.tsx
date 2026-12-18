import {
  Children,
  createContext,
  isValidElement,
  useContext,
  type CSSProperties,
  type ReactElement,
  type ReactNode,
} from 'react';
import { ease, type Easing } from '../animation/easing.ts';
import { useFrameState, useSequenceRange } from './context.ts';
import { Layer } from './layer.tsx';
import { Sequence } from './sequence.tsx';

/** The side a scene comes in from. */
export type SceneSide = 'left' | 'right' | 'top' | 'bottom';

/**
 * How a scene comes in over the one before it, during the last `frames` frames of that
 * scene. Plain data, so it can be stored with a project as JSON.
 *
 * - `crossfade`: the new scene fades in over the old one.
 * - `slide`: the new scene slides in over the old one from `from`.
 * - `push`: the new scene slides in from `from` and pushes the old one out.
 * - `wipe`: an edge moving from `from` uncovers the new scene.
 * - `custom`: the scenes only overlap; they animate themselves with `useSceneTransition()`.
 */
export type SceneTransition =
  | { type: 'crossfade'; frames: number; easing?: Easing | undefined }
  | {
      type: 'slide' | 'push' | 'wipe';
      frames: number;
      /** Default: `'right'`. */
      from?: SceneSide | undefined;
      easing?: Easing | undefined;
    }
  | { type: 'custom'; frames: number; easing?: Easing | undefined };

export interface SceneProps {
  /** Frames the scene is on screen, the overlaps with its neighbours included. */
  duration: number;
  /** How the scene comes in over the one before it. Default: a cut. */
  transition?: SceneTransition | undefined;
  className?: string | undefined;
  style?: CSSProperties | undefined;
  children?: ReactNode;
}

/** Where a scene is in its transitions: each value goes from 0 to 1. */
export interface SceneTransitionState {
  /** How far the scene has come in: below 1 only while it comes in. */
  readonly entering: number;
  /** How far the next scene has come in over this one: above 0 only while it does. */
  readonly leaving: number;
}

const TRANSITION_TYPES = new Set(['crossfade', 'slide', 'push', 'wipe', 'custom']);
const SIDES = new Set(['left', 'right', 'top', 'bottom']);
const STILL: SceneTransitionState = { entering: 1, leaving: 0 };
const TransitionContext = createContext<SceneTransitionState | null>(null);

/**
 * One scene of `<Scenes>`. It renders only as a child of `<Scenes>`, which places it in
 * time after the scene before it.
 */
export function Scene({ duration }: SceneProps): ReactNode {
  throw new Error(`<Scene duration={${String(duration)}}> must be a direct child of <Scenes>`);
}

/**
 * Plays its `<Scene>` children one after another, each on a full-frame layer. A scene with a
 * `transition` starts that many frames before the one before it ends, and comes in over it.
 */
export function Scenes({ children }: { children?: ReactNode }) {
  const { frame } = useFrameState('<Scenes>');
  const { start: offset } = useSequenceRange('<Scenes>');
  const scenes = sceneChildren(children);
  const placed = placeScenes(scenes.map(({ props }) => props));
  const local = frame - offset;
  return scenes.map(({ key, props }, index) => {
    const place = placed[index];
    if (!place) return null;
    const state = transitionState(placed, index, local);
    const next = placed[index + 1]?.transition;
    const style = {
      ...props.style,
      ...(state.entering < 1 && props.transition
        ? enterStyle(props.transition, state.entering)
        : {}),
      ...(state.leaving > 0 && next ? leaveStyle(next, state.leaving) : {}),
    };
    return (
      <Sequence key={key ?? index} from={place.from} duration={props.duration}>
        <TransitionContext value={state}>
          <Layer className={props.className} style={style}>
            {props.children}
          </Layer>
        </TransitionContext>
      </Sequence>
    );
  });
}

/** Where the enclosing `<Scene>` is in its transitions. */
export function useSceneTransition(): SceneTransitionState {
  useFrameState('useSceneTransition()');
  return useContext(TransitionContext) ?? STILL;
}

/** The frames that `<Scenes>` with these scenes lasts: their durations less the overlaps. */
export function scenesDuration(
  scenes: readonly Pick<SceneProps, 'duration' | 'transition'>[],
): number {
  const placed = placeScenes(scenes);
  const last = placed.at(-1);
  return last ? last.from + last.duration : 0;
}

interface PlacedScene {
  readonly from: number;
  readonly duration: number;
  readonly transition: SceneTransition | undefined;
}

function sceneChildren(children: ReactNode): { key: string | null; props: SceneProps }[] {
  return Children.toArray(children).map((child) => {
    if (!isValidElement(child) || child.type !== Scene) {
      throw new Error('<Scenes> takes only <Scene> children');
    }
    const element = child as ReactElement<SceneProps>;
    return { key: element.key, props: element.props };
  });
}

/** Checks every scene and gives each its first frame within `<Scenes>`. */
function placeScenes(
  scenes: readonly Pick<SceneProps, 'duration' | 'transition'>[],
): PlacedScene[] {
  const placed: PlacedScene[] = [];
  let end = 0;
  for (const [index, { duration, transition }] of scenes.entries()) {
    const name = `Scene ${String(index + 1)}`;
    if (!(Number.isInteger(duration) && duration > 0)) {
      throw new RangeError(`${name}: duration must be a positive integer, got ${String(duration)}`);
    }
    const overlap = transition ? checkTransition(name, transition) : 0;
    const before = placed[index - 1];
    if (overlap > 0 && !before) {
      throw new RangeError(`${name}: the first scene has nothing to come in over`);
    }
    if (before) {
      const enters = before.transition?.frames ?? 0;
      if (overlap + enters > before.duration) {
        throw new RangeError(
          `${name}: its ${String(overlap)}-frame transition and the one before ` +
            `(${String(enters)} frames) do not fit in the ${String(before.duration)} frames ` +
            `of scene ${String(index)}`,
        );
      }
    }
    if (overlap > duration) {
      throw new RangeError(
        `${name}: a ${String(overlap)}-frame transition is longer than the scene`,
      );
    }
    const from = end - overlap;
    placed.push({ from, duration, transition });
    end = from + duration;
  }
  return placed;
}

function checkTransition(name: string, transition: SceneTransition): number {
  if (!TRANSITION_TYPES.has(transition.type)) {
    throw new RangeError(
      `${name}: unknown transition "${transition.type}"; ` +
        'kadra has crossfade, slide, push, wipe and custom',
    );
  }
  const { frames } = transition;
  if (!(Number.isInteger(frames) && frames >= 0)) {
    throw new RangeError(
      `${name}: transition frames must be a whole number, 0 or more, got ${String(frames)}`,
    );
  }
  if ('from' in transition && transition.from !== undefined && !SIDES.has(transition.from)) {
    throw new RangeError(
      `${name}: a transition comes from left, right, top or bottom, not "${transition.from}"`,
    );
  }
  return frames;
}

/**
 * Progress through an overlap of `frames` frames, at frame `n` of it: it never shows a
 * frame of nothing new, nor one already finished.
 */
export function overlapProgress(n: number, frames: number, easing: Easing = 'ease-in-out'): number {
  return ease(easing, (n + 1) / (frames + 1));
}

function transitionState(
  placed: readonly PlacedScene[],
  index: number,
  frame: number,
): SceneTransitionState {
  const scene = placed[index];
  const next = placed[index + 1];
  if (!scene) return STILL;
  const into = frame - scene.from;
  const enters = scene.transition?.frames ?? 0;
  const entering =
    scene.transition && into < enters ? overlapProgress(into, enters, scene.transition.easing) : 1;
  const leaving =
    next?.transition && frame >= next.from
      ? overlapProgress(frame - next.from, next.transition.frames, next.transition.easing)
      : 0;
  return { entering, leaving };
}

const percent = (value: number) => `${String(Math.round(value * 1e4) / 100)}%`;

/** How far off the frame, and in which direction, a scene that comes from `side` starts. */
function offset(side: SceneSide, distance: number): string {
  switch (side) {
    case 'left':
      return `translateX(${percent(-distance)})`;
    case 'right':
      return `translateX(${percent(distance)})`;
    case 'top':
      return `translateY(${percent(-distance)})`;
    case 'bottom':
      return `translateY(${percent(distance)})`;
  }
}

function enterStyle(transition: SceneTransition, progress: number): CSSProperties {
  switch (transition.type) {
    case 'crossfade':
      return { opacity: progress };
    case 'slide':
    case 'push':
      return { transform: offset(transition.from ?? 'right', 1 - progress) };
    case 'wipe': {
      const hidden = percent(1 - progress);
      const insets: Record<SceneSide, string> = {
        right: `inset(0 0 0 ${hidden})`,
        left: `inset(0 ${hidden} 0 0)`,
        top: `inset(0 0 ${hidden} 0)`,
        bottom: `inset(${hidden} 0 0 0)`,
      };
      return { clipPath: insets[transition.from ?? 'right'] };
    }
    case 'custom':
      return {};
  }
}

const OPPOSITE: Readonly<Record<SceneSide, SceneSide>> = {
  left: 'right',
  right: 'left',
  top: 'bottom',
  bottom: 'top',
};

/** How the old scene moves while `next` comes in over it: only a push moves it. */
function leaveStyle(next: SceneTransition, progress: number): CSSProperties {
  if (next.type !== 'push') return {};
  return { transform: offset(OPPOSITE[next.from ?? 'right'], progress) };
}
