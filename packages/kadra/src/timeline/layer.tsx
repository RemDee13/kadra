import type { ComponentProps, CSSProperties } from 'react';

export type LayerProps = ComponentProps<'div'>;

const FILL: CSSProperties = { position: 'absolute', inset: 0 };

/** A full-frame layer. Layers stack in the order they appear, the last one on top. */
export function Layer({ style, ...rest }: LayerProps) {
  return <div {...rest} style={style ? { ...FILL, ...style } : FILL} />;
}
