import { defineComposition, interpolate, Layer, useFrame } from '@kadra/core';

interface BadgeProps {
  label: string;
}

/** No background: rendered with alpha, it goes over any video in an editor. */
function Badge({ label }: BadgeProps) {
  const frame = useFrame();
  const scale = interpolate(frame, [0, 12, 18], [0, 1.08, 1], { easing: 'ease-out' });
  const glow = interpolate(frame, [0, 30, 60], [0.2, 0.6, 0.2]);

  return (
    <Layer style={{ display: 'grid', placeItems: 'end', padding: 48 }}>
      <div
        style={{
          transform: `scale(${String(scale)})`,
          transformOrigin: 'bottom right',
          display: 'flex',
          alignItems: 'center',
          gap: 16,
          padding: '18px 32px 18px 22px',
          borderRadius: 999,
          background: 'rgba(214, 40, 40, 0.85)',
          boxShadow: `0 0 0 14px rgba(214, 40, 40, ${String(glow)})`,
          color: '#ffffff',
          fontFamily: 'Helvetica, Arial, sans-serif',
          fontSize: 34,
          fontWeight: 700,
        }}
      >
        <div style={{ width: 22, height: 22, borderRadius: '50%', background: '#ffffff' }} />
        {label}
      </div>
    </Layer>
  );
}

export default [
  defineComposition<BadgeProps>({
    id: 'alpha-overlay',
    component: Badge,
    defaultProps: { label: 'LIVE' },
    metadata: { width: 1280, height: 720, fps: 30, durationInFrames: 60 },
  }),
];
