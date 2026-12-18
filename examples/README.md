# Examples

Each folder is a small kadra project: an entry file whose default export is the
compositions. The tests render chosen frames of each one and compare them with the
reference frames in `golden/`, then render the whole example to a video file and compare
the same frames of the video.

| Example | Shows |
| --- | --- |
| `hello-world` | `interpolate` with easing, layers, props |
| `lower-third` | `keyframes`, nested `Sequence`s, a name plate over footage |
| `alpha-overlay` | a transparent background, for overlays rendered with alpha |
| `video-with-title` | `<Video>` with a volume fade, `useFonts`, a title over the clip |
| `showreel` | `<Scenes>` with push, wipe and crossfade transitions, word-by-word captions from WebVTT, rendered to GIF |

Render a frame of one, then all of it:

```ts
import { bundle, renderStill, renderVideo } from 'kadra-video/node';

const site = await bundle({ entry: 'examples/lower-third/index.tsx' });
try {
  await renderStill({ site, composition: 'lower-third', frame: 40, output: 'out/plate.png' });
  await renderVideo({ site, composition: 'lower-third', output: 'out/lower-third.mov', codec: 'prores' });
} finally {
  await site.dispose();
}
```

`fixtures/` holds projects for kadra's own tests; they are not meant as examples.
`fixtures/fonts/` has Roboto Slab, under the Apache License 2.0 in its `LICENSE.txt`.
The clip in `video-with-title` is ffmpeg's `testsrc2` pattern with a 440 Hz tone.

## Reference frames

Text looks slightly different on each operating system, so `golden/` has a folder per
platform (`darwin`, `linux`). Frames with video also depend on the ffmpeg version, as
ffmpeg versions convert colour a little differently; the references follow the ffmpeg
of the CI runners, Homebrew's on macOS and Ubuntu's on Linux. A frame passes when its
SSIM against the reference is at least 0.995 on average and at least 0.9 in every 8×8
block, so a changed word still fails. When a change is meant to alter frames, render new references on that
platform and review them before committing:

```sh
KADRA_UPDATE_GOLDEN=1 pnpm test:browser
```

A failed or missing comparison writes the rendered frame to `out/golden-actual/`.
