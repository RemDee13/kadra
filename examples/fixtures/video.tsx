import { useEffect, useState } from 'react';
import {
  assetUrl,
  Audio,
  defineComposition,
  Layer,
  Sequence,
  useFrame,
  useHold,
} from '@kadra/core';

// Small projects for the video render tests of kadra, not examples to copy.

/**
 * The frame number as 8 black or white bars, highest bit first, over a colour ramp. Each
 * frame waits a different time, so tabs finish their frames out of order.
 */
function Counter() {
  const frame = useFrame();
  const [readyFrame, setReadyFrame] = useState(-1);
  useHold('uneven delay', readyFrame !== frame);
  useEffect(() => {
    const timer = setTimeout(
      () => {
        setReadyFrame(frame);
      },
      ((frame * 7) % 5) * 15,
    );
    return () => {
      clearTimeout(timer);
    };
  }, [frame]);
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
      <div style={{ flex: 1, background: 'linear-gradient(to right, #ff3300, #0066ff)' }} />
    </Layer>
  );
}

/** Half-transparent blue on the left, nothing on the right. */
function SeeThrough() {
  return (
    <Layer>
      <div style={{ width: '50%', height: '100%', background: 'rgba(0, 0, 255, 0.5)' }} />
    </Layer>
  );
}

function Throws() {
  const frame = useFrame();
  if (frame >= 3) throw new Error(`Broken at frame ${String(frame)}`);
  return <Layer style={{ background: '#0000ff' }} />;
}

interface SoundProps {
  name: string;
  from: number;
  trimStart: number;
  speed: number;
  volume: number;
  fade: boolean;
  /** Plays the same file a second time, from the start. */
  twice: boolean;
}

function Sound({ name, from, trimStart, speed, volume, fade, twice }: SoundProps) {
  const src = assetUrl('sounds', name);
  return (
    <>
      <Sequence from={from}>
        <Audio
          src={src}
          trimStart={trimStart}
          speed={speed}
          volume={fade ? (frame) => Math.min(1, frame / 29) : volume}
        />
      </Sequence>
      {twice ? <Audio src={src} volume={volume} /> : null}
    </>
  );
}

const counter = { width: 128, height: 64, fps: 30, durationInFrames: 30 };
const small = { width: 64, height: 48, fps: 30, durationInFrames: 10 };

export default [
  defineComposition({ id: 'counter', component: Counter, defaultProps: {}, metadata: counter }),
  defineComposition({
    id: 'see-through',
    component: SeeThrough,
    defaultProps: {},
    metadata: small,
  }),
  defineComposition({ id: 'throws', component: Throws, defaultProps: {}, metadata: small }),
  defineComposition<SoundProps>({
    id: 'sound',
    component: Sound,
    defaultProps: {
      name: 'click.wav',
      from: 0,
      trimStart: 0,
      speed: 1,
      volume: 1,
      fade: false,
      twice: false,
    },
    metadata: { width: 64, height: 48, fps: 30, durationInFrames: 60 },
  }),
];
