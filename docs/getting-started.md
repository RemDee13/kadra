# Getting started

## Requirements

- Node.js 22.18 or newer.
- ffmpeg and ffprobe on your `PATH`. kadra runs them as separate programs and does not install them: use your package manager, e.g. `brew install ffmpeg` on macOS, `apt install ffmpeg` on Debian and Ubuntu, `winget install Gyan.FFmpeg` or `choco install ffmpeg` on Windows.
- macOS, Linux or Windows.
- React 19.

## Install

In a project folder:

```bash
npm install kadra-video react react-dom
npx kadra browser install
```

`kadra browser install` downloads Chrome Headless Shell, the build of Chrome that kadra renders with, into your user cache. It is about 200 MB unpacked and is shared by every project on the machine. kadra pins one Chrome version, so a frame looks the same on every machine with the same fonts. To keep Chrome inside the project instead, run `npx kadra browser install --project`, which uses `node_modules/.cache/kadra`. `KADRA_CACHE_DIR`, when set, is used instead of both.

## A first scene

A project has an entry file whose default export is a composition or an array of them. Save this as `scenes.tsx`:

```tsx
import { defineComposition, interpolate, Layer, useFrame } from 'kadra-video';

function Hello({ title }: { title: string }) {
  const frame = useFrame();
  const opacity = interpolate(frame, [0, 20], [0, 1], { easing: 'ease-out' });
  return (
    <Layer style={{ display: 'grid', placeItems: 'center', background: '#14213d' }}>
      <h1 style={{ opacity, color: 'white', fontSize: 96, fontFamily: 'sans-serif' }}>{title}</h1>
    </Layer>
  );
}

export default [
  defineComposition({
    id: 'hello',
    component: Hello,
    defaultProps: { title: 'Hello, kadra' },
    metadata: { width: 1280, height: 720, fps: 30, durationInFrames: 90 },
  }),
];
```

## Preview it

```bash
npx kadra preview scenes.tsx
```

The command prints an address on `127.0.0.1`. Open it in your browser to play the scene, step through its frames and edit the props; saving `scenes.tsx` redraws the frame you are on. See [Preview](preview.md).

## Render it

```bash
npx kadra still scenes.tsx hello out/hello.png --frame 45
npx kadra render scenes.tsx hello out/hello.mp4 --props '{"title":"Episode 12"}'
```

The same from Node:

```ts
import { bundle, renderVideo } from 'kadra-video/node';

const site = await bundle({ entry: 'scenes.tsx' });
try {
  await renderVideo({ site, composition: 'hello', output: 'out/hello.mp4' });
} finally {
  await site.dispose();
}
```

See [Rendering from Node](rendering.md) and [the `kadra` command](cli.md).

## TypeScript

kadra builds the entry file with Vite, which strips the types without checking them. To check them, run `tsc --noEmit` with a `tsconfig.json` like this:

```json
{
  "compilerOptions": {
    "target": "ES2022",
    "module": "ESNext",
    "moduleResolution": "Bundler",
    "jsx": "react-jsx",
    "lib": ["ES2022", "DOM", "DOM.Iterable"],
    "strict": true,
    "noEmit": true
  }
}
```

Importing a media file or a font gives its URL. TypeScript needs to be told so, once per file type, in a `.d.ts` file in the project:

```ts
// assets.d.ts
declare module '*.mp4' {
  const url: string;
  export default url;
}
declare module '*.ttf' {
  const url: string;
  export default url;
}
```

## Next

- [Compositions and time](compositions.md) for sequences, layers and props.
- [Animation](animation.md) for moving things.
- [Images, fonts, video and sound](media.md) for footage and music.
