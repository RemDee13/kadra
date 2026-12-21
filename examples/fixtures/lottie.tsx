import { defineComposition, Layer } from 'kadra-video';
import { Lottie } from 'kadra-video/lottie';
import square from './lottie/square.json' with { type: 'json' };
import squareUrl from './lottie/square.json?url';

// A red 20 px square that moves from x = 15 to x = 85 over the animation's 30 frames.

interface SquareProps {
  fromUrl: boolean;
  loop: boolean;
  speed: number;
  trimStart: number;
}

function Square({ fromUrl, ...options }: SquareProps) {
  return (
    <Layer style={{ background: '#ffffff' }}>
      {fromUrl ? (
        <Lottie src={squareUrl} {...options} />
      ) : (
        <Lottie animationData={square} {...options} />
      )}
    </Layer>
  );
}

export default defineComposition<SquareProps>({
  id: 'lottie-square',
  component: Square,
  defaultProps: { fromUrl: false, loop: false, speed: 1, trimStart: 0 },
  metadata: { width: 100, height: 100, fps: 30, durationInFrames: 60 },
});
