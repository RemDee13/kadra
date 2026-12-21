import lottie from 'lottie-web/build/player/esm/lottie_svg.min.js';
import { useLayoutEffect, useRef, useState, type CSSProperties } from 'react';
import { useClipTime } from '../media/clip.ts';
import { useLoaded } from '../media/use-loaded.ts';
import { useHold } from '../runtime/use-hold.ts';
import { imageCount, lottieFrame } from './frame.ts';

/** How the animation fills its element, keeping its shape or not. */
export type LottieFit = 'contain' | 'cover' | 'fill';

const ASPECT: Readonly<Record<LottieFit, string>> = {
  contain: 'xMidYMid meet',
  cover: 'xMidYMid slice',
  fill: 'none',
};

interface LottieOptions {
  /** Frames of the composition to skip at the start of the animation. Default: 0. */
  trimStart?: number | undefined;
  /** Above 1 plays faster, below 1 slower. Default: 1. */
  speed?: number | undefined;
  /** Starts the animation over after its last frame, instead of holding it. Default: false. */
  loop?: boolean | undefined;
  /** Default: `contain`, the whole animation in the element. */
  fit?: LottieFit | undefined;
  className?: string | undefined;
  /** The element fills its parent unless the style says otherwise. */
  style?: CSSProperties | undefined;
}

export type LottieProps = LottieOptions &
  (
    | {
        /**
         * The animation as Lottie JSON, e.g. `import data from './intro.json'`. Pass the same
         * object on every frame: a new one starts the animation anew.
         */
        animationData: object;
        src?: undefined;
      }
    | {
        /** The URL of a Lottie JSON file, from `assetUrl()` or an import with `?url`. */
        src: string;
        animationData?: undefined;
      }
  );

async function loadAnimation(src: string): Promise<object> {
  const response = await fetch(src);
  if (!response.ok) {
    throw new Error(`Could not load Lottie animation ${src}: HTTP ${String(response.status)}`);
  }
  const data: unknown = await response.json();
  if (typeof data !== 'object' || data === null || Array.isArray(data)) {
    throw new Error(`${src} is not a Lottie animation: its JSON is not an object`);
  }
  return data;
}

/**
 * A Lottie animation drawn as SVG by lottie-web, on the composition's clock: each frame
 * shows the animation at that frame's time, and the frame waits until the animation, its
 * fonts and its images have loaded.
 */
export function Lottie(props: LottieProps) {
  if (props.src !== undefined) return <LottieFromUrl {...props} src={props.src} />;
  return <LottieAnimation {...props} data={props.animationData} />;
}

function LottieFromUrl({ src, ...options }: LottieOptions & { src: string }) {
  const data = useLoaded(`Lottie ${src}`, `lottie:${src}`, () => loadAnimation(src));
  return data ? <LottieAnimation {...options} data={data} /> : null;
}

function LottieAnimation({
  data,
  trimStart,
  speed,
  loop = false,
  fit = 'contain',
  className,
  style,
}: LottieOptions & { data: object }) {
  const { sourceTime } = useClipTime('<Lottie>', { trimStart, speed });
  const container = useRef<HTMLDivElement>(null);
  const [animation, setAnimation] = useState<ReturnType<typeof lottie.loadAnimation>>();
  const [ready, setReady] = useState(false);
  useHold('Lottie animation', !ready);

  useLayoutEffect(() => {
    const element = container.current;
    if (!element) return;
    setReady(false);
    const item = lottie.loadAnimation({
      container: element,
      renderer: 'svg',
      loop: false,
      autoplay: false,
      // lottie-web writes into the data it is given; the caller's object stays as it was.
      animationData: structuredClone(data),
      rendererSettings: { preserveAspectRatio: ASPECT[fit] },
    });
    // For SVG, lottie-web reports the animation ready before its images have loaded, and
    // reports the images only if there are some.
    let shown = false;
    let images = imageCount(data) === 0;
    const check = () => {
      if (shown && images) setReady(true);
    };
    item.addEventListener('DOMLoaded', () => {
      shown = true;
      check();
    });
    item.addEventListener('loaded_images', () => {
      images = true;
      check();
    });
    setAnimation(item);
    return () => {
      item.destroy();
    };
  }, [data, fit]);

  useLayoutEffect(() => {
    if (!animation || !ready) return;
    const frame = lottieFrame({
      time: sourceTime,
      animationFps: animation.frameRate,
      animationFrames: animation.totalFrames,
      loop,
    });
    animation.goToAndStop(frame, true);
  }, [animation, ready, sourceTime, loop]);

  return (
    <div
      ref={container}
      className={className}
      style={{ width: '100%', height: '100%', overflow: 'hidden', ...style }}
    />
  );
}
