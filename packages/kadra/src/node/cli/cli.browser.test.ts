import { mkdtemp, readdir, readFile, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { renderProcesses, runKadra, startKadra } from '../testing/cli.ts';
import { decodePng, pixelAt } from '../testing/png.ts';

const examples = path.resolve(import.meta.dirname, '../../../../../examples');
// Windows has no SIGINT to send to a child: kill() ends it at once, so Ctrl+C is not tested.
const NO_SIGINT = process.platform === 'win32';

/** A regular expression source that matches `text` only, such as a Windows path. */
function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

describe('kadra command', () => {
  let out: string;

  beforeAll(async () => {
    out = await mkdtemp(path.join(tmpdir(), 'kadra-cli-'));
  });

  afterAll(async () => {
    await rm(out, { recursive: true, force: true });
  });

  it('lists compositions, as JSON too', async () => {
    const text = await runKadra(['compositions', 'hello-world/index.tsx'], examples);
    expect(text).toMatchObject({
      code: 0,
      stdout: 'hello-world  1280×720  30 fps  90 frames (3.00 s)\n',
    });
    const json = await runKadra(['compositions', 'lower-third/index.tsx', '--json'], examples);
    const list = z
      .array(z.object({ id: z.string(), metadata: z.object({ durationInFrames: z.number() }) }))
      .parse(JSON.parse(json.stdout));
    expect(list.map(({ id }) => id)).toEqual(['lower-third']);
    expect(list[0]?.metadata.durationInFrames).toBe(150);
  });

  it('renders a still with props', async () => {
    const output = path.join(out, 'plate.png');
    const result = await runKadra(
      [
        'still',
        'hello-world/index.tsx',
        'hello-world',
        output,
        '--frame',
        '45',
        '--props',
        '{"title":"CLI"}',
      ],
      examples,
    );
    expect(result).toMatchObject({ code: 0, stdout: `${output}: frame 45 of hello-world\n` });
    const image = decodePng(await readFile(output));
    expect([image.width, image.height]).toEqual([1280, 720]);
    expect(pixelAt(image, 0, 0)[3]).toBe(255);
  });

  it('builds a site folder and renders from it as from the entry', async () => {
    const site = path.join(out, 'site');
    const built = await runKadra(['bundle', 'hello-world/index.tsx', site], examples);
    expect(built.code).toBe(0);
    expect(built.stdout).toMatch(/^Built hello-world\/index\.tsx into .+ \(kadra \d+\.\d+\.\d+/);
    expect(await readdir(site)).toEqual(
      expect.arrayContaining(['index.html', 'kadra-site.json', 'assets']),
    );
    const list = await runKadra(['compositions', site], examples);
    expect(list).toMatchObject({
      code: 0,
      stdout: 'hello-world  1280×720  30 fps  90 frames (3.00 s)\n',
    });
    const fromSite = path.join(out, 'from-site.png');
    const fromEntry = path.join(out, 'from-entry.png');
    for (const [project, output] of [
      [site, fromSite],
      ['hello-world/index.tsx', fromEntry],
    ] as const) {
      const result = await runKadra(
        ['still', project, 'hello-world', output, '--frame', '45'],
        examples,
      );
      expect(result.code, project).toBe(0);
    }
    const a = decodePng(await readFile(fromSite));
    const b = decodePng(await readFile(fromEntry));
    expect(Buffer.from(a.rgba).equals(Buffer.from(b.rgba))).toBe(true);
  });

  it('renders part of a video and reports it', async () => {
    const output = path.join(out, 'part.mp4');
    const result = await runKadra(
      [
        'render',
        'hello-world/index.tsx',
        'hello-world',
        output,
        '--from',
        '30',
        '--duration',
        '20',
        '--concurrency',
        '2',
      ],
      examples,
    );
    expect(result.code).toBe(0);
    expect(result.stdout).toMatch(
      new RegExp(`^${escapeRegExp(output)}: 20 frames, 1280×720, 30 fps, no sound, in \\d+ s\\n$`),
    );
    expect(result.stderr).toContain('hello-world: 20/20 frames (100%)');
    expect((await stat(output)).size).toBeGreaterThan(0);
  });

  it('fails with one line for a project mistake', async () => {
    const result = await runKadra(
      ['render', 'hello-world/index.tsx', 'nope', path.join(out, 'x.mp4')],
      examples,
    );
    expect(result).toMatchObject({
      code: 1,
      stdout: '',
      stderr: 'kadra: No composition "nope"; the project has "hello-world"\n',
    });
  });

  it.skipIf(NO_SIGINT)('serves a preview until Ctrl+C', async () => {
    const run = startKadra(['preview', 'hello-world/index.tsx', '--port', '0'], examples);
    try {
      await Promise.race([
        run.waitForStdout('Press Ctrl+C to stop.'),
        run.done.then(({ stderr }) => Promise.reject(new Error(stderr))),
      ]);
      const url = /at (http:\/\/127\.0\.0\.1:\d+\/[\w-]+\/)\n/.exec(run.output().stdout)?.[1];
      if (url === undefined) throw new Error(`No address in ${run.output().stdout}`);
      const page = await fetch(url);
      expect(page.status).toBe(200);
      expect(await page.text()).toContain('<title>index.tsx · kadra preview</title>');
      expect((await fetch(`${url}render/`)).status).toBe(200);
    } finally {
      run.child.kill('SIGINT');
    }
    const result = await run.done;
    expect(result.code).toBe(0);
    expect(result.stderr).toBe('');
  });

  it.skipIf(NO_SIGINT)(
    'stops on Ctrl+C, deletes the unfinished file and leaves no programs running',
    async () => {
      const dir = await mkdtemp(path.join(out, 'stopped-'));
      const before = new Set(await renderProcesses());
      const run = startKadra(
        [
          'render',
          'hello-world/index.tsx',
          'hello-world',
          path.join(dir, 'stopped.mp4'),
          '--concurrency',
          '2',
        ],
        examples,
      );
      await run.waitForStderr('(10%)');
      run.child.kill('SIGINT');
      const result = await run.done;
      expect(result.code).toBe(130);
      expect(result.stderr).toMatch(/Stopped\.\n$/);
      expect(await readdir(dir)).toEqual([]);
      const left = (await renderProcesses()).filter((pid) => !before.has(pid));
      expect(left).toEqual([]);
    },
  );
});
