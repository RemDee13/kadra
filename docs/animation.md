# Animation

Animation in kadra is arithmetic on the frame number: read the frame with `useFrame()`, turn it into a value, and put the value in a style.

## `interpolate`

`interpolate(input, inputRange, outputRange, options?)` maps a number from one range onto another, segment by segment:

```tsx
import { interpolate, useFrame, useTimeline } from 'kadra-video';

function FadeInOut({ children }: { children: React.ReactNode }) {
  const frame = useFrame();
  const { durationInFrames } = useTimeline();
  const opacity = interpolate(
    frame,
    [0, 15, durationInFrames - 15, durationInFrames - 1],
    [0, 1, 1, 0],
  );
  return <div style={{ opacity }}>{children}</div>;
}
```

- `inputRange` and `outputRange` have the same length, at least 2. `inputRange` is strictly increasing.
- Between two points, the value follows the curve in `easing`, the same for every segment. The default is `linear`.
- Outside the input range, the value stays at the first or the last output value. With `extend: true` the first and last segments continue in a straight line instead.

```ts
interpolate(frame, [0, 30], [40, 0], { easing: 'ease-out' }); // slides up 40 px and settles
interpolate(frame, [0, 30], [0, 360], { extend: true }); // keeps turning after frame 30
```

## Easing curves

An `Easing` is one of:

| Easing | Meaning |
| --- | --- |
| `'linear'` | Constant speed |
| `'ease-in'`, `'ease-out'`, `'ease-in-out'` | The CSS curves of the same names |
| `'hold'` | Keeps the first value until the next point, then jumps |
| `cubicBezier(x1, y1, x2, y2)` | A custom curve, as CSS `cubic-bezier()`; `x1` and `x2` are between 0 and 1 |

```ts
import { cubicBezier, interpolate } from 'kadra-video';

const overshoot = cubicBezier(0.34, 1.56, 0.64, 1);
const scale = interpolate(frame, [0, 20], [0.5, 1], { easing: overshoot });
```

`ease(easing, progress)` applies a curve to a progress between 0 and 1, for animation code of your own.

## `keyframes`

`keyframes(frame, keys)` reads a value from keys like those of a video editor. Each key has its own curve to the next key:

```ts
import { keyframes } from 'kadra-video';

const x = keyframes(frame, [
  { frame: 0, value: -200, easing: 'ease-out' },
  { frame: 20, value: 0, easing: 'hold' },
  { frame: 80, value: 0, easing: 'ease-in' },
  { frame: 100, value: 200 },
]);
```

- Key frames are strictly increasing. They may lie before frame 0 or after the end, as on a clip whose start was trimmed.
- Before the first key the first value holds, and after the last key the last value holds.
- A key without `easing` moves linearly to the next one.

## Springs, paths and more

kadra has no spring or path helpers yet. Any library that computes a value from a number works, as long as the frame number is the input: animation libraries that run on their own clock do not, because kadra draws frames out of order and at its own pace.
