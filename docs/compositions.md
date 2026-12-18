# Compositions and time

## A composition

`defineComposition` turns a React component into something kadra can render:

```tsx
import { defineComposition } from 'kadra-video';

export default defineComposition({
  id: 'lower-third',
  component: LowerThird,
  defaultProps: { name: 'Anna Petrova', role: 'Lead engineer' },
  metadata: { width: 1920, height: 1080, fps: 30, durationInFrames: 150 },
});
```

- `id` names the composition on the command line and in the API. It starts with a letter or a digit and has only letters, digits, `-` and `_`.
- `component` is any React component. It receives the props.
- `defaultProps` are the props when none are given. The props given to a render are merged over them, one level deep.
- `metadata` is the size in pixels, the frame rate and the length in frames. Width, height and length are positive whole numbers; the frame rate is any positive number, such as `29.97`.

The entry file exports one composition or an array of them, with different ids:

```ts
export default [intro, lowerThird, outro];
```

### Size and length from the props

`metadata` may be a function of the props, also an async one. kadra calls it with the merged props before it renders, so the length can follow the content:

```ts
defineComposition({
  id: 'slideshow',
  component: Slideshow,
  defaultProps: { slides: ['a.jpg', 'b.jpg'], secondsPerSlide: 3 },
  metadata: ({ slides, secondsPerSlide }) => ({
    width: 1920,
    height: 1080,
    fps: 30,
    durationInFrames: slides.length * secondsPerSlide * 30,
  }),
});
```

### Props are JSON

Props travel from Node to Chrome as JSON. They may hold strings, numbers, booleans, `null`, arrays and plain objects; kadra refuses functions, dates, `Map`s, `undefined` and `NaN` with an error. Pass a date as an ISO string, and a file as a URL.

## Every frame on its own

kadra renders a video in several Chrome tabs at once, and a tab may draw frame 120 before frame 3. A frame must therefore depend only on the frame number and the props, never on what an earlier frame did. Keep animation state out of `useState` and effects: compute it from `useFrame()`.

## `useFrame` and `useTimeline`

`useFrame()` returns the current frame, counted from the start of the enclosing `Sequence`, or of the composition outside any `Sequence`:

```tsx
function Counter() {
  const frame = useFrame();
  return <span>{frame}</span>;
}
```

`useTimeline()` returns everything else about the moment:

| Field | Meaning |
| --- | --- |
| `compositionId` | The id of the composition being rendered |
| `width`, `height`, `fps`, `durationInFrames` | Its metadata, for the props of this render |
| `frame` | The frame from the start of the composition |
| `sequence.from`, `sequence.duration` | Where the enclosing `Sequence` starts in the composition, and how many frames it shows |

## `Sequence`

`Sequence` shows its children during part of the time and restarts their frame count:

```tsx
<>
  <Sequence duration={60}>
    <Title text="Part one" />
  </Sequence>
  <Sequence from={60} duration={90}>
    <Title text="Part two" />
  </Sequence>
</>
```

- `from` is the first frame, counted from the start of the enclosing `Sequence`. It may be negative, which starts the children partway through.
- `duration` is how many frames to show. Without it, the children show until the enclosing `Sequence` ends.
- Inside, `useFrame()` counts from `from`, so `Title` sees frame 0 when it first appears.
- A `Sequence` adds nothing to the page: it is time only, and the layout stays with the children. Sequences nest.

## `Layer`

`Layer` is a `<div>` that fills the frame, with `position: absolute` and `inset: 0`. Layers stack in the order they appear, the last one on top. Its props are those of a `div`, and its `style` is merged over the fill:

```tsx
<>
  <Layer style={{ background: '#14213d' }} />
  <Layer style={{ display: 'grid', placeItems: 'center' }}>
    <h1>On top</h1>
  </Layer>
</>
```

## Styles

A scene is an ordinary web page in Chrome: inline styles, CSS files imported from the entry, CSS modules, SVG, canvas and WebGL all work. The frame has the composition's size, and its background is transparent unless a layer paints one. A render without alpha puts the frame on white.

## Errors

An error thrown while a frame renders fails that frame, and the render stops with a message that names the composition and the frame. To fail on purpose, for example on bad props, throw from the component.
