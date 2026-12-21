// Follows the quick start of the README in an empty folder, with kadra packed as it
// would be published: installs it with npm, then runs the README's code and command.
// Needs the network for npm, ffmpeg on the PATH, and builds the package first.

import { spawnSync, type SpawnSyncOptions } from 'node:child_process';
import { copyFile, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { z } from 'zod';

const root = path.resolve(import.meta.dirname, '..');

/** The code blocks of a Markdown file, with their language. */
export function codeBlocks(markdown: string): { lang: string; code: string }[] {
  const blocks: { lang: string; code: string }[] = [];
  const fence = /^```(\w*)\n([\s\S]*?)^```$/gm;
  for (const match of markdown.matchAll(fence)) {
    blocks.push({ lang: match[1] ?? '', code: match[2] ?? '' });
  }
  return blocks;
}

/** The README's scenes file and its shell lines, as a reader would copy them. */
export function quickStart(markdown: string): { scenes: string; commands: string[] } {
  const blocks = codeBlocks(markdown);
  const scenes = blocks.find(
    (block) => block.lang === 'tsx' && block.code.startsWith('// scenes.tsx'),
  );
  if (!scenes) throw new Error('The README has no tsx block starting with "// scenes.tsx"');
  const commands = blocks
    .filter((block) => block.lang === 'bash')
    .flatMap((block) => block.code.split('\n'))
    .map((line) => line.replace(/\s+#.*$/, '').trim())
    .filter((line) => line.startsWith('npm install kadra-video') || line.startsWith('npx kadra '));
  if (!commands.some((line) => line.startsWith('npx kadra render'))) {
    throw new Error('The README has no "npx kadra render" line');
  }
  return { scenes: scenes.code, commands };
}

function run(command: string, args: readonly string[], options: SpawnSyncOptions): string {
  const started = performance.now();
  const result = spawnSync(command, args, { encoding: 'utf8', ...options });
  const output = result.error
    ? result.error.message
    : `${String(result.stdout)}${String(result.stderr)}`.trim();
  if (result.status !== 0) {
    throw new Error(`${command} ${args.join(' ')} failed (${String(result.status)}):\n${output}`);
  }
  console.log(
    `  ${((performance.now() - started) / 1000).toFixed(1)} s  ${command} ${args.join(' ')}`,
  );
  return String(result.stdout);
}

const Manifest = z.object({ devDependencies: z.record(z.string(), z.string()) });
const Streams = z.object({
  streams: z.array(
    z.object({
      codec_name: z.string(),
      width: z.number().optional(),
      height: z.number().optional(),
      nb_frames: z.string().optional(),
    }),
  ),
});

async function main(): Promise<void> {
  const { scenes, commands } = quickStart(await readFile(path.join(root, 'README.md'), 'utf8'));
  const manifest = Manifest.parse(
    JSON.parse(await readFile(path.join(root, 'packages', 'kadra', 'package.json'), 'utf8')),
  );
  const dir = await mkdtemp(path.join(tmpdir(), 'kadra-quick-start-'));
  try {
    console.log(`Quick start in ${dir}`);
    // pnpm is a .cmd file on Windows, which Node starts only through a shell.
    const pnpm = { cwd: root, shell: process.platform === 'win32' };
    run('pnpm', ['--filter', 'kadra-video', 'build'], pnpm);
    run('pnpm', ['--filter', 'kadra-video', 'pack', '--pack-destination', dir], pnpm);
    const tarball = (await readdir(dir)).find((name) => name.endsWith('.tgz'));
    if (!tarball) throw new Error('pnpm pack wrote no tarball');
    await writeFile(
      path.join(dir, 'package.json'),
      `${JSON.stringify({ name: 'quick-start', private: true, type: 'module' }, null, 2)}\n`,
    );
    await writeFile(path.join(dir, 'scenes.tsx'), scenes);
    await copyFile(
      path.join(root, 'examples', 'video-with-title', 'clip.mp4'),
      path.join(dir, 'clip.mp4'),
    );
    for (const command of commands) {
      // The packed kadra stands in for the one on npm, with the React kadra is tested with.
      const line = command.startsWith('npm install kadra-video')
        ? `npm install --no-audit --no-fund ./${tarball} react@${manifest.devDependencies.react ?? ''} react-dom@${manifest.devDependencies['react-dom'] ?? ''}`
        : command;
      run('sh', ['-c', line], { cwd: dir, stdio: ['ignore', 'pipe', 'pipe'] });
    }
    const probe = Streams.parse(
      JSON.parse(
        run('ffprobe', ['-v', 'error', '-show_streams', '-of', 'json', 'out/intro.mp4'], {
          cwd: dir,
        }),
      ),
    );
    const [video, audio] = probe.streams;
    if (
      video?.codec_name !== 'h264' ||
      video.width !== 1920 ||
      video.height !== 1080 ||
      video.nb_frames !== '150'
    ) {
      throw new Error(`out/intro.mp4 is not the expected video: ${JSON.stringify(probe.streams)}`);
    }
    if (audio?.codec_name !== 'aac') throw new Error('out/intro.mp4 has no AAC sound');
    console.log('Quick start OK: out/intro.mp4 is 150 frames of 1920×1080 H.264 with sound.');
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

if (import.meta.main) {
  try {
    await main();
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  }
}
