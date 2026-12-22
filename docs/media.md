# Images, fonts, video and sound

## Where files come from

A scene loads files by URL, and kadra serves them from a local server during a render and in the preview. There are two ways to give a file a URL.

**Import it.** Vite, which builds the project, turns an import of a file into its URL:

```tsx
import clip from './clip.mp4';
import logo from './logo.png';
```

Video and sound files stay separate files, so that ffmpeg can read them. Small images and fonts may be inlined into the bundle. In TypeScript, declare the file types once, as in [Getting started](getting-started.md#typescript).

**Serve a folder.** Footage often lives outside the project. Give the folder a name with `assetRoots`, and build URLs into it with `assetUrl(name, path)`:

```ts
// Node
const site = await bundle({ entry: 'scenes.tsx', assetRoots: { footage: '/data/footage' } });
```

```tsx
// In a scene
import { assetUrl, Video } from 'kadra-video';

<Video src={assetUrl('footage', 'day 1/clip.mp4')} />;
```

On the command line the same is `--asset-root footage=/data/footage`. A root name has only letters, digits, `-` and `_`. The path is relative to the root, with `/` between folders, and cannot leave the root, not even through a symlink. Hidden files and folders, those whose names start with a dot such as `.env` or `.git`, are not served.

Images and fonts may also come from any URL Chrome can open. Video and sound must be served by kadra, through an import or an asset root, because ffmpeg reads them from disk. In [the player](player.md#media), the browser may play them itself, but they still come from the site or an asset root.

## Images

`<Image>` is an `<img>` that the frame waits for. A file that fails to load fails the frame, instead of rendering a broken image:

```tsx
import { Image } from 'kadra-video';

<Image src={logo} alt="" style={{ width: 240 }} />;
```

`useImage(src)` loads and decodes an image for drawing on a canvas. It returns the `HTMLImageElement`, or `null` while the image loads, and holds the frame until then.

A plain `<img>` works as well: kadra waits for every image on the page to decode before it captures a frame.

## Fonts

`useFonts(fonts)` loads font files and holds the frame until they are in. It returns `true` once they are:

```tsx
import { useFonts } from 'kadra-video';
import robotoSlab from './RobotoSlab-Variable.ttf';

function Title({ text }: { text: string }) {
  useFonts([{ family: 'Roboto Slab', src: robotoSlab, weight: '100 900' }]);
  return <h1 style={{ fontFamily: '"Roboto Slab"', fontWeight: 700 }}>{text}</h1>;
}
```

Each font has a `family` to use in CSS, a `src` URL, and optionally a `weight` (default `'400'`, or a range like `'100 900'` for a variable font) and a `style` (`'normal'` or `'italic'`). Fonts loaded by CSS `@font-face` also count: kadra waits for `document.fonts.ready` before every capture.

System fonts differ between machines. For frames that look the same on a laptop and a server, load the fonts the scene uses.

## Video

`<Video>` draws the frames of a video file on a canvas, at the video's own size. kadra reads video in MP4, M4V, MOV, WebM, MKV, AVI, MPEG-TS (`.ts`, `.mts`, `.m2ts`), MPEG-PS (`.mpg`, `.vob`), MXF, WMV, FLV, DV and GIF files, and sound in those and in MP3, M4A, AAC, WAV, FLAC, Ogg and Opus files. A file can be imported when Vite knows its type: MP4, MOV, WebM, GIF, MP3, M4A, AAC, WAV, FLAC, Ogg and Opus; load the others from an asset root. ffmpeg opens no other container, such as an HLS playlist or a concat list, since those can lead it on to other files, and it reads local files only. Size the video with CSS:

```tsx
import { Video } from 'kadra-video';

<Video src={clip} trimStart={30} style={{ width: '100%', height: '100%', objectFit: 'cover' }} />;
```

ffmpeg decodes the video, and the frame waits for the right video frame. The video frame shown is the last one that starts before the middle of the composition frame, as ffmpeg's `fps` filter picks it, so the result matches a plain ffmpeg conversion of the clip. ffmpeg converts it to RGB with the colour matrix and range from the file's own tags.

HDR video, in HLG or PQ, is tone mapped to SDR BT.709 first: to linear light, then BT.709 primaries, then the hable curve without desaturation. Dolby Vision from phones sits on an HLG or PQ base layer and is tone mapped from it; Dolby Vision without such a layer is refused. Tone mapping needs ffmpeg's `zscale` filter, which comes with [zimg](https://github.com/sekrit-twc/zimg): see [Troubleshooting](troubleshooting.md#ffmpeg).

The video starts with the enclosing `Sequence`. Its timing props:

| Prop | Meaning |
| --- | --- |
| `trimStart` | Frames of the source to skip at its start, counted at the composition's frame rate. Default: 0 |
| `speed` | 2 plays the source twice as fast. Default: 1 |
| `volume` | A gain, 1 for the original level, or a function of the frame counted from the start of the clip. Default: 1 |
| `muted` | Leaves the sound out of the mix |

Other props go to the `<canvas>`. Past the end of the source, the last frame stays.

`useVideoFrame(src, { trimStart, speed })` returns the current video frame as `ImageData`, to draw or process yourself, and holds the frame until it is in. While the next one loads it returns the previous one, or `null` at first.

## Sound

`<Audio>` adds a sound file to the mix. It draws nothing:

```tsx
import { Audio, Sequence } from 'kadra-video';
import music from './music.mp3';

<Sequence from={30}>
  <Audio src={music} volume={(frame) => Math.min(1, frame / 30)} />
</Sequence>;
```

It takes `src`, `trimStart`, `speed`, `volume` and `muted`, with the same meaning as on `<Video>`, and `<Video>` adds its own sound the same way unless it is `muted`.

Every frame reports the sounds it plays. After the frames, kadra mixes them: ffmpeg decodes the part of each file that was heard, at its speed and with its pitch kept, and kadra applies the volume of each frame, sample by sample. A volume function is evaluated once per frame, and kadra ramps between the values, so a fade has no steps. The mix goes into the output as AAC in `.mp4` and `.mkv`, as PCM in `.mov`, as Opus in `.webm`, and as a PCM `audio.wav` beside a PNG sequence.

The preview plays the sound too, from the same ffmpeg, while it [plays](preview.md#playback).
