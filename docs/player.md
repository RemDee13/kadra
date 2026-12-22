# Player

`kadra-video/player` plays a composition inside your own web app: an editor, a review page, a dashboard. It shows the frames the render draws, with sound, and you build the controls around it.

The player needs two things:

1. A **site**: the project built once with `kadra bundle` or `buildSite()`.
2. A **handler** on your server that serves the site, its asset roots, and the video frames and sound tracks that ffmpeg makes from them: `createSiteHandler()` from `kadra-video/node`.

The browser then loads the site's page in a frame, and the player drives it with messages.

## Build the site

```bash
npx kadra bundle scenes.tsx site
```

or from Node:

```ts
import { buildSite } from 'kadra-video/node';

await buildSite({ entry: 'scenes.tsx', outDir: 'site' });
```

The folder holds the render page, its scripts and the files they import, and a `kadra-site.json` with the kadra version that built it. Build it again after changing the scenes. The folder must be new, empty or an earlier site, which the new build replaces once it has finished. The same folder renders without building again: `kadra render site intro out.mp4`, or `serveSite()` from Node; see [Rendering](rendering.md#a-site-built-once).

A site works only with the kadra version that built it, since the page and the code that drives it must agree. Serving it with another version fails with a message to build it again.

## Serve it

`createSiteHandler(options)` returns a request handler for Node's `http` server, Express, Connect and the like:

```ts
import { createServer } from 'node:http';
import { createSiteHandler } from 'kadra-video/node';

const kadra = await createSiteHandler({
  dir: 'site',
  basePath: '/kadra/',
  assetRoots: { footage: '/data/footage' },
});

createServer((request, response) => {
  // Your access check goes here: the handler serves anyone who reaches it.
  kadra(request, response, () => {
    // Not under /kadra/: the rest of your app.
  });
}).listen(3000);

// On shutdown: stops ffmpeg and removes the sound tracks it made.
await kadra.close();
```

| Option | Meaning |
| --- | --- |
| `dir` | The site folder |
| `basePath` | The path the site is served under, as the requests reaching the handler have it. Default: `/`. Other requests go to `next`, or get a 404 when there is no `next` |
| `assetRoots` | Folders scenes may load files from, by name, as for a render: see [where files come from](media.md#where-files-come-from) |
| `frameAncestors` | The pages that may show the site in a frame, as in CSP `frame-ancestors`. Default: `["'self'"]`, pages of the same origin. `[]` allows none |
| `ffmpegPath`, `ffprobePath` | The programs to use. Default: `ffmpeg` and `ffprobe` on the `PATH` |

In Express, mount it on a path and keep `basePath` at `/`, since Express takes the mount path off the URL:

```ts
app.use('/kadra', requireLogin, kadra);
```

The handler serves the site's files and the asset roots with the same rules as a render: no hidden files, no path that leaves a folder, not even through a symlink. It does no access control of its own, so mount it behind the check your app already does. Answers are marked `Cache-Control: no-cache` with a `Last-Modified` date, so a browser keeps large media and asks only whether it changed.

## Play it

```ts
import { createPlayer } from 'kadra-video/player';

const player = createPlayer(document.getElementById('player')!, {
  src: '/kadra/',
  composition: 'intro',
  props: { title: 'Episode 12' },
  onFrame: (frame) => {
    slider.value = String(frame);
  },
  onError: (message) => {
    status.textContent = message ?? '';
  },
});

playButton.onclick = () => player.toggle();
slider.oninput = () => player.seek(Number(slider.value));
```

Or in React:

```tsx
import { Player, type PlayerHandle } from 'kadra-video/player';

function Review({ title }: { title: string }) {
  const player = useRef<PlayerHandle>(null);
  return (
    <>
      <Player
        ref={player}
        src="/kadra/"
        composition="intro"
        props={{ title }}
        style={{ width: 960, height: 540 }}
      />
      <button onClick={() => player.current?.toggle()}>Play</button>
    </>
  );
}
```

The player fills the element it is given and scales the frame to fit it, centred. Give the element a size. The player brings no controls of its own.

| Option | Meaning |
| --- | --- |
| `src` | The URL of the site, where the handler serves it, or the `url` of `serveSite()` |
| `composition` | The id of the composition |
| `props` | Merged over the composition's default props. Default: none |
| `frame` | The frame to show first. Default: 0 |
| `media` | `'browser'` or `'server'`: where video frames and sound come from, see [below](#media). Default: `'browser'` |
| `loop` | Start again from the first frame after the last one |
| `everyFrame` | Draw every frame in turn, slower than real time when drawing takes long, and without sound. Default: real time, skipping frames it has no time to draw |
| `volume` | Gain of all the sound, 1 for the original level. Default: 1 |
| `muted` | No sound |
| `onReady` | The site's compositions, `{ id, defaultProps }[]`, once the page has loaded |
| `onMetadata` | The composition's size, frame rate and length, and again when new props change them |
| `onFrame` | A frame is on screen |
| `onPlayingChange` | Playback started or stopped, also at the end |
| `onError` | A frame failed, with the message; `null` once frames draw again |

`createPlayer()` returns a controller:

| Member | Meaning |
| --- | --- |
| `frame`, `playing`, `metadata` | The frame on screen, whether it plays, and the composition's metadata once known |
| `play()`, `pause()`, `toggle()` | Call `play()` from a click or a key press, so the browser lets the sound play |
| `seek(frame)` | Shows a frame; playback goes on from there |
| `update(options)` | Changes any option but `src`: another composition, new props, `loop` and the rest |
| `destroy()` | Removes the player |

`<Player>` takes the same options as props, applies changes as they come, and loads the site again when `src` changes. Its ref has `frame`, `playing`, `play()`, `pause()`, `toggle()` and `seek()`.

## Media

`media` says where `<Video>` gets its frames and where the sound plays from.

- **`'browser'`**, the default. The browser plays the files itself, with its own `<video>` and `<audio>` elements. This is light on the server and starts at once. A paused frame, after a seek or when playback stops, is the exact frame a render draws. While it plays, a video runs on the browser's clock and may be a frame or two off the scene around it. The browser must know the format: H.264 or VP9 in MP4 or WebM play everywhere; ProRes, MXF, AVI and the like do not, and fail with a message that says to use `'server'`.
- **`'server'`**. ffmpeg on the server decodes every video frame and makes each sound into a WAV track, as in `kadra preview` and in a render. Every frame matches the render, and any format kadra reads plays, at the cost of ffmpeg's time and memory on the server.

`useVideoFrame()` works in both. With `'browser'`, a video from another origin must allow it with CORS, since the page reads its pixels.

Video and sound must come from the site or an asset root in either mode: through an import or `assetUrl()`.

## Sound and autoplay

Browsers keep a page silent until the user has clicked or pressed a key on it. The player asks for `allow="autoplay"` on its frame, so the sound starts with the first `play()` called from a click or a key press.

## Other origins

The site may be on another origin than the page with the player, such as a separate media server. Then:

- Pass that origin in `frameAncestors`, e.g. `["'self'", 'https://studio.example']`, or the browser refuses to show the site in the frame.
- Requests from the frame are third-party requests to the site's server. Browsers that block third-party cookies send it none, so when access depends on a cookie, serve the site from the app's own origin, for example behind a proxy.

## How it works

The player puts the site's page in an `<iframe>` and sends it a `MessagePort`. Commands go through the port: open a composition, change props, seek, play, pause. The page draws the frames with the same code as a render and the same readiness rule, and plays them with the same clock and sound as `kadra preview`. It reports each frame it shows. The page and the player check that they speak the same protocol version.
