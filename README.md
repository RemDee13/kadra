<p align="center">
  <img src="./assets/readme/hero.svg" width="100%" alt="kadra: write video as React components; Chrome renders each frame, ffmpeg encodes. Illustration of a timeline with a video clip, a title sequence and an overlay with an alpha channel.">
</p>

<p align="center">
  <a href="https://github.com/RemDee13/kadra/actions/workflows/ci.yml"><img src="https://github.com/RemDee13/kadra/actions/workflows/ci.yml/badge.svg" alt="CI status"></a>
</p>

> [!NOTE]
> **kadra is young.** Version 0.2 renders scenes with images, fonts, video and sound to H.264, ProRes, VP9 with alpha, GIF and PNG sequences, from Node or with the `kadra` command, and `kadra preview` shows them in the browser. Scenes cut, crossfade, slide, push and wipe into each other, and captions from SRT or WebVTT follow the speech word by word. Versions 0.x are experimental: the API may change between minor versions, and the [changelog](CHANGELOG.md) says how.

kadra is a TypeScript library for making videos with code. You describe a video as React components, kadra opens them in headless Chrome, captures every frame and hands the frames to ffmpeg. The name comes from *кадр*, Russian for “frame”.

The [documentation](docs/README.md) has guides and the full reference.

<p align="center">
  <img src="./assets/readme/showreel.gif" width="100%" alt="A GIF rendered by kadra from examples/showreel: four title cards push, wipe and crossfade into each other, while a caption at the bottom lights up word by word.">
</p>

## A first look

kadra needs Node.js 22.18 or newer and ffmpeg on your `PATH`. In a project folder:

```bash
npm install kadra-video react react-dom
npx kadra browser install   # Chrome Headless Shell, once per machine
```

A composition is a React component plus its size, frame rate and length. Inside it, `useFrame()` gives the current frame, and everything else is ordinary React:

```tsx
// scenes.tsx
import { defineComposition, interpolate, Layer, Sequence, Video, useFrame } from 'kadra-video';
import clip from './clip.mp4';

function Title({ text }: { text: string }) {
  const frame = useFrame(); // counts from the start of the enclosing Sequence
  const opacity = interpolate(frame, [0, 15], [0, 1], { easing: 'ease-out' });
  return (
    <Layer style={{ display: 'grid', placeItems: 'center' }}>
      <h1 style={{ opacity, color: 'white', fontSize: 120, fontFamily: 'sans-serif' }}>{text}</h1>
    </Layer>
  );
}

function Intro({ title }: { title: string }) {
  return (
    <>
      <Layer>
        <Video src={clip} trimStart={30} style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
      </Layer>
      <Sequence from={15} duration={120}>
        <Title text={title} />
      </Sequence>
    </>
  );
}

export default [
  defineComposition({
    id: 'intro',
    component: Intro,
    defaultProps: { title: 'Hello' },
    metadata: { width: 1920, height: 1080, fps: 30, durationInFrames: 150 },
  }),
];
```

Render it from the command line:

```bash
npx kadra render scenes.tsx intro out/intro.mp4 --props '{"title":"Episode 12"}'
```

`npx kadra compositions scenes.tsx` lists the compositions of a project, `npx kadra still scenes.tsx intro out/frame.png --frame 45` renders one frame, and `npx kadra render --help` shows every option.

While you work on a scene, `npx kadra preview scenes.tsx` serves it to your browser at `http://127.0.0.1:4100/…`: pick a composition, step through it with the slider or the arrow keys, and edit its props as JSON. Saving `scenes.tsx` reloads the frame you are on.

Or from your own Node code:

```ts
import { bundle, renderVideo } from 'kadra-video/node';

const site = await bundle({ entry: 'scenes.tsx' });
try {
  await renderVideo({
    site,
    composition: 'intro',
    props: { title: 'Episode 12' },
    output: 'out/intro.mp4',
    codec: 'h264',
    concurrency: 2,
    onProgress: (p) => console.log(`${p.renderedFrames} frames`),
    signal: AbortSignal.timeout(600_000),
  });
} finally {
  await site.dispose();
}
```

## Design goals

- **The preview shows the frame you will get.** Video frames come from the same ffmpeg-based frame server in the preview and in the render, so the frame you scrub to is the frame in the file.
- **Colors match ffmpeg.** ffmpeg decodes source video with the BT.709 matrix from the file's own tags, and the output is tagged BT.709, limited range. A clip rendered through kadra matches the same clip passed through ffmpeg alone.
- **Transparency is a first-class output.** ProRes 4444, VP9 with alpha, GIF and PNG sequences keep the alpha channel, so a kadra render can sit on top of footage in an ffmpeg pipeline or a video editor.
- **A frame is captured only when it is ready.** Nothing holds the frame, fonts are loaded, images are decoded, and two animation frames have been painted after React committed. A fast machine and a slow one capture the same pixels.
- **Local by design.** Renders run on your machine or your server, with no accounts, license keys or cloud services.
- **Permissive all the way down.** kadra is Apache-2.0, and CI fails if any dependency, dev tools included, is not MIT, Apache-2.0, BSD, 0BSD or ISC. The few dev-only exceptions are listed by name in the license check.

### In practice

`bundle()` and `renderStill()` render any frame of a composition to PNG, with or without alpha. This frame comes from [`examples/lower-third`](examples/lower-third/index.tsx):

```ts
import { bundle, renderStill } from 'kadra-video/node';

const site = await bundle({ entry: 'examples/lower-third/index.tsx' });
try {
  await renderStill({ site, composition: 'lower-third', frame: 60, output: 'out/plate.png' });
} finally {
  await site.dispose();
}
```

<p align="center">
  <img src="./examples/golden/darwin/lower-third-0060.png" width="100%" alt="A frame rendered by kadra: a name plate reading “Anna Petrova, Lead engineer” over a blue gradient.">
</p>

Scenes can show images, web fonts and video. `<Video>` draws the frames ffmpeg decodes, the same bytes a plain ffmpeg render of the clip gives, and the frame waits until its images, fonts and video frames are in. This frame comes from [`examples/video-with-title`](examples/video-with-title/index.tsx):

```tsx
import { useFonts, Video } from 'kadra-video';
import clip from './clip.mp4';
import robotoSlab from './RobotoSlab-Variable.ttf';

function Scene() {
  useFonts([{ family: 'Roboto Slab', src: robotoSlab, weight: '100 900' }]);
  return (
    <>
      <Video src={clip} volume={(frame) => Math.min(1, frame / 15)} style={{ objectFit: 'cover' }} />
      <h1 style={{ fontFamily: '"Roboto Slab"' }}>Frame-exact video</h1>
    </>
  );
}
```

<p align="center">
  <img src="./examples/golden/darwin/video-with-title-0045.png" width="100%" alt="A frame rendered by kadra: frame 45 of a colour-bar test clip, with the title “Frame-exact video” in Roboto Slab over it.">
</p>

`Scenes` plays scenes one after another, and a scene's `transition` brings it in over the one before: `crossfade`, `slide`, `push`, `wipe`, or `custom` with `useSceneTransition()`. Transitions are plain data, so a project can keep them as JSON. `parseCaptions()` reads SRT and WebVTT, and `useCaption()` gives the caption and the word being spoken at each frame. The GIF at the top comes from [`examples/showreel`](examples/showreel/index.tsx):

```tsx
import { parseCaptions, Scene, Scenes, useCaption } from 'kadra-video';
import vtt from './captions.vtt?raw';

const captions = parseCaptions(vtt);

function Showreel() {
  const caption = useCaption(captions);
  return (
    <>
      <Scenes>
        <Scene duration={60}><Title text="kadra" /></Scene>
        <Scene duration={70} transition={{ type: 'push', frames: 16, from: 'right' }}>
          <Title text="Scenes" />
        </Scene>
        <Scene duration={70} transition={{ type: 'wipe', frames: 16, from: 'left' }}>
          <Title text="Captions" />
        </Scene>
      </Scenes>
      {caption && <Subtitle words={caption.words} spoken={caption.word} />}
    </>
  );
}
```

`kadra render showreel.tsx showreel out/showreel.gif` writes a looping GIF with one palette for every frame.

Files outside the project come from asset roots: `bundle({ assetRoots: { footage: '/data/footage' } })` serves them, and `assetUrl('footage', 'day 1/clip.mp4')` gives their URL in a scene.

`renderVideo()` renders a whole composition, or a range of it, to a file. Several tabs draw frames at once, and the frames reach ffmpeg in order. `<Audio>` and the sound of `<Video>` are mixed into the file, to the sample, with their volume frame by frame:

```ts
import { bundle, renderVideo } from 'kadra-video/node';

const site = await bundle({ entry: 'examples/video-with-title/index.tsx' });
try {
  await renderVideo({
    site,
    composition: 'video-with-title',
    output: 'out/video-with-title.mp4', // or codec: 'prores' | 'prores-4444' | 'vp9' | 'gif' | 'png'
    onProgress: ({ encodedFrames, totalFrames }) => console.log(`${encodedFrames}/${totalFrames}`),
    signal: AbortSignal.timeout(60_000),
  });
} finally {
  await site.dispose();
}
```

H.264 and ProRes come out tagged BT.709, limited range. ProRes 4444, VP9, GIF and PNG sequences keep the alpha channel with `alpha: true`. On a MacBook Air with an M2 and 8 GB of memory, the 720p examples render at 10 to 15 frames per second with two tabs.

The `kadra` command does the same from a terminal, as in the [first look](#a-first-look). It prints the progress on one line, and Ctrl+C stops a render and deletes the unfinished file.

## How it works

<p align="center">
  <img src="./assets/readme/pipeline.svg" width="100%" alt="For every frame, in parallel tabs, a React scene renders in headless Chrome, the frame is captured over the DevTools Protocol with alpha, and ffmpeg encodes the frames in order. A local server serves the bundle, assets and video frames decoded by ffmpeg; each sound is decoded by ffmpeg and mixed sample by sample.">
</p>

1. **Bundle.** `bundle()` builds your entry file with Vite into a temporary folder and deletes it on `dispose()`.
2. **Serve locally.** A server on `127.0.0.1`, with a random port and an access token, serves the bundle, the asset folders you declare and decoded video frames. Nothing is exposed to the network.
3. **Drive Chrome.** Chrome Headless Shell runs as a separate process, pinned to one version so a frame looks the same on every machine. kadra talks to it over the Chrome DevTools Protocol through a private pipe, without puppeteer and without opening a debugging port.
4. **Seek, wait, capture.** For each frame, the page receives the frame number, React renders the scene, and kadra waits for the readiness rule before taking the screenshot. When the output has alpha, the page background is transparent.
5. **Decode video with ffmpeg.** A `<Video>` asks the frame server for its frame: ffmpeg decodes the source in order to RGBA, and the page draws it on a canvas. Seeking backwards or far ahead restarts the decoder with `-ss`.
6. **Encode in order.** Several tabs render in parallel, and a reorder buffer feeds the frames to a single ffmpeg process in the right order.
7. **Mix audio.** Every frame reports the sounds it plays. After the frames, ffmpeg decodes the part of each file that was heard, at its speed, and kadra mixes them sample by sample with the volume of each frame. ffmpeg then adds the mix to the file.
8. **Same pixels everywhere.** WebGL runs in software (SwiftShader through ANGLE), so a laptop and a server produce the same frames.

`kadra preview` takes the same steps in your own browser, with Vite's dev server in place of the build. The render page runs in a frame of the preview page and draws each frame through the same readiness rule and frame server, and a test checks that a preview frame matches the rendered one. When a scene file changes, Vite reloads the frame, and the preview draws the frame you were on again.

## What's in 0.2

| Area | What's included | Guide |
| --- | --- | --- |
| Scenes | `defineComposition`, `Sequence`, `Layer`, `useFrame`, `useTimeline` | [Compositions and time](docs/compositions.md) |
| Animation | `interpolate`, easing curves, `keyframes` | [Animation](docs/animation.md) |
| Transitions | `Scenes`, `Scene`: crossfade, slide, push, wipe, custom with `useSceneTransition` | [Scenes and transitions](docs/scenes.md) |
| Captions | `parseCaptions` for SRT and WebVTT, `useCaption`, word by word | [Captions](docs/captions.md) |
| Media | `Image`, `Video`, `Audio`, `useFonts`, asset roots; video from MP4, MOV, WebM, MKV, AVI, MPEG-TS, MPEG-PS, MXF, WMV, FLV, DV and GIF | [Images, fonts, video and sound](docs/media.md) |
| Readiness | holds, fonts, image decoding, `useHold` | [When a frame is ready](docs/readiness.md) |
| Output | PNG stills, H.264, ProRes 422 and 4444, VP9 with alpha, GIF, PNG sequences, mixed sound | [Rendering from Node](docs/rendering.md) |
| Rendering | parallel tabs, progress, ranges, cancellation with `AbortSignal` | [Rendering from Node](docs/rendering.md) |
| CLI | `kadra render`, `still`, `compositions`, `preview`, `browser install` | [The `kadra` command](docs/cli.md) |
| Preview | pick a composition, step frame by frame, edit props, hot reload | [Preview](docs/preview.md) |

Next: a real-time player with sound, 3D and Lottie as separate modules, and Windows.

## Requirements

- Node.js 22.18 or newer
- ffmpeg on your `PATH`. kadra runs it as an external process and doesn't bundle it.
- Chrome Headless Shell, downloaded with `kadra browser install` into your user cache or into the project
- macOS or Linux. Windows support comes later; the code is written to be cross-platform from the start.

## Roadmap

- [x] Repository, CI, license and DCO checks
- [x] Scene core: compositions, sequences, layers, frame clock, animation, readiness rule
- [x] Browser: installing and launching Chrome Headless Shell, CDP client, transparent capture
- [x] Bundling, the local server and `renderStill`, tested against golden frames
- [x] Media: images, fonts, the video frame server, audio clips
- [x] `renderVideo`: parallel tabs, codecs, alpha, audio mix, progress, cancellation
- [x] CLI: `render`, `still`, `compositions`, `browser install`, with the README's quick start checked in CI
- [x] Browser preview with hot reload
- [x] Documentation and the 0.1 release on npm
- [x] Scenes with transitions, captions from SRT and WebVTT, GIF output, more video formats (0.2)
- [ ] Windows
- [ ] A real-time player with sound in the preview

## Contributing

Issues and pull requests are welcome. For anything bigger than a small fix, please open an issue first. Every commit needs a [DCO](https://developercertificate.org/) sign-off (`git commit -s`), and CI checks it. The details are in [CONTRIBUTING.md](CONTRIBUTING.md).

```bash
pnpm install
pnpm check   # formatting, lint, types, tests, license check
```

## License

[Apache License 2.0](LICENSE). Copyright 2026 Anton Pavlov.
