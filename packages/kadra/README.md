# kadra

Video editing and animation in code: scenes are React components, headless Chrome draws every frame, and ffmpeg writes the video.

> **Early development.** This is 0.0.1: it renders frames and videos from Node and from the `kadra` command, and its API will change before 0.1, which adds the browser preview and the documentation.

```bash
npm install @kadra/core react react-dom
npx kadra browser install
npx kadra render scenes.tsx intro out/intro.mp4
```

kadra needs Node.js 22.18 or newer and ffmpeg on your `PATH`. A first scene, the API and how rendering works are in the [README on GitHub](https://github.com/RemDee13/kadra#readme).

Apache-2.0. Copyright 2026 Anton Pavlov (RemDee13).
