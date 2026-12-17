import { freemem } from 'node:os';
import { runProcess } from '../process.ts';

/** Memory one more tab may take: two to three times what a 720p render measured. */
const BYTES_PER_TAB = 300 * 1024 * 1024;
const MAX_TABS = 8;

/** Half the cores, as far as free memory allows, between 1 and 8. */
export function defaultConcurrency(cores: number, availableBytes: number): number {
  const byCores = Math.floor(cores / 2);
  const byMemory = Math.floor(availableBytes / BYTES_PER_TAB);
  return Math.max(1, Math.min(byCores, byMemory, MAX_TABS));
}

/**
 * Memory the system could give to new tabs. macOS counts the file cache as used, so its
 * free memory is far below what is really available; vm_stat has the pages it can reclaim.
 */
export async function availableMemory(): Promise<number> {
  if (process.platform !== 'darwin') return freemem();
  try {
    const { code, stdout } = await runProcess('vm_stat', []);
    if (code !== 0) return freemem();
    return parseVmStat(stdout.toString('utf8')) ?? freemem();
  } catch {
    return freemem();
  }
}

export function parseVmStat(text: string): number | undefined {
  const pageSize = Number(/page size of (\d+) bytes/.exec(text)?.[1]);
  if (!(pageSize > 0)) return undefined;
  const pages = (name: string) =>
    Number(new RegExp(`Pages ${name}:\\s+(\\d+)`).exec(text)?.[1] ?? 0);
  return (pages('free') + pages('inactive') + pages('speculative') + pages('purgeable')) * pageSize;
}
