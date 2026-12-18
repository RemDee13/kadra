# Scenes and transitions

`Scenes` plays its `Scene` children one after another, each on a full-frame layer. A scene with a `transition` starts that many frames before the scene before it ends, and comes in over it:

```tsx
import { Scene, Scenes, scenesDuration, defineComposition } from 'kadra-video';

const scenes = [
  { duration: 90 },
  { duration: 120, transition: { type: 'crossfade', frames: 15 } },
  { duration: 90, transition: { type: 'push', frames: 20, from: 'right' } },
] as const;

function Film() {
  return (
    <Scenes>
      <Scene {...scenes[0]}>
        <Intro />
      </Scene>
      <Scene {...scenes[1]}>
        <Interview />
      </Scene>
      <Scene {...scenes[2]}>
        <Credits />
      </Scene>
    </Scenes>
  );
}

export default [
  defineComposition({
    id: 'film',
    component: Film,
    defaultProps: {},
    metadata: { width: 1920, height: 1080, fps: 30, durationInFrames: scenesDuration(scenes) },
  }),
];
```

- `duration` is how many frames the scene is on screen, its overlaps with its neighbours included.
- `scenesDuration(scenes)` adds up the durations less the overlaps: 265 frames here.
- Inside a scene, `useFrame()` counts from the scene's first frame, overlap included, as in a `Sequence`.
- `Scenes` counts from the start of the enclosing `Sequence`, so a run of scenes can start anywhere.
- A scene's `className` and `style` go on its layer. While a transition moves the layer, its `transform`, `opacity` or `clip-path` take the place of yours.
- Every child of `Scenes` must be a `Scene`.

## Transitions

A transition is plain data, so a project can store it as JSON:

| `type` | What happens |
| --- | --- |
| `crossfade` | The new scene fades in over the old one |
| `slide` | The new scene slides in over the old one from `from` |
| `push` | The new scene slides in from `from` and pushes the old one out the other side |
| `wipe` | An edge moving from `from` uncovers the new scene |
| `custom` | The scenes only overlap; they animate themselves with `useSceneTransition()` |

- `frames` is the length of the overlap. `0` is a cut, the same as no transition.
- `from` is `'left'`, `'right'`, `'top'` or `'bottom'`. Default: `'right'`.
- `easing` is any [easing curve](animation.md#easing-curves). Default: `'ease-in-out'`.
- A transition never shows a frame of nothing new, nor one already finished: across an overlap of `n` frames, the progress goes from `1/(n+1)` to `n/(n+1)`.
- A scene's incoming and outgoing transitions must both fit in its duration, and the first scene has none. `Scenes` throws an error that names the scene otherwise.

Sound inside both scenes plays during the overlap. To fade it, give `Audio` or `Video` a volume function.

## `useSceneTransition`

`useSceneTransition()` tells a scene where it is in its transitions, for effects of your own:

```tsx
function Blurred({ children }: { children: ReactNode }) {
  const { entering, leaving } = useSceneTransition();
  const blur = (1 - entering) * 12 + leaving * 12;
  return <Layer style={{ filter: `blur(${String(blur)}px)` }}>{children}</Layer>;
}
```

- `entering` goes from 0 to 1 while the scene comes in, and stays at 1 after.
- `leaving` stays at 0 until the next scene comes in over this one, then goes from 0 to 1.
- Outside a `Scene`, it gives `{ entering: 1, leaving: 0 }`.

With `type: 'custom'`, kadra moves nothing, and the scenes animate themselves this way.
