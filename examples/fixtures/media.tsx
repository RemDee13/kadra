import { useLayoutEffect, useRef } from 'react';
import {
  assetUrl,
  Audio,
  defineComposition,
  Image,
  Layer,
  useFonts,
  useFrame,
  useImage,
  useVideoFrame,
  Video,
} from 'kadra-video';
import robotoSlab from './fonts/RobotoSlab-Variable.ttf';

// Small projects for the media tests of kadra, not examples to copy.

const fill = { position: 'absolute', inset: 0, width: '100%', height: '100%' } as const;

function ImageFile({ name }: { name: string }) {
  return <Image src={assetUrl('media', name)} style={fill} />;
}

/** Draws the image itself, as a scene that needs its pixels would. */
function ImageCanvas({ name }: { name: string }) {
  const image = useImage(assetUrl('media', name));
  const ref = useRef<HTMLCanvasElement>(null);
  useLayoutEffect(() => {
    const context = ref.current?.getContext('2d');
    if (image && context) context.drawImage(image, 0, 0, 64, 48);
  }, [image]);
  return <canvas ref={ref} width={64} height={48} style={fill} />;
}

/** Green once the font is in, red before: a frame captured too early is red. */
function Font({ src }: { src: string }) {
  const loaded = useFonts([{ family: 'Test Slab', src, weight: '100 900' }]);
  const ready = loaded && document.fonts.check('700 16px "Test Slab"');
  return <Layer style={{ background: ready ? '#00ff00' : '#ff0000' }} />;
}

interface VideoFileProps {
  name: string;
  trimStart: number;
  speed: number;
}

function VideoFile({ name, trimStart, speed }: VideoFileProps) {
  return <Video src={assetUrl('media', name)} trimStart={trimStart} speed={speed} style={fill} />;
}

/** Green once the hook has a frame to draw. */
function VideoFrameProbe({ name }: { name: string }) {
  const frame = useVideoFrame(assetUrl('media', name));
  return <Layer style={{ background: frame ? '#00ff00' : '#ff0000' }} />;
}

/** One clip at a fixed level, one that fades in, and one that is muted. */
function Sounds({ name }: { name: string }) {
  const frame = useFrame();
  return (
    <>
      <Audio src={assetUrl('media', name)} volume={0.5} />
      <Video
        src={assetUrl('media', name)}
        trimStart={30}
        speed={2}
        volume={(clipFrame) => Math.min(1, clipFrame / 10)}
        style={fill}
      />
      <Audio src={assetUrl('media', name)} muted />
      {frame >= 5 ? <Audio src={assetUrl('media', name)} volume={0} /> : null}
    </>
  );
}

const small = { width: 64, height: 48, fps: 30, durationInFrames: 10 };
const clip = { width: 640, height: 360, fps: 30, durationInFrames: 150 };

export default [
  defineComposition({
    id: 'image',
    component: ImageFile,
    defaultProps: { name: 'dot.png' },
    metadata: small,
  }),
  defineComposition({
    id: 'image-canvas',
    component: ImageCanvas,
    defaultProps: { name: 'dot.png' },
    metadata: small,
  }),
  defineComposition({
    id: 'font',
    component: Font,
    defaultProps: { src: robotoSlab },
    metadata: small,
  }),
  defineComposition({
    id: 'video',
    component: VideoFile,
    defaultProps: { name: 'clip.mp4', trimStart: 0, speed: 1 },
    metadata: clip,
  }),
  defineComposition({
    id: 'video-frame',
    component: VideoFrameProbe,
    defaultProps: { name: 'clip.mp4' },
    metadata: small,
  }),
  defineComposition({
    id: 'sounds',
    component: Sounds,
    defaultProps: { name: 'clip.mp4' },
    metadata: clip,
  }),
];
