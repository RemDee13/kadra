# 3D

`<ThreeLayer>` from `kadra-video/three` draws a 3D scene with [three.js](https://threejs.org) through [react-three-fiber](https://r3f.docs.pmnd.rs), as a layer of a composition. The scene is written as React components, as in any react-three-fiber project, and kadra draws it once per frame.

three.js and react-three-fiber are not installed with kadra. Add them to the project that uses `<ThreeLayer>`:

```bash
npm install three @react-three/fiber
npm install --save-dev @types/three
```

## A scene

```tsx
import { interpolate, useFrame } from 'kadra-video';
import { ThreeLayer } from 'kadra-video/three';

function Cube() {
  const frame = useFrame();
  return (
    <mesh rotation={[0.4, interpolate(frame, [0, 90], [0, Math.PI * 2]), 0]}>
      <boxGeometry args={[1, 1, 1]} />
      <meshStandardMaterial color="#e07a5f" />
    </mesh>
  );
}

export function Spin() {
  return (
    <ThreeLayer camera={{ position: [0, 0, 3] }} style={{ background: '#14213d' }}>
      <ambientLight intensity={0.5} />
      <directionalLight position={[2, 3, 4]} />
      <Cube />
    </ThreeLayer>
  );
}
```

`<ThreeLayer>` fills the frame, like `Layer`, and takes the props of react-three-fiber's `<Canvas>`: `camera`, `orthographic`, `shadows`, `flat`, `dpr`, `gl` and the rest, but not `frameloop`, since kadra decides when to draw. The canvas is transparent where the scene draws nothing, so layers under it show through.

## Time

Inside the layer, `useFrame()` and `useTimeline()` from kadra give the frame as everywhere else, and an animation that depends only on the frame looks the same in a render, in parallel tabs and in the preview.

react-three-fiber's own `useFrame((state, delta) => …)` runs once per frame too, and kadra sets `state.clock.elapsedTime` to the frame's time in seconds from the start of the layer. Use `elapsedTime`, not `delta`: a render in several tabs draws frames out of order, so `delta` jumps, and an animation that adds up `delta` would differ from tab to tab.

## When the frame is ready

The frame waits until the scene has committed and been drawn. A model or a texture loaded with react-three-fiber's `useLoader`, or with drei's helpers, suspends the scene while it loads, and the frame waits for that too. Load such files from the project, by import or `assetUrl()`.

WebGL in kadra's Chrome runs in software, with SwiftShader, so a frame looks the same on every machine. Heavy scenes render slower than on a graphics card; keep the polygon count and the shadow maps modest.
