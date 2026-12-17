import type { ComponentProps } from 'react';
import { useLoaded } from './use-loaded.ts';

async function loadImage(src: string): Promise<HTMLImageElement> {
  const image = new window.Image();
  image.src = src;
  try {
    await image.decode();
  } catch (error) {
    throw new Error(`Could not load image ${src}`, { cause: error });
  }
  return image;
}

/**
 * The image at `src`, loaded and decoded, to draw on a canvas; `null` while it loads,
 * and the frame is held until then.
 */
export function useImage(src: string): HTMLImageElement | null {
  return useLoaded(`Image ${src}`, `image:${src}`, () => loadImage(src));
}

export type ImageProps = Omit<ComponentProps<'img'>, 'src'> & { src: string };

/** An `<img>` the frame waits for; a file that does not load fails the frame. */
export function Image({ src, alt = '', ...rest }: ImageProps) {
  const image = useImage(src);
  return image ? <img {...rest} src={src} alt={alt} /> : null;
}
