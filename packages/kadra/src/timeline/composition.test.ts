import { isValidElement } from 'react';
import { describe, expect, it } from 'vitest';
import { defineComposition, validateMetadata, type Composition } from './composition.ts';

const METADATA = { width: 1920, height: 1080, fps: 30, durationInFrames: 150 };

function Title({ text }: { text: string }) {
  return text;
}

describe('defineComposition', () => {
  it('describes a composition with fixed metadata', async () => {
    const composition = defineComposition({
      id: 'intro',
      component: Title,
      defaultProps: { text: 'Hello' },
      metadata: METADATA,
    });
    expect(composition.kind).toBe('kadra.composition');
    expect(composition.id).toBe('intro');
    expect(composition.defaultProps).toEqual({ text: 'Hello' });
    expect(await composition.resolveMetadata({ text: 'Bye' })).toEqual(METADATA);
    expect(Object.isFrozen(composition)).toBe(true);
  });

  it('computes metadata from the props, sync or async', async () => {
    const sync = defineComposition({
      id: 'sync',
      component: Title,
      defaultProps: { text: 'ab' },
      metadata: ({ text }) => ({ ...METADATA, durationInFrames: text.length * 10 }),
    });
    const async = defineComposition({
      id: 'async',
      component: Title,
      defaultProps: { text: 'ab' },
      metadata: ({ text }) => Promise.resolve({ ...METADATA, durationInFrames: text.length }),
    });
    expect((await sync.resolveMetadata({ text: 'abc' })).durationInFrames).toBe(30);
    expect((await async.resolveMetadata({ text: 'abcd' })).durationInFrames).toBe(4);
  });

  it('keeps only the four metadata fields', async () => {
    const withExtra = { ...METADATA, background: 'red' };
    const composition = defineComposition({
      id: 'extra',
      component: Title,
      defaultProps: { text: '' },
      metadata: () => withExtra,
    });
    expect(await composition.resolveMetadata({ text: '' })).toEqual(METADATA);
  });

  it('renders the component with the given props', () => {
    const composition = defineComposition({
      id: 'intro',
      component: Title,
      defaultProps: { text: 'Hello' },
      metadata: METADATA,
    });
    const element = composition.render({ text: 'Bye' });
    expect(isValidElement(element)).toBe(true);
    expect(element.type).toBe(Title);
    expect(element.props).toEqual({ text: 'Bye' });
  });

  it('types a list of compositions with different props', () => {
    const list: Composition[] = [
      defineComposition({
        id: 'a',
        component: Title,
        defaultProps: { text: '' },
        metadata: METADATA,
      }),
      defineComposition({
        id: 'b',
        component: ({ count }: { count: number }) => String(count),
        defaultProps: { count: 1 },
        metadata: METADATA,
      }),
    ];
    expect(list.map((c) => c.id)).toEqual(['a', 'b']);
  });

  it.each(['', '-intro', 'intro scene', 'intro/1', 'intro.v2'])('rejects the id "%s"', (id) => {
    expect(() =>
      defineComposition({ id, component: Title, defaultProps: { text: '' }, metadata: METADATA }),
    ).toThrow(RangeError);
  });

  it('rejects fixed metadata at definition time', () => {
    expect(() =>
      defineComposition({
        id: 'bad',
        component: Title,
        defaultProps: { text: '' },
        metadata: { ...METADATA, width: 0 },
      }),
    ).toThrow('Composition "bad": width must be a positive integer, got 0');
  });

  it('rejects computed metadata when it is resolved', async () => {
    const composition = defineComposition({
      id: 'late',
      component: Title,
      defaultProps: { text: '' },
      metadata: () => ({ ...METADATA, durationInFrames: 0 }),
    });
    await expect(composition.resolveMetadata({ text: '' })).rejects.toThrow(
      'durationInFrames must be a positive integer',
    );
  });
});

describe('validateMetadata', () => {
  it('lists every problem at once', () => {
    expect(() =>
      validateMetadata('x', { width: 1.5, height: -1, fps: 0, durationInFrames: Number.NaN }),
    ).toThrow(
      'Composition "x": width must be a positive integer, got 1.5; ' +
        'height must be a positive integer, got -1; fps must be a positive number, got 0; ' +
        'durationInFrames must be a positive integer, got NaN',
    );
  });

  it('accepts a fractional frame rate', () => {
    expect(validateMetadata('x', { ...METADATA, fps: 29.97 }).fps).toBe(29.97);
  });
});
