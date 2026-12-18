import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { holdViteEnv, withViteEnv } from './vite-env.ts';

const KEYS = ['NODE_ENV', 'VITE_USER_NODE_ENV', 'BROWSER', 'BROWSER_ARGS'];

describe('holdViteEnv', () => {
  let saved: Record<string, string | undefined>;

  beforeEach(() => {
    saved = Object.fromEntries(KEYS.map((key) => [key, process.env[key]]));
    for (const key of KEYS) Reflect.deleteProperty(process.env, key);
  });

  afterEach(() => {
    for (const key of KEYS) {
      const value = saved[key];
      if (value === undefined) Reflect.deleteProperty(process.env, key);
      else process.env[key] = value;
    }
  });

  it('unsets what was unset once the last of overlapping holders releases', () => {
    const first = holdViteEnv();
    process.env.NODE_ENV = 'production';
    process.env.BROWSER = 'none';
    const second = holdViteEnv();
    first();
    expect(process.env.NODE_ENV).toBe('production');
    second();
    expect(process.env.NODE_ENV).toBeUndefined();
    expect(process.env.BROWSER).toBeUndefined();
  });

  it('keeps what was set before the first hold', () => {
    process.env.NODE_ENV = 'test';
    const release = holdViteEnv();
    process.env.VITE_USER_NODE_ENV = 'development';
    release();
    expect(process.env.NODE_ENV).toBe('test');
    expect(process.env.VITE_USER_NODE_ENV).toBeUndefined();
  });

  it('counts a release called twice once', () => {
    const first = holdViteEnv();
    const second = holdViteEnv();
    process.env.NODE_ENV = 'development';
    first();
    first();
    expect(process.env.NODE_ENV).toBe('development');
    second();
    expect(process.env.NODE_ENV).toBeUndefined();
  });

  it('releases when the work fails', async () => {
    await expect(
      withViteEnv(() => {
        process.env.NODE_ENV = 'production';
        return Promise.reject(new Error('build failed'));
      }),
    ).rejects.toThrow('build failed');
    expect(process.env.NODE_ENV).toBeUndefined();
  });
});
