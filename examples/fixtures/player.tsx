import { assetUrl, defineComposition, Layer, useFrame, Video } from 'kadra-video';

// Small projects for the player tests of kadra, not examples to copy.

/** The frame number as 8 black or white bars, highest bit first, over a grey half. */
function Counter() {
  const frame = useFrame();
  return (
    <Layer style={{ display: 'flex', flexDirection: 'column' }}>
      <div style={{ display: 'flex', flex: 1 }}>
        {Array.from({ length: 8 }, (_, bit) => (
          <div
            key={bit}
            style={{ flex: 1, background: (frame >> (7 - bit)) & 1 ? '#ffffff' : '#000000' }}
          />
        ))}
      </div>
      <div style={{ flex: 1, background: '#808080' }} />
    </Layer>
  );
}

/** A video of the asset root `media`, filling the frame. */
function Clip({ name }: { name: string }) {
  return (
    <Layer>
      <Video src={assetUrl('media', name)} style={{ width: '100%', height: '100%' }} />
    </Layer>
  );
}

/** Nothing at all: the page behind the player shows through. */
function Clear() {
  return <Layer />;
}

const size = { width: 128, height: 64, fps: 30, durationInFrames: 30 };

export default [
  defineComposition({ id: 'counter', component: Counter, defaultProps: {}, metadata: size }),
  defineComposition({
    id: 'clip',
    component: Clip,
    defaultProps: { name: 'counter.webm' },
    metadata: size,
  }),
  defineComposition({ id: 'clear', component: Clear, defaultProps: {}, metadata: size }),
];
