import { rm } from 'node:fs/promises';

/**
 * Removes a file or a folder with all it holds, if it is there. Windows refuses to remove a
 * file that a program has open, and a program that was just stopped may hold it for a
 * moment longer, so the removal tries again for about a second and a half.
 */
export async function removePath(target: string): Promise<void> {
  await rm(target, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
}
