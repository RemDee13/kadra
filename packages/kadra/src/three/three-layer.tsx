import { Canvas, useThree, type CanvasProps } from '@react-three/fiber';
import { Suspense, useLayoutEffect, useState } from 'react';
import { useHold } from '../runtime/use-hold.ts';
import { useFrame, useTimeline } from '../timeline/hooks.ts';
import { Layer } from '../timeline/layer.tsx';

/** The props of react-three-fiber's `<Canvas>`, except `frameloop`: kadra draws each frame. */
export type ThreeLayerProps = Omit<CanvasProps, 'frameloop'>;

/**
 * A full-frame layer drawn by three.js through react-three-fiber. Its children are a 3D
 * scene, which reads the frame with `useFrame()` as any scene does; each frame is drawn
 * once the scene has committed, and the frame waits for it and for anything it suspends on,
 * such as a model or a texture loading.
 */
export function ThreeLayer({ children, gl, style, className, ...canvas }: ThreeLayerProps) {
  const frame = useFrame();
  const { fps } = useTimeline();
  const [drawn, setDrawn] = useState<number>();
  useHold('3D scene', drawn !== frame);
  return (
    <Layer style={style} className={className}>
      {/* The canvas suspends while its scene loads; the frame stays held all the while. */}
      <Suspense fallback={null}>
        <Canvas {...canvas} frameloop="never" gl={keepDrawing(gl)}>
          {children}
          <DrawFrame frame={frame} time={frame / fps} onDrawn={setDrawn} />
        </Canvas>
      </Suspense>
    </Layer>
  );
}

/**
 * Keeps the last drawing on the canvas until the next one, so a capture always finds it;
 * a renderer, or a function that makes one, is the caller's to set up.
 */
function keepDrawing(gl: CanvasProps['gl']): NonNullable<CanvasProps['gl']> {
  if (gl === undefined) return { preserveDrawingBuffer: true };
  if (typeof gl === 'function' || 'render' in gl) return gl;
  return { preserveDrawingBuffer: true, ...gl };
}

interface DrawFrameProps {
  frame: number;
  /** Seconds from the start of the layer: the scene's clock. */
  time: number;
  onDrawn: (frame: number) => void;
}

/** Draws the scene after the rest of it has committed, then lets the frame go. */
function DrawFrame({ frame, time, onDrawn }: DrawFrameProps) {
  const advance = useThree((state) => state.advance);
  // A new size or camera needs a new drawing too.
  useThree((state) => state.size);
  useThree((state) => state.camera);
  useLayoutEffect(() => {
    advance(time);
    onDrawn(frame);
  });
  return null;
}
