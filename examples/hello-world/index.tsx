import { defineComposition, interpolate, Layer, useFrame, useTimeline } from '@kadra/core';

interface HelloProps {
  title: string;
}

function Hello({ title }: HelloProps) {
  const frame = useFrame();
  const { durationInFrames } = useTimeline();
  const rise = interpolate(frame, [0, 30], [40, 0], { easing: 'ease-out' });
  const opacity = interpolate(
    frame,
    [0, 20, durationInFrames - 15, durationInFrames - 1],
    [0, 1, 1, 0],
  );
  const ring = interpolate(frame, [0, 45], [0.6, 1], { easing: 'ease-out' });
  const sweep = interpolate(frame, [0, durationInFrames - 1], [0, 360]);

  return (
    <>
      <Layer
        style={{ background: 'linear-gradient(135deg, #14213d 0%, #1f4068 55%, #e07a5f 140%)' }}
      />
      <Layer style={{ display: 'grid', placeItems: 'center' }}>
        <div
          style={{
            width: 560,
            height: 560,
            borderRadius: '50%',
            border: '14px solid rgba(255, 255, 255, 0.18)',
            borderTopColor: '#f2cc8f',
            transform: `scale(${String(ring)}) rotate(${String(sweep)}deg)`,
          }}
        />
      </Layer>
      <Layer
        style={{
          display: 'grid',
          placeItems: 'center',
          color: '#f4f1de',
          fontFamily: 'Helvetica, Arial, sans-serif',
          fontWeight: 700,
          fontSize: 72,
          opacity,
          transform: `translateY(${String(rise)}px)`,
        }}
      >
        {title}
      </Layer>
    </>
  );
}

export default [
  defineComposition<HelloProps>({
    id: 'hello-world',
    component: Hello,
    defaultProps: { title: 'Hello, kadra' },
    metadata: { width: 1280, height: 720, fps: 30, durationInFrames: 90 },
  }),
];
