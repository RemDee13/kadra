<p align="center">
  <img src="./assets/readme/cover.webp" width="100%" alt="kadra: write video as React components. Chrome draws every frame, ffmpeg encodes it. Five frames of examples/showreel stand above its timeline: four scenes joined by a push, a wipe and a crossfade, with a caption track from WebVTT.">
</p>

<p align="center"><a href="https://www.npmjs.com/package/kadra-video"><img src="./assets/readme/install.png" width="50%" alt="npm i kadra-video, Node.js 22.18 or newer"></a><a href="https://buymeacoffee.com/remdee13"><img src="./assets/readme/coffee.png" width="50%" alt="Buy me a coffee"></a></p>

<h1 align="center">kadra</h1>

<p align="center">
  <a href="https://www.npmjs.com/package/kadra-video"><img src="https://img.shields.io/npm/v/kadra-video?label=npm&color=e07a5f" alt="kadra-video on npm"></a>
  <a href="https://www.npmjs.com/package/kadra-video"><img src="https://img.shields.io/npm/dt/kadra-video?label=downloads&color=e07a5f" alt="Downloads from npm"></a>
  <a href="https://www.npmjs.com/package/kadra-video?activeTab=code"><img src="https://img.shields.io/npm/unpacked-size/kadra-video?label=size&color=e07a5f" alt="Unpacked size on npm"></a>
  <a href="https://github.com/RemDee13/kadra"><img src="https://img.shields.io/github/stars/RemDee13/kadra?style=flat&label=stars&logo=github&logoColor=white&color=81b29a" alt="GitHub stars"></a>
  <a href="https://github.com/RemDee13/kadra/commits/main"><img src="https://img.shields.io/github/last-commit/RemDee13/kadra?color=81b29a" alt="Last commit"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-Apache--2.0-81b29a" alt="License: Apache-2.0"></a>
  <a href="#requirements"><img src="https://img.shields.io/badge/node-%E2%89%A5%2022.18-14213d" alt="Node.js 22.18 or newer"></a>
</p>

<p align="center"><b>Write video as React components and render it on your own machine.</b></p>

<p align="center">
  <a href="#quick-start">Quick start</a> ·
  <a href="#rendered-by-kadra">Examples</a> ·
  <a href="#why-kadra">Why kadra</a> ·
  <a href="#how-it-works">How it works</a> ·
  <a href="docs/README.md">Documentation</a>
</p>

<p align="center">
  <img src="./assets/readme/showreel.gif" width="100%" alt="A GIF rendered by kadra from examples/showreel: four title cards push, wipe and crossfade into each other, while a caption at the bottom lights up word by word.">
</p>

<p align="center"><sub>Rendered by kadra in CI from <a href="examples/showreel/index.tsx"><code>examples/showreel</code></a>: 206 frames, three transitions, captions from WebVTT, one GIF palette.</sub></p>

kadra is a TypeScript library for making videos with code. You write scenes as React components; kadra opens them in headless Chrome, captures every frame once it is ready, and hands the frames to ffmpeg. It runs on your machine, with no accounts, license keys or cloud services. The name comes from *кадр*, Russian for “frame”.

> [!NOTE]
> kadra 0.7 is experimental: the API may change between minor versions, and the [changelog](CHANGELOG.md) says how.

## Quick start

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

Render it:

```bash
npx kadra render scenes.tsx intro out/intro.mp4 --props '{"title":"Episode 12"}'
```

- `npx kadra preview scenes.tsx` opens the scene in your browser: play it with sound or step through it frame by frame, edit its props as JSON, and save the file to reload the frame you are on.
- `npx kadra still scenes.tsx intro out/frame.png --frame 45` renders one frame, `npx kadra compositions scenes.tsx` lists the compositions, and `npx kadra render --help` shows every option.
- [Getting started](docs/getting-started.md) walks through a first project, and the [documentation](docs/README.md) has the full reference.

<details>
<summary>The same render from Node</summary>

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

</details>

## Scenes, transitions and captions

`Scenes` plays scenes one after another, and a scene's `transition` brings it in over the one before: `crossfade`, `slide`, `push`, `wipe`, or `custom` with `useSceneTransition()`. Transitions are plain data, so a project can keep them as JSON. `parseCaptions()` reads SRT and WebVTT, and `useCaption()` gives the caption and the word being spoken at each frame. This is the heart of the showreel above:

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

With a `.gif` output, `kadra render` writes a looping GIF with one palette for every frame. The guides: [scenes and transitions](docs/scenes.md), [captions](docs/captions.md).

## Rendered by kadra

Frames from the [examples](examples/README.md). The tests render every example on macOS, Linux and Windows and compare its frames with these references.

<table>
  <tr>
    <td width="50%"><img src="./examples/golden/darwin/lower-third-0060.png" alt="A frame rendered by kadra: a name plate reading “Anna Petrova, Lead engineer” over a blue gradient."></td>
    <td width="50%"><img src="./examples/golden/darwin/video-with-title-0045.png" alt="A frame rendered by kadra: frame 45 of a colour-bar test clip, with the title “Frame-exact video” in Roboto Slab over it."></td>
  </tr>
  <tr>
    <td><a href="examples/lower-third/index.tsx"><b>lower-third</b></a>, frame 60<br><sub><code>keyframes</code> and nested <code>Sequence</code>s animate a name plate.</sub></td>
    <td><a href="examples/video-with-title/index.tsx"><b>video-with-title</b></a>, frame 45<br><sub><code>&lt;Video&gt;</code> decoded by ffmpeg, a volume fade, a title in a web font.</sub></td>
  </tr>
  <tr>
    <td width="50%"><img src="./examples/golden/darwin/hello-world-0045.png" alt="A frame rendered by kadra: “Hello, kadra” inside a ring whose arc sweeps round as the video plays, over a blue-to-rose gradient."></td>
    <td width="50%"><img src="./assets/readme/alpha-overlay-0030.png" alt="A frame rendered by kadra with alpha: a red “LIVE” badge with a soft glow, shown over a checkerboard where the frame is transparent."></td>
  </tr>
  <tr>
    <td><a href="examples/hello-world/index.tsx"><b>hello-world</b></a>, frame 45<br><sub><code>interpolate</code> with easing, layers and props.</sub></td>
    <td><a href="examples/alpha-overlay/index.tsx"><b>alpha-overlay</b></a>, frame 30<br><sub>No background: rendered with alpha, it goes over any video. Shown here on a checkerboard.</sub></td>
  </tr>
</table>

## Why kadra

- **A frame is captured only when it is ready.** Nothing holds the frame, fonts are loaded, images are decoded, and two animation frames have been painted after React committed. A fast machine and a slow one capture the same pixels.
- **The preview shows the frame you will get.** Video frames come from the same ffmpeg-based frame server in the preview and in the render, so the frame you scrub to is the frame in the file.
- **Colors match ffmpeg.** ffmpeg decodes source video with the BT.709 matrix from the file's own tags, and the output is tagged BT.709, limited range. A clip rendered through kadra matches the same clip passed through ffmpeg alone.
- **Transparency is a first-class output.** ProRes 4444, VP9 with alpha, GIF and PNG sequences keep the alpha channel, so a kadra render can sit on top of footage in an ffmpeg pipeline or a video editor.
- **Local by design.** Renders run on your machine or your server, with no accounts, license keys or cloud services.
- **Permissive all the way down.** kadra is Apache-2.0, and CI fails if any dependency, dev tools included, is not MIT, Apache-2.0, BSD, 0BSD or ISC. The few dev-only exceptions are listed by name in the license check.

## How it works

<p align="center">
  <img src="./assets/readme/pipeline.svg" width="100%" alt="For every frame, in parallel tabs, a React scene renders in headless Chrome, the frame is captured over the DevTools Protocol with alpha, and ffmpeg encodes the frames in order to MP4, MOV, WebM or GIF. A local server serves the bundle, assets and video frames decoded by ffmpeg; each sound is decoded by ffmpeg and mixed sample by sample.">
</p>

1. **Bundle.** `bundle()` builds your entry file with Vite into a temporary folder and deletes it on `dispose()`.
2. **Serve locally.** A server on `127.0.0.1`, with a random port and an access token, serves the bundle, the asset folders you declare and decoded video frames. Nothing is exposed to the network.
3. **Drive Chrome.** Chrome Headless Shell runs as a separate process, pinned to one version so a frame looks the same on every machine. kadra talks to it over the Chrome DevTools Protocol through a private pipe, without puppeteer and without opening a debugging port.
4. **Seek, wait, capture.** For each frame, React renders the scene, and kadra waits for the readiness rule before taking the screenshot. When the output has alpha, the page background is transparent.
5. **Encode in order.** Several tabs render at once, and a reorder buffer feeds the frames to a single ffmpeg process in the right order. `<Video>` frames are decoded by ffmpeg too, and every sound is mixed sample by sample with its volume at each frame.
6. **Same pixels everywhere.** WebGL runs in software (SwiftShader through ANGLE), so a laptop and a server produce the same frames.

`kadra preview` takes the same steps in your own browser, with Vite's dev server in place of the build, and a test checks that a preview frame matches the rendered one.

## What's in 0.7

| Area | What's included | Guide |
| --- | --- | --- |
| Scenes | `defineComposition`, `Sequence`, `Layer`, `useFrame`, `useTimeline` | [Compositions and time](docs/compositions.md) |
| Animation | `interpolate`, easing curves, `keyframes` | [Animation](docs/animation.md) |
| Transitions | `Scenes`, `Scene`: crossfade, slide, push, wipe, custom with `useSceneTransition` | [Scenes and transitions](docs/scenes.md) |
| Captions | `parseCaptions` for SRT and WebVTT, `useCaption`, word by word | [Captions](docs/captions.md) |
| Media | `Image`, `Video`, `Audio`, `useFonts`, asset roots; video from MP4, MOV, WebM, MKV, AVI, MPEG-TS, MPEG-PS, MXF, WMV, FLV, DV and GIF; HLG and PQ HDR tone mapped to SDR | [Images, fonts, video and sound](docs/media.md) |
| Lottie | `Lottie` from `kadra-video/lottie`, on the composition's clock, with `lottie-web` | [Lottie](docs/lottie.md) |
| 3D | `ThreeLayer` from `kadra-video/three`, with three.js and react-three-fiber | [3D](docs/three.md) |
| Readiness | holds, fonts, image decoding, `useHold` | [When a frame is ready](docs/readiness.md) |
| Output | PNG stills, H.264, ProRes 422 and 4444, VP9 with alpha, GIF, PNG sequences, mixed sound | [Rendering from Node](docs/rendering.md) |
| Rendering | parallel tabs, progress, ranges, cancellation with `AbortSignal`, `network: 'local'` for props you do not trust | [Rendering from Node](docs/rendering.md) |
| Sites | `buildSite`, `serveSite`, `kadra bundle`: build once, render without Vite | [Rendering from Node](docs/rendering.md#a-site-built-once) |
| CLI | `kadra render`, `still`, `compositions`, `preview`, `bundle`, `browser install` | [The `kadra` command](docs/cli.md) |
| Preview | pick a composition, step frame by frame, play with sound, edit props, hot reload | [Preview](docs/preview.md) |
| Player | `createPlayer` and `<Player>` from `kadra-video/player` in your own app, served by `createSiteHandler` behind your own access check | [Player](docs/player.md) |

## Requirements

- Node.js 22.18 or newer
- ffmpeg on your `PATH`. kadra runs it as an external process and doesn't bundle it.
- Chrome Headless Shell, downloaded with `kadra browser install` into your user cache or into the project
- macOS, Linux or Windows

On a MacBook Air with an M2 and 8 GB of memory, the 720p examples render at 10 to 15 frames per second with two tabs.

## Releases

Each release is in the [changelog](CHANGELOG.md).

## Contributing

Issues and pull requests are welcome. For anything bigger than a small fix, please open an issue first. Every commit needs a [DCO](https://developercertificate.org/) sign-off (`git commit -s`), and CI checks it. The details are in [CONTRIBUTING.md](CONTRIBUTING.md).

```bash
pnpm install
pnpm check   # formatting, lint, types, tests, license check
```

## Support

If kadra saves you time, a coffee keeps it moving.

<p align="center"><a href="https://www.npmjs.com/package/kadra-video"><img src="./assets/readme/install.png" width="50%" alt="npm i kadra-video, Node.js 22.18 or newer"></a><a href="https://buymeacoffee.com/remdee13"><img src="./assets/readme/coffee.png" width="50%" alt="Buy me a coffee"></a></p>

## License

[Apache License 2.0](LICENSE). Copyright 2026 Anton Pavlov.
