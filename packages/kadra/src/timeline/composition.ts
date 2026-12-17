import { createElement, type ComponentType, type ReactElement } from 'react';

export interface CompositionMetadata {
  readonly width: number;
  readonly height: number;
  readonly fps: number;
  readonly durationInFrames: number;
}

export interface CompositionDefinition<P extends object> {
  /** Used on the command line and in file names: letters, digits, `-` and `_`. */
  id: string;
  component: ComponentType<P>;
  defaultProps: P;
  /** Fixed numbers, or computed from the props, e.g. a length that depends on the content. */
  metadata:
    CompositionMetadata | ((props: P) => CompositionMetadata | Promise<CompositionMetadata>);
}

// Methods, not function properties: a list of compositions with different props then
// still types as Composition[].
export interface Composition<P extends object = object> {
  readonly kind: 'kadra.composition';
  readonly id: string;
  readonly defaultProps: P;
  render(props: P): ReactElement;
  resolveMetadata(props: P): Promise<CompositionMetadata>;
}

const ID = /^[A-Za-z0-9][A-Za-z0-9_-]*$/;

export function defineComposition<P extends object>(
  definition: CompositionDefinition<P>,
): Composition<P> {
  const { id, component, defaultProps, metadata } = definition;
  if (!ID.test(id)) {
    throw new RangeError(
      `Composition id "${id}" must start with a letter or digit and contain only letters, digits, "-" and "_"`,
    );
  }
  let resolveMetadata: (props: P) => Promise<CompositionMetadata>;
  if (typeof metadata === 'function') {
    resolveMetadata = async (props) => validateMetadata(id, await metadata(props));
  } else {
    // Fixed numbers fail at definition time, before any render starts.
    const fixed = validateMetadata(id, metadata);
    resolveMetadata = () => Promise.resolve(fixed);
  }
  return Object.freeze({
    kind: 'kadra.composition',
    id,
    defaultProps,
    render: (props: P) => createElement(component, props),
    resolveMetadata,
  });
}

export function validateMetadata(id: string, metadata: CompositionMetadata): CompositionMetadata {
  const { width, height, fps, durationInFrames } = metadata;
  const problems: string[] = [];
  if (!isPositiveInteger(width)) {
    problems.push(`width must be a positive integer, got ${String(width)}`);
  }
  if (!isPositiveInteger(height)) {
    problems.push(`height must be a positive integer, got ${String(height)}`);
  }
  if (!Number.isFinite(fps) || fps <= 0) {
    problems.push(`fps must be a positive number, got ${String(fps)}`);
  }
  if (!isPositiveInteger(durationInFrames)) {
    problems.push(`durationInFrames must be a positive integer, got ${String(durationInFrames)}`);
  }
  if (problems.length > 0) {
    throw new RangeError(`Composition "${id}": ${problems.join('; ')}`);
  }
  return Object.freeze({ width, height, fps, durationInFrames });
}

function isPositiveInteger(value: number): boolean {
  return Number.isInteger(value) && value > 0;
}
