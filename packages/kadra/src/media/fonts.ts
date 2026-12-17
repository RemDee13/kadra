import { useLoaded } from './use-loaded.ts';

export interface FontSource {
  /** The name to use in `font-family`. */
  family: string;
  /** URL of the font file, e.g. from assetUrl() or an import. */
  src: string;
  /** A weight or a range such as `'100 900'` for a variable font. Default: `'400'`. */
  weight?: string | undefined;
  /** Default: `'normal'`. */
  style?: 'normal' | 'italic' | undefined;
}

async function loadFont(font: FontSource): Promise<void> {
  const face = new FontFace(font.family, `url("${font.src.replace(/"/g, '%22')}")`, {
    weight: font.weight ?? '400',
    style: font.style ?? 'normal',
  });
  try {
    document.fonts.add(await face.load());
  } catch (error) {
    throw new Error(`Could not load font "${font.family}" from ${font.src}`, { cause: error });
  }
}

/** Loads the fonts and holds the frame until they are in; true once they are. */
export function useFonts(fonts: readonly FontSource[]): boolean {
  const key = `fonts:${JSON.stringify(
    fonts.map(({ family, src, weight, style }) => [
      family,
      src,
      weight ?? '400',
      style ?? 'normal',
    ]),
  )}`;
  const loaded = useLoaded(`Fonts ${fonts.map((font) => font.family).join(', ')}`, key, () =>
    Promise.all(fonts.map(loadFont)).then(() => true),
  );
  return loaded === true;
}
