import { defineComposition, keyframes, Layer, Sequence, useFrame } from '@kadra/core';

interface LowerThirdProps {
  name: string;
  role: string;
}

/** Stands in for the footage the plate goes over. */
function Backdrop() {
  return (
    <Layer
      style={{
        background: 'radial-gradient(circle at 70% 35%, #8ecae6 0%, #219ebc 35%, #023047 100%)',
      }}
    />
  );
}

function Plate({ name, role }: LowerThirdProps) {
  const frame = useFrame();
  // Slides in, stays, slides out: the same keys a video editor would set by hand.
  const x = keyframes(frame, [
    { frame: 0, value: -760, easing: 'ease-out' },
    { frame: 18, value: 0 },
    { frame: 102, value: 0, easing: 'ease-in' },
    { frame: 120, value: -760 },
  ]);
  const bar = keyframes(frame, [
    { frame: 6, value: 0, easing: 'ease-out' },
    { frame: 24, value: 1 },
  ]);

  return (
    <Layer>
      <div
        style={{
          position: 'absolute',
          left: 80,
          bottom: 96,
          width: 640,
          transform: `translateX(${String(x)}px)`,
          fontFamily: 'Helvetica, Arial, sans-serif',
        }}
      >
        <div
          style={{
            height: 8,
            width: `${String(bar * 100)}%`,
            background: '#ffb703',
          }}
        />
        <div
          style={{
            background: 'rgba(2, 48, 71, 0.92)',
            color: '#ffffff',
            padding: '20px 28px',
            fontSize: 44,
            fontWeight: 700,
          }}
        >
          {name}
        </div>
        <Sequence from={12}>
          <Role role={role} />
        </Sequence>
      </div>
    </Layer>
  );
}

function Role({ role }: { role: string }) {
  const frame = useFrame();
  const opacity = keyframes(frame, [
    { frame: 0, value: 0 },
    { frame: 12, value: 1 },
  ]);
  return (
    <div
      style={{
        display: 'inline-block',
        background: '#ffb703',
        color: '#023047',
        padding: '10px 28px',
        fontSize: 28,
        fontWeight: 700,
        opacity,
      }}
    >
      {role}
    </div>
  );
}

function LowerThird(props: LowerThirdProps) {
  return (
    <>
      <Backdrop />
      <Sequence from={15} duration={120}>
        <Plate {...props} />
      </Sequence>
    </>
  );
}

export default [
  defineComposition<LowerThirdProps>({
    id: 'lower-third',
    component: LowerThird,
    defaultProps: { name: 'Anna Petrova', role: 'Lead engineer' },
    metadata: { width: 1280, height: 720, fps: 30, durationInFrames: 150 },
  }),
];
