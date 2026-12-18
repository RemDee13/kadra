# kadra

Video editing and animation in code: scenes are React components, headless Chrome draws every frame, and ffmpeg writes the video.

![A GIF rendered by kadra: four title cards push, wipe and crossfade into each other, while a caption lights up word by word.](https://raw.githubusercontent.com/RemDee13/kadra/main/assets/readme/showreel.gif)

Scenes cut, crossfade, slide, push and wipe into each other; captions from SRT or WebVTT follow the speech word by word; output goes to H.264, ProRes, VP9 with alpha, GIF or PNG frames.

> **Version 0.2 is experimental.** The API may change between minor versions; the [changelog](https://github.com/RemDee13/kadra/blob/main/CHANGELOG.md) says how.

```bash
npm install kadra-video react react-dom
npx kadra browser install
npx kadra preview scenes.tsx
npx kadra render scenes.tsx intro out/intro.mp4
```

kadra needs Node.js 22.18 or newer, ffmpeg on your `PATH`, and macOS or Linux.

- [Getting started](https://github.com/RemDee13/kadra/blob/main/docs/getting-started.md): a first scene, the preview and a render.
- [Documentation](https://github.com/RemDee13/kadra/blob/main/docs/README.md): compositions, animation, transitions, captions, media, rendering from Node, the `kadra` command and troubleshooting.
- [README on GitHub](https://github.com/RemDee13/kadra#readme): what kadra is for and how it works.

Apache-2.0. Copyright 2026 Anton Pavlov (RemDee13).
