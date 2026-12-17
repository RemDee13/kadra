import {
  defineComposition,
  keyframes,
  Layer,
  Sequence,
  useFonts,
  useFrame,
  Video,
} from 'kadra-video';
import robotoSlab from '../fixtures/fonts/RobotoSlab-Variable.ttf';
import clip from './clip.mp4';

interface VideoWithTitleProps {
  title: string;
  caption: string;
}

function Title({ title, caption }: VideoWithTitleProps) {
  // The frame waits for the font, so no frame is drawn with a fallback.
  useFonts([{ family: 'Roboto Slab', src: robotoSlab, weight: '100 900' }]);
  const frame = useFrame();
  const opacity = keyframes(frame, [
    { frame: 0, value: 0, easing: 'ease-out' },
    { frame: 15, value: 1 },
  ]);
  const rise = keyframes(frame, [
    { frame: 0, value: 30, easing: 'ease-out' },
    { frame: 20, value: 0 },
  ]);
  return (
    <Layer
      style={{
        display: 'flex',
        flexDirection: 'column',
        justifyContent: 'flex-end',
        padding: '0 80px 72px',
        background: 'linear-gradient(to top, rgba(10, 12, 20, 0.85) 0%, rgba(10, 12, 20, 0) 45%)',
        color: '#ffffff',
        fontFamily: '"Roboto Slab", serif',
        opacity,
        transform: `translateY(${String(rise)}px)`,
      }}
    >
      <div style={{ fontSize: 64, fontWeight: 800, lineHeight: 1.1 }}>{title}</div>
      <div style={{ fontSize: 30, fontWeight: 300, marginTop: 12 }}>{caption}</div>
    </Layer>
  );
}

function VideoWithTitle(props: VideoWithTitleProps) {
  return (
    <>
      <Video
        src={clip}
        // The sound fades in over the first half second.
        volume={(frame) => Math.min(1, frame / 15)}
        style={{
          position: 'absolute',
          inset: 0,
          width: '100%',
          height: '100%',
          objectFit: 'cover',
        }}
      />
      <Sequence from={20}>
        <Title {...props} />
      </Sequence>
    </>
  );
}

export default [
  defineComposition<VideoWithTitleProps>({
    id: 'video-with-title',
    component: VideoWithTitle,
    defaultProps: {
      title: 'Frame-exact video',
      caption: 'Decoded by ffmpeg, drawn in Chrome, titled in React',
    },
    metadata: { width: 1280, height: 720, fps: 30, durationInFrames: 90 },
  }),
];
