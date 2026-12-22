import { readFile } from 'node:fs/promises';
import { z } from 'zod';

const Manifest = z.object({ version: z.string() });

let cached: Promise<string> | undefined;

/** The version of this kadra-video. */
export function kadraVersion(): Promise<string> {
  // dist/node and src/node are both two folders below the package.
  cached ??= readFile(new URL('../../package.json', import.meta.url), 'utf8').then(
    (text) => Manifest.parse(JSON.parse(text)).version,
  );
  return cached;
}
