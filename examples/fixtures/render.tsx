import { useEffect, useState } from 'react';
import { defineComposition, Layer, useFrame, useHold } from '@kadra/core';
import './styles.css';

// Small projects for kadra's own tests, not examples to copy.

interface ColorProps {
  color: string;
  seconds: number;
}

function Fill({ color }: ColorProps) {
  return <Layer style={{ background: color }} />;
}

/** Shows red until a "load" finishes, held all the while; a frame captured early is red. */
function SlowLoad({ delayMs }: { delayMs: number }) {
  const [loaded, setLoaded] = useState(false);
  useHold('slow asset', !loaded);
  useEffect(() => {
    const timer = setTimeout(() => {
      setLoaded(true);
    }, delayMs);
    return () => {
      clearTimeout(timer);
    };
  }, [delayMs]);
  return <Layer style={{ background: loaded ? '#00ff00' : '#ff0000' }} />;
}

function Forever() {
  useHold('asset that never loads', true);
  return null;
}

function Throws() {
  const frame = useFrame();
  if (frame >= 3) throw new Error(`Broken at frame ${String(frame)}`);
  return <Layer style={{ background: '#0000ff' }} />;
}

/** Half-transparent blue over nothing: with alpha it stays see-through, without it lies on white. */
function HalfBlue() {
  return <Layer style={{ background: 'rgba(0, 0, 255, 0.5)' }} />;
}

/** A file from an asset root, by a URL relative to the render page. */
function AssetImage({ src }: { src: string }) {
  return (
    <img src={src} style={{ position: 'absolute', inset: 0, width: '100%', height: '100%' }} />
  );
}

const small = { width: 64, height: 48, fps: 30, durationInFrames: 10 };

export default [
  defineComposition<ColorProps>({
    id: 'fill',
    component: Fill,
    defaultProps: { color: '#ff8800', seconds: 1 },
    // Size and length from the props, as a project with content of its own length does.
    metadata: async ({ seconds }) => {
      await new Promise((resolve) => setTimeout(resolve, 10));
      return { width: 40, height: 30, fps: 25, durationInFrames: seconds * 25 };
    },
  }),
  defineComposition({
    id: 'slow-load',
    component: SlowLoad,
    defaultProps: { delayMs: 300 },
    metadata: small,
  }),
  defineComposition({ id: 'forever', component: Forever, defaultProps: {}, metadata: small }),
  defineComposition({ id: 'throws', component: Throws, defaultProps: {}, metadata: small }),
  defineComposition({ id: 'half-blue', component: HalfBlue, defaultProps: {}, metadata: small }),
  defineComposition({
    id: 'css',
    component: () => <Layer className="css-fill" />,
    defaultProps: {},
    metadata: small,
  }),
  defineComposition({
    id: 'asset',
    component: AssetImage,
    defaultProps: { src: './@assets/media/dot.svg' },
    metadata: small,
  }),
];
