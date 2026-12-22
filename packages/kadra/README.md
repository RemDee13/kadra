<p align="center">
  <img src="https://raw.githubusercontent.com/RemDee13/kadra/main/assets/readme/hero.svg" width="100%" alt="kadra: write video as React components; Chrome draws every frame, ffmpeg encodes it.">
</p>

<p align="center">
  <a href="https://www.npmjs.com/package/kadra-video"><img src="https://img.shields.io/npm/dt/kadra-video?label=downloads&color=e07a5f" alt="Downloads from npm"></a>
  <a href="https://github.com/RemDee13/kadra"><img src="https://img.shields.io/github/stars/RemDee13/kadra?style=flat&label=stars&logo=github&logoColor=white&color=81b29a" alt="GitHub stars"></a>
  <a href="https://github.com/RemDee13/kadra/blob/main/LICENSE"><img src="https://img.shields.io/badge/license-Apache--2.0-81b29a" alt="License: Apache-2.0"></a>
  <a href="https://github.com/RemDee13/kadra#requirements"><img src="https://img.shields.io/badge/node-%E2%89%A5%2022.18-14213d" alt="Node.js 22.18 or newer"></a>
</p>

<p align="center">
  <img src="https://raw.githubusercontent.com/RemDee13/kadra/main/assets/readme/showreel.gif" width="100%" alt="A GIF rendered by kadra: four title cards push, wipe and crossfade into each other, while a caption lights up word by word.">
</p>

Write video as React components. kadra opens your scenes in headless Chrome, captures every frame once it is ready, and hands the frames to ffmpeg. It runs on your machine, with no accounts, license keys or cloud services. The GIF above is one of its examples, rendered in CI.

- **Scenes and transitions:** cut, crossfade, slide, push, wipe or your own, kept as plain data.
- **Captions** from SRT or WebVTT, word by word.
- **Lottie** animations from `kadra-video/lottie`, frame-exact.
- **3D** scenes with three.js and react-three-fiber from `kadra-video/three`.
- **Media:** images, web fonts, `<Video>` decoded by ffmpeg from MP4, MOV, WebM, MKV, AVI, MPEG-TS, MXF, FLV and more, and `<Audio>` mixed sample by sample.
- **Output:** H.264, ProRes 422 and 4444, VP9 with alpha, GIF, PNG stills and sequences.
- **Preview** in your browser, frame by frame or playing with sound, with hot reload.
- **Player** for your own web app from `kadra-video/player`, served by your own server.

## Quick start

```bash
npm install kadra-video react react-dom
npx kadra browser install   # Chrome Headless Shell, once per machine
```

```tsx
// scenes.tsx
import { defineComposition, interpolate, Layer, useFrame } from 'kadra-video';

function Title({ text }: { text: string }) {
  const frame = useFrame();
  const opacity = interpolate(frame, [0, 15], [0, 1], { easing: 'ease-out' });
  return (
    <Layer style={{ display: 'grid', placeItems: 'center', background: '#14213d' }}>
      <h1 style={{ opacity, color: '#f4f1de', fontSize: 120, fontFamily: 'sans-serif' }}>{text}</h1>
    </Layer>
  );
}

export default [
  defineComposition({
    id: 'intro',
    component: Title,
    defaultProps: { text: 'Hello' },
    metadata: { width: 1920, height: 1080, fps: 30, durationInFrames: 90 },
  }),
];
```

```bash
npx kadra preview scenes.tsx                  # look at it in the browser
npx kadra render scenes.tsx intro out/intro.mp4
```

kadra needs Node.js 22.18 or newer, ffmpeg on your `PATH`, and macOS, Linux or Windows.

> **Version 0.7 is experimental.** The API may change between minor versions; the [changelog](https://github.com/RemDee13/kadra/blob/main/CHANGELOG.md) says how.

## Learn more

- [Getting started](https://github.com/RemDee13/kadra/blob/main/docs/getting-started.md): a first scene, the preview and a render.
- [Documentation](https://github.com/RemDee13/kadra/blob/main/docs/README.md): compositions, animation, transitions, captions, media, rendering from Node, the player, the `kadra` command and troubleshooting.
- [Examples](https://github.com/RemDee13/kadra/tree/main/examples): a lower third, video with a title, an overlay with alpha, the showreel.
- [kadra on GitHub](https://github.com/RemDee13/kadra#readme): how it works and why.

Apache-2.0. Copyright 2026 Anton Pavlov (RemDee13).
