# When a frame is ready

A frame is captured only when it is ready, so a fast machine and a slow one capture the same pixels. For every frame, kadra renders the scene with React, then waits for these in turn:

1. **No holds.** Components can hold the frame while they load something: `<Image>`, `useImage`, `useFonts`, `<Video>` and `useVideoFrame` do it for you, and `useHold` lets your own components do it.
2. **Fonts.** `document.fonts.ready`, which covers `useFonts` and CSS `@font-face`.
3. **Images.** Every `<img>` on the page with a source is decoded. One that fails to load fails the frame.
4. **Two paints.** Two animation frames after React committed, so the browser has painted the frame that will be captured.

If a hold appears while kadra waits, for example because an image loaded and its component then asked for a font, the check starts over.

## `useHold`

`useHold(label, active)` keeps the frame from being captured while `active` is true:

```tsx
import { useEffect, useState } from 'react';
import { useHold } from 'kadra-video';

function Chart({ url }: { url: string }) {
  const [data, setData] = useState<number[] | null>(null);
  useHold(`Chart data ${url}`, data === null);
  useEffect(() => {
    let current = true;
    void fetch(url)
      .then((response) => response.json() as Promise<number[]>)
      .then((loaded) => {
        if (current) setData(loaded);
      });
    return () => {
      current = false;
    };
  }, [url]);
  return data ? <Bars values={data} /> : null;
}
```

The label appears in the error when a hold lasts too long. To fail the render instead of waiting, throw from the component.

A component keeps its state from one frame to the next while it stays on screen, so the frames after the first do not wait again. In a video render each tab loads the data once, since every tab has its own page.

## Timeouts

A hold may last 30 seconds by default. After that, the frame fails with an error that lists the holds still open and how long each has lasted:

```
Frame not ready after 30000 ms, still held by "Chart data /data.json" (30.0 s)
```

Change the limit with `holdTimeoutMs` in `renderStill` and `renderVideo`.
