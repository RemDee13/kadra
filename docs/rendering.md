# Rendering from Node

Everything the `kadra` command does is available from `kadra-video/node`.

## `bundle`

`bundle(options)` builds the project with Vite into a temporary folder and serves it on `127.0.0.1`, with a random port and an access token. Build once and render as often as you like, then dispose of it:

```ts
import { bundle } from 'kadra-video/node';

const site = await bundle({
  entry: 'scenes.tsx',
  assetRoots: { footage: '/data/footage' },
});
try {
  // renders
} finally {
  await site.dispose();
}
```

| Option | Meaning |
| --- | --- |
| `entry` | The file whose default export is the compositions |
| `assetRoots` | Folders scenes may load files from, by name: see [where files come from](media.md#where-files-come-from) |
| `ffmpegPath`, `ffprobePath` | The programs to use. Default: `ffmpeg` and `ffprobe` on the `PATH` |

`site.dispose()` stops the server, stops any ffmpeg it started and deletes the built files. It is safe to call more than once.

## A site built once

`bundle()` builds the project every time it runs. To build it once, for example in a deploy step, and render on a machine without the project's sources or Vite, build a site folder with `buildSite()` or [`kadra bundle`](cli.md#kadra-bundle), then serve it with `serveSite()`:

```ts
import { buildSite, serveSite } from 'kadra-video/node';

// Once, when the scenes change.
await buildSite({ entry: 'scenes.tsx', outDir: 'site' });

// For every render: no build, the same `Site` as `bundle()` gives.
const site = await serveSite({ dir: 'site', assetRoots: { footage: '/data/footage' } });
try {
  // renders
} finally {
  await site.dispose();
}
```

`serveSite()` takes `assetRoots`, `ffmpegPath` and `ffprobePath` as `bundle()` does. Its `dispose()` keeps the folder. The folder must be new, empty or an earlier site, which `buildSite()` replaces once the new build has finished; a failed build leaves the earlier one as it was. A site renders only with the kadra version that built it: `serveSite()` refuses another one with a message to build it again.

The same folder plays in your own web app through [the player](player.md).

## `listCompositions`

`listCompositions(site)` returns the compositions with their default props and their metadata for those props:

```ts
const list = await listCompositions(site);
// [{ id: 'intro', defaultProps: { title: 'Hello' }, metadata: { width: 1920, height: 1080, fps: 30, durationInFrames: 150 } }]
```

## `renderStill`

`renderStill(options)` renders one frame to PNG and returns it as a `Buffer`:

```ts
const png = await renderStill({
  site,
  composition: 'intro',
  props: { title: 'Episode 12' },
  frame: 45,
  output: 'out/frame.png',
});
```

| Option | Meaning |
| --- | --- |
| `site`, `composition` | What to render |
| `props` | Merged over the composition's default props |
| `frame` | Default: 0 |
| `alpha` | Transparent where the scene paints nothing. Default: false, the frame is on white |
| `output` | Also write the PNG to this file |
| `holdTimeoutMs` | How long one [hold](readiness.md) may keep the frame. Default: 30 000 |
| `browser`, `launch` | See [the browser](#the-browser) |

## `renderVideo`

`renderVideo(options)` renders a composition, or part of it, to a video file or a folder of PNG frames:

```ts
const result = await renderVideo({
  site,
  composition: 'intro',
  props: { title: 'Episode 12' },
  output: 'out/intro.mov',
  codec: 'prores-4444',
  alpha: true,
  onProgress: ({ stage, encodedFrames, totalFrames }) =>
    console.log(stage, `${encodedFrames}/${totalFrames}`),
  signal: AbortSignal.timeout(10 * 60_000),
});
```

| Option | Meaning |
| --- | --- |
| `site`, `composition`, `props` | As in `renderStill` |
| `output` | The file, or for `png` the folder |
| `codec` | See the table below. Default: `'h264'` |
| `alpha` | Keep transparency: `prores-4444`, `vp9`, `gif` and `png` only. Default: false, frames are on white |
| `crf` | H.264 and VP9 quality, lower is better and bigger. Default: 18 for H.264, 30 for VP9 |
| `imageFormat` | How frames leave Chrome: `'png'`, lossless, or `'jpeg'`, which may be faster and loses a little detail. Default: `'png'` |
| `jpegQuality` | 0 to 100. Default: 90 |
| `concurrency` | Tabs drawing frames at once. Default: half the CPU cores, fewer when free memory is short, at most 8 |
| `range` | `{ from, duration }` in frames, to render part of the composition. Default: all of it |
| `muted` | Leave the sound out |
| `holdTimeoutMs` | As in `renderStill` |
| `onProgress` | Called as frames are drawn and written |
| `signal` | An `AbortSignal` that stops the render |
| `browser`, `launch` | See [the browser](#the-browser) |

### Codecs

| `codec` | Output | Alpha | Sound |
| --- | --- | --- | --- |
| `h264` | `.mp4`, `.mov` or `.mkv` | no | AAC, or PCM in `.mov` |
| `prores` | ProRes 422 HQ in `.mov` | no | PCM |
| `prores-4444` | ProRes 4444 in `.mov` | with `alpha: true` | PCM |
| `vp9` | `.webm` | with `alpha: true` | Opus |
| `gif` | `.gif`, looping | with `alpha: true`, each pixel clear or opaque | none |
| `png` | a folder of `frame-000000.png`, `frame-000001.png`, … | with `alpha: true` | `audio.wav` in the folder |

Video comes out as BT.709, limited range, with the colour tags set, as players and editors expect. A GIF keeps the frames' RGB colours: kadra builds one palette from every frame, so colours do not flicker, and memory does not grow with the length. Browsers slow GIF frames shorter than 1/50 s, so above 50 fps a GIF keeps every second frame, or every third, as needed. A GIF is large next to a video: keep it small and short. A video file is written under a temporary name and renamed when it is complete, so a failed or stopped render leaves no half-written file behind.

### Progress and the result

`onProgress` receives `{ stage, renderedFrames, encodedFrames, totalFrames }`. `stage` is `'frames'` while the frames are drawn, `'audio'` while the sound is mixed, and `'done'` at the end.

`renderVideo` resolves with `{ output, metadata, from, frames, hasAudio }`: the absolute path written, the metadata for the props, the first frame rendered and how many, and whether there is a sound track.

### Stopping

When `signal` aborts, the render stops its tabs and ffmpeg, deletes what it wrote and rejects with the signal's reason.

## The browser

Each call to `listCompositions`, `renderStill` and `renderVideo` starts Chrome and closes it afterwards. To render many things, start Chrome once and pass it in:

```ts
import { launchBrowser } from 'kadra-video/node';

const browser = await launchBrowser();
try {
  for (const frame of [0, 45, 90]) {
    await renderStill({ site, browser, composition: 'intro', frame, output: `out/${frame}.png` });
  }
} finally {
  await browser.close();
}
```

Options for `launchBrowser`, and for `launch` in the render functions:

| Option | Meaning |
| --- | --- |
| `executablePath` | A Chrome Headless Shell installed some other way, e.g. in a Docker image |
| `cacheDir` | Look for Chrome only in this cache folder |
| `projectDir` | The project whose `node_modules/.cache/kadra` to look in first. Default: the current folder |
| `sandbox` | Chrome's sandbox. Turn it off only where it cannot work, e.g. as root in a container. Default: true |
| `network` | `'local'`: render pages reach only kadra's own server, see [Props and media you do not trust](#props-and-media-you-do-not-trust). Default: `'all'` |
| `args` | More Chrome flags, added after kadra's own |
| `commandTimeoutMs` | How long one DevTools command may take. Default: 60 000 |

Chrome draws WebGL in software (SwiftShader), so frames match between a laptop and a server.

On Linux, kadra checks the size of `/dev/shm`, where Chrome keeps the shared memory of its tabs. Docker gives a container 64 MB there, and large frames then crash tabs; below 512 MB, kadra starts Chrome with `--disable-dev-shm-usage`, which uses the temp folder instead.

### Props and media you do not trust

kadra runs a project's scenes as code, so render only code you trust. When the code is yours but props or media come from other people, e.g. a title, an image URL or a caption file sent through a form, launch Chrome with `network: 'local'`, or pass `--network local` on the command line:

```ts
await renderVideo({
  site,
  composition: 'intro',
  props,
  output: 'out/intro.mp4',
  launch: { network: 'local' },
});
```

A render page then loads only from the kadra server of its own site. Every other connection fails, whatever the protocol, WebSockets and WebRTC included: the internet, the local network, cloud metadata addresses such as `169.254.169.254`, DNS, and the other ports of `127.0.0.1`. Give such scenes their images, fonts and video as imports or through `assetUrl()`.

Keep the sandbox on as well. kadra starts Chrome with `--enable-unsafe-swiftshader` so that WebGL works without a GPU; Chrome calls the flag unsafe because a bug in software WebGL is easier to reach from a page, and the sandbox is what contains such a bug.

### Installing Chrome

kadra renders with Chrome Headless Shell `CHROME_VERSION` (159.0.8154.107). `installBrowser(options)` downloads it unless it is already there, and returns the path of the executable. The download is checked against the SHA-256 that kadra pins for each platform, and an archive that differs is refused. `resolveBrowser(options)` finds it without downloading.

Chrome is looked for in the project's `node_modules/.cache/kadra`, then in the user cache: `~/Library/Caches/kadra` on macOS, `$XDG_CACHE_HOME/kadra` or `~/.cache/kadra` on Linux. `KADRA_CACHE_DIR` replaces both. `browserCacheDir(options)` gives the folder for a set of options.

## Speed and memory

Each tab is a Chrome renderer that needs memory, about 100 to 150 MB for a 720p scene, more for large frames and heavy scenes. The default `concurrency` takes free memory into account; on a small machine, set it to 1 or 2. PNG frames are lossless; `imageFormat: 'jpeg'` makes them smaller and faster to pass to ffmpeg, which matters most for large frames.
