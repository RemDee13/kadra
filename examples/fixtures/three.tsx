import { useFrame as useThreeFrame } from '@react-three/fiber';
import { useRef } from 'react';
import type { Mesh } from 'three';
import { defineComposition, useFrame } from 'kadra-video';
import { ThreeLayer } from 'kadra-video/three';

// A red 20 px square that moves from x = 10 to x = 90 over 40 frames, under an
// orthographic camera where a unit is a pixel: at frame n its centre is at 10 + 2 n.

function Square({ x }: { x: number }) {
  return (
    <mesh position={[x, 0, 0]}>
      <planeGeometry args={[20, 20]} />
      <meshBasicMaterial color="#ff0000" />
    </mesh>
  );
}

/** Moved by kadra's frame. */
function ByFrame() {
  const frame = useFrame();
  return <Square x={-40 + 2 * frame} />;
}

/** Moved by react-three-fiber's clock, which kadra sets to the frame's time. */
function ByClock() {
  const mesh = useRef<Mesh>(null);
  useThreeFrame((state) => {
    if (mesh.current) mesh.current.position.x = -40 + 60 * state.clock.elapsedTime;
  });
  return (
    <mesh ref={mesh}>
      <planeGeometry args={[20, 20]} />
      <meshBasicMaterial color="#ff0000" />
    </mesh>
  );
}

function Stage({ clock }: { clock: boolean }) {
  return (
    <ThreeLayer
      flat
      orthographic
      camera={{ position: [0, 0, 100], zoom: 1 }}
      style={{ background: '#ffffff' }}
    >
      {clock ? <ByClock /> : <ByFrame />}
    </ThreeLayer>
  );
}

export default defineComposition<{ clock: boolean }>({
  id: 'three-square',
  component: Stage,
  defaultProps: { clock: false },
  metadata: { width: 100, height: 100, fps: 30, durationInFrames: 60 },
});
