# Captions

`parseCaptions` reads SubRip (`.srt`) or WebVTT (`.vtt`) captions, and `useCaption` gives the caption on screen at the current frame.

```tsx
import { Layer, parseCaptions, useCaption } from 'kadra-video';
import talk from './talk.vtt?raw';

const captions = parseCaptions(talk);

function Subtitles() {
  const caption = useCaption(captions);
  if (!caption) return null;
  return (
    <Layer style={{ display: 'flex', alignItems: 'flex-end', justifyContent: 'center' }}>
      <p style={{ whiteSpace: 'pre-line' }}>{caption.text}</p>
    </Layer>
  );
}
```

`?raw` is Vite's way to import a file as text. In TypeScript, declare it once:

```ts
declare module '*?raw' {
  const text: string;
  export default text;
}
```

## `parseCaptions`

`parseCaptions(source)` takes the text of an `.srt` or `.vtt` file, and tells them apart by the `WEBVTT` header. It returns the captions in time order:

```ts
interface Caption {
  start: number; // seconds
  end: number; // seconds
  text: string; // plain text, its lines joined by \n
  words?: { start: number; end: number; text: string }[];
}
```

- Styling tags such as `<i>`, `<b>`, `<c.yellow>` and `<v Speaker>` are dropped, and entities such as `&amp;` decoded.
- WebVTT cue identifiers, settings, `NOTE`, `STYLE` and `REGION` blocks are skipped.
- A caption whose times cannot be read, or that ends before it starts, throws an error that names it.
- You can build `Caption` objects yourself, for example from a speech-to-text tool's word timings.

## Words, as in karaoke

WebVTT can time the words inside a cue:

```
00:01.000 --> 00:02.400
Never <00:01.400>drink <00:01.700>liquid
```

Then `words` holds each timed piece, and `useCaption` says which one is being spoken:

```tsx
function Karaoke() {
  const caption = useCaption(captions);
  if (!caption?.words) return null;
  return (
    <p>
      {caption.words.map((word, index) => (
        <span key={index} style={{ opacity: index <= (caption.word ?? 0) ? 1 : 0.4 }}>
          {word.text}{' '}
        </span>
      ))}
    </p>
  );
}
```

## `useCaption`

`useCaption(captions)` returns the caption on screen at this frame, with `word`, the index in `words` of the word being spoken, or `undefined`.

- Time counts from the start of the enclosing `Sequence`: put the captions in the same `Sequence` as the clip they belong to, and they stay in step with it.
- A caption shows from the first frame at or after its start until the last frame before its end.
- When captions overlap, the one that started last is on screen.
