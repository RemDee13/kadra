import {
  defineComposition,
  keyframes,
  Layer,
  parseCaptions,
  Scene,
  Scenes,
  scenesDuration,
  useCaption,
  useFonts,
  useFrame,
  type SceneProps,
} from 'kadra-video';
import robotoSlab from '../fixtures/fonts/RobotoSlab-Variable.ttf';
import vtt from './captions.vtt?raw';

const captions = parseCaptions(vtt);

const SCENES: Pick<SceneProps, 'duration' | 'transition'>[] = [
  { duration: 60 },
  { duration: 70, transition: { type: 'push', frames: 16, from: 'right' } },
  { duration: 70, transition: { type: 'wipe', frames: 16, from: 'left' } },
  { duration: 50, transition: { type: 'crossfade', frames: 12 } },
];

const INK = '#14213d';
const CREAM = '#f4f1de';

function Card({
  background,
  color,
  title,
  note,
}: {
  background: string;
  color: string;
  title: string;
  note: string;
}) {
  const frame = useFrame();
  const rise = keyframes(frame, [
    { frame: 0, value: 24, easing: 'ease-out' },
    { frame: 18, value: 0 },
  ]);
  return (
    <Layer
      style={{
        background,
        color,
        display: 'flex',
        flexDirection: 'column',
        justifyContent: 'center',
        padding: '0 56px 40px',
        fontFamily: '"Roboto Slab", serif',
      }}
    >
      <div style={{ fontSize: 52, fontWeight: 800, transform: `translateY(${String(rise)}px)` }}>
        {title}
      </div>
      <div style={{ fontSize: 22, fontWeight: 400, marginTop: 10, opacity: 0.8 }}>{note}</div>
    </Layer>
  );
}

function Karaoke() {
  const caption = useCaption(captions);
  if (!caption) return null;
  const words = caption.words ?? [{ start: caption.start, end: caption.end, text: caption.text }];
  return (
    <Layer
      style={{
        display: 'flex',
        alignItems: 'flex-end',
        justifyContent: 'center',
        paddingBottom: 26,
        fontFamily: '"Roboto Slab", serif',
        fontSize: 22,
        fontWeight: 600,
      }}
    >
      <div style={{ background: INK, color: CREAM, padding: '6px 14px', borderRadius: 6 }}>
        {words.map((word, index) => (
          <span key={index} style={{ opacity: index <= (caption.word ?? 0) ? 1 : 0.35 }}>
            {index > 0 ? ' ' : ''}
            {word.text}
          </span>
        ))}
      </div>
    </Layer>
  );
}

function Showreel() {
  // The frame waits for the font, so no frame is drawn with a fallback.
  useFonts([{ family: 'Roboto Slab', src: robotoSlab, weight: '100 900' }]);
  const cards = [
    { background: INK, color: CREAM, title: 'kadra', note: 'video as React components' },
    { background: '#e07a5f', color: INK, title: 'Scenes', note: 'push, slide, wipe, crossfade' },
    { background: '#81b29a', color: INK, title: 'Captions', note: 'word by word, from WebVTT' },
    { background: CREAM, color: INK, title: 'npm i kadra-video', note: 'Apache-2.0' },
  ];
  return (
    <>
      <Scenes>
        {SCENES.map((scene, index) => {
          const card = cards[index];
          return card ? (
            <Scene key={card.title} {...scene}>
              <Card {...card} />
            </Scene>
          ) : null;
        })}
      </Scenes>
      <Karaoke />
    </>
  );
}

export default [
  defineComposition({
    id: 'showreel',
    component: Showreel,
    defaultProps: {},
    metadata: { width: 640, height: 360, fps: 30, durationInFrames: scenesDuration(SCENES) },
  }),
];
