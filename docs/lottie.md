# Lottie

`<Lottie>` from `kadra-video/lottie` plays a [Lottie](https://lottiefiles.github.io/lottie-docs/) animation, exported from After Effects with Bodymovin or made in a Lottie editor, as part of a scene. [lottie-web](https://github.com/airbnb/lottie-web) draws it as SVG; kadra moves it to the time of each frame.

lottie-web is not installed with kadra. Add it to the project that uses `<Lottie>`:

```bash
npm install lottie-web
```

## Playing an animation

Import the JSON, or give the URL of a file:

```tsx
import { Layer } from 'kadra-video';
import { Lottie } from 'kadra-video/lottie';
import confetti from './confetti.json' with { type: 'json' };

function Intro() {
  return (
    <Layer>
      <Lottie animationData={confetti} loop />
    </Layer>
  );
}
```

```tsx
import { assetUrl } from 'kadra-video';
import { Lottie } from 'kadra-video/lottie';

<Lottie src={assetUrl('motion', 'badge.json')} fit="cover" />;
```

`with { type: 'json' }` is what TypeScript asks for with `"module": "NodeNext"`; with `"moduleResolution": "bundler"` a plain import works too. Pass the same object on every frame: an object made anew in the component starts the animation over each time.

The element fills its parent. The animation keeps its shape inside it:

| Prop | Meaning |
| --- | --- |
| `animationData` | The animation as Lottie JSON |
| `src` | Or the URL of a Lottie JSON file: from `assetUrl()`, or an import with `?url` |
| `trimStart` | Frames of the composition to skip at the start of the animation. Default: 0 |
| `speed` | 2 plays the animation twice as fast. Default: 1 |
| `loop` | Starts the animation over after its last frame. Without it, the last frame stays |
| `fit` | `contain` shows all of the animation, `cover` fills the element and crops, `fill` stretches it. Default: `contain` |
| `className`, `style` | For the element that holds the SVG |

## Time

The animation starts with the enclosing `Sequence`, and `trimStart` and `speed` work as on `<Video>`. Every frame shows the animation at that frame's time, whatever the frame rates: a 24 fps animation in a 30 fps composition shows the in-between positions that lottie-web computes, so a render and the preview show the same frame for the same time.

A frame waits until the animation has loaded, with its fonts and its images; an animation that does not load fails the frame. Images embedded in the JSON as data URLs load with it. Images kept in separate files are looked for at the paths the JSON gives, relative to the page, where kadra does not serve them: export animations with their images embedded.

## Expressions

After Effects expressions in an animation are JavaScript, and lottie-web runs them in the render page. Animations you made or chose are fine. For animations from people you do not trust, render with [`network: 'local'`](rendering.md#props-and-media-you-do-not-trust), so their code reaches nothing outside the page.
