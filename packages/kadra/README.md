# kadra

Video editing and animation in code: scenes are React components, headless Chrome draws every frame, and ffmpeg writes the video.

> **Version 0.1 is experimental.** The API may change between minor versions; the [changelog](https://github.com/RemDee13/kadra/blob/main/CHANGELOG.md) says how.

```bash
npm install kadra-video react react-dom
npx kadra browser install
npx kadra preview scenes.tsx
npx kadra render scenes.tsx intro out/intro.mp4
```

kadra needs Node.js 22.18 or newer, ffmpeg on your `PATH`, and macOS or Linux.

- [Getting started](https://github.com/RemDee13/kadra/blob/main/docs/getting-started.md): a first scene, the preview and a render.
- [Documentation](https://github.com/RemDee13/kadra/blob/main/docs/README.md): compositions, animation, media, rendering from Node, the `kadra` command and troubleshooting.
- [README on GitHub](https://github.com/RemDee13/kadra#readme): what kadra is for and how it works.

Apache-2.0. Copyright 2026 Anton Pavlov (RemDee13).
