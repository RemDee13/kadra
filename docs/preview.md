# Preview

`kadra preview` shows the frames of a project in your browser while you work on it:

```bash
npx kadra preview scenes.tsx
```

It prints an address like `http://127.0.0.1:4100/3f9c…/`. The random part of the address is an access token: the preview answers only on `127.0.0.1` and only to that address, so other sites and other people on the network cannot read your files through it. Hidden files and folders of the project, such as `.npmrc`, are not served either. Ctrl+C stops it.

## What it shows

- A list of the project's compositions, with the size, frame rate and length of the one you picked.
- The frame, scaled to fit the window. A checkerboard shows through where the scene is transparent.
- A slider and the frame number and time. The arrow keys step one frame, Shift with an arrow one second, and Home and End go to the first and last frame.
- The props as JSON. Edits apply as you type, and invalid JSON shows an error instead of the frame. The props stay while the browser tab is open; *Reset* goes back to the defaults.

The composition and the frame are in the address, so a reload or a bookmark opens the same frame.

## Hot reload

Saving a scene file, or anything it imports, rebuilds the project and redraws the frame you are on, with the same props. An error in the code shows in place of the frame, with the file, the line and the code around it, and goes away when the file is fixed.

The preview builds with Vite's dev server, so the first start after installing or updating dependencies takes a few seconds longer while Vite prepares React for the browser.

## How it differs from a render

The preview draws each frame with the same readiness rule as a render: it waits for holds, fonts, images and video frames before it shows the frame. Video frames come from the same ffmpeg frame server as in a render, so a video frame in the preview is the video frame in the file.

Some things differ, because the preview runs in your own browser:

- It does not play: you step through frames, and there is no sound.
- Your browser is not the pinned Chrome Headless Shell. Text rendering, system fonts and some CSS can differ slightly; load the fonts a scene uses for the same text in both. For the exact frame, use `kadra still`.
- Changes to kadra itself need a restart of the preview.

## From Node

`startPreview(options)` from `kadra-video/node` starts the same preview:

```ts
import { startPreview } from 'kadra-video/node';

const preview = await startPreview({ entry: 'scenes.tsx', assetRoots: { footage: '/data/footage' } });
console.log(preview.url);
// later
await preview.close();
```

It takes `entry`, `assetRoots`, `ffmpegPath`, `ffprobePath` and `port`, as on the command line. `preview.url` is the address to open, and `preview.close()` stops the servers and any ffmpeg they started.
