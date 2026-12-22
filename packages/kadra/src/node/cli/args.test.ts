import { describe, expect, it } from 'vitest';
import { parseCommand, UsageError } from './args.ts';

const fails = (argv: string[], message: string) => {
  expect(() => parseCommand(argv)).toThrow(UsageError);
  expect(() => parseCommand(argv)).toThrow(message);
};

describe('parseCommand', () => {
  it('shows help without a command, and for one command', () => {
    expect(parseCommand([])).toEqual({ kind: 'help', topic: undefined });
    expect(parseCommand(['--help'])).toEqual({ kind: 'help', topic: undefined });
    expect(parseCommand(['help', 'render'])).toEqual({ kind: 'help', topic: 'render' });
    expect(parseCommand(['still', '-h'])).toEqual({ kind: 'help', topic: 'still' });
    expect(parseCommand(['--version'])).toEqual({ kind: 'version' });
  });

  it('reads a render with its options', () => {
    expect(
      parseCommand([
        'render',
        'scenes.tsx',
        'intro',
        'out/intro.mov',
        '--props',
        '{"title":"Hi"}',
        '--codec',
        'prores-4444',
        '--alpha',
        '--concurrency',
        '3',
        '--from',
        '10',
        '--duration',
        '20',
        '--asset-root',
        'footage=/data/footage',
        '--asset-root',
        'music=./music',
        '--ffmpeg',
        '/opt/ffmpeg',
      ]),
    ).toEqual({
      kind: 'render',
      entry: 'scenes.tsx',
      composition: 'intro',
      output: 'out/intro.mov',
      props: { json: '{"title":"Hi"}' },
      codec: 'prores-4444',
      alpha: true,
      crf: undefined,
      imageFormat: undefined,
      jpegQuality: undefined,
      concurrency: 3,
      from: 10,
      duration: 20,
      muted: false,
      assetRoots: { footage: '/data/footage', music: './music' },
      ffmpegPath: '/opt/ffmpeg',
      ffprobePath: undefined,
      chromePath: undefined,
      network: undefined,
    });
  });

  it('cuts scenes off from the network with --network local', () => {
    const network = (...argv: string[]) => {
      const command = parseCommand(['still', 'a.tsx', 'c', 'out.png', ...argv]);
      return command.kind === 'still' ? command.network : undefined;
    };
    expect(network()).toBeUndefined();
    expect(network('--network', 'local')).toBe('local');
    expect(network('--network', 'all')).toBe('all');
    expect(() => network('--network', 'none')).toThrow('--network takes all or local; got "none"');
    expect(() => parseCommand(['preview', 'a.tsx', '--network', 'local'])).toThrow(/network/);
  });

  it('takes VP9 for a .webm file, GIF for a .gif file and H.264 otherwise, unless told', () => {
    const codec = (...argv: string[]) => {
      const command = parseCommand(['render', 'a.tsx', 'c', ...argv]);
      return command.kind === 'render' ? command.codec : undefined;
    };
    expect(codec('out.webm')).toBe('vp9');
    expect(codec('out.GIF')).toBe('gif');
    expect(codec('out.MOV')).toBe('h264');
    expect(codec('frames', '--codec', 'png')).toBe('png');
  });

  it('reads props from a file with @', () => {
    const command = parseCommand([
      'still',
      'a.tsx',
      'c',
      'f.png',
      '--props',
      '@props.json',
      '--frame',
      '45',
    ]);
    expect(command).toMatchObject({ kind: 'still', props: { file: 'props.json' }, frame: 45 });
  });

  it('reads the other commands', () => {
    expect(parseCommand(['compositions', 'a.tsx', '--json'])).toMatchObject({
      kind: 'compositions',
      entry: 'a.tsx',
      json: true,
    });
    expect(
      parseCommand(['preview', 'a.tsx', '--port', '0', '--asset-root', 'media=clips']),
    ).toEqual({
      kind: 'preview',
      entry: 'a.tsx',
      assetRoots: { media: 'clips' },
      ffmpegPath: undefined,
      ffprobePath: undefined,
      port: 0,
    });
    expect(parseCommand(['preview', 'a.tsx'])).toMatchObject({ port: undefined });
    expect(parseCommand(['browser', 'install', '--project'])).toEqual({
      kind: 'browser-install',
      project: true,
    });
    expect(parseCommand(['bundle', 'a.tsx', 'site'])).toEqual({
      kind: 'bundle',
      entry: 'a.tsx',
      outDir: 'site',
    });
    expect(parseCommand(['bundle', '--help'])).toEqual({ kind: 'help', topic: 'bundle' });
  });

  it('explains mistakes', () => {
    fails(
      ['draw'],
      'Unknown command "draw"; kadra has render, still, preview, compositions, bundle, browser',
    );
    fails(
      ['render', 'a.tsx', 'intro'],
      'kadra render takes <entry> <composition> <output>, got 2 arguments',
    );
    fails(
      ['render', 'a.tsx', 'c', 'o.mp4', '--codec', 'av1'],
      '--codec takes h264, prores, prores-4444, vp9, gif, png; got "av1"',
    );
    fails(
      ['render', 'a.tsx', 'c', 'o.mp4', '--concurrency', '0'],
      '--concurrency takes a whole number, 1 or more; got "0"',
    );
    fails(
      ['render', 'a.tsx', 'c', 'o.mp4', '--crf', '1.5'],
      '--crf takes a whole number, 0 to 63; got "1.5"',
    );
    fails(
      ['render', 'a.tsx', 'c', 'o.mp4', '--asset-root', 'footage'],
      '--asset-root takes name=folder, got "footage"',
    );
    fails(['render', 'a.tsx', 'c', 'o.mp4', '--speed', '2'], "Unknown option '--speed'");
    fails(
      ['preview', 'a.tsx', '--port', '70000'],
      '--port takes a whole number, 0 to 65535; got "70000"',
    );
    fails(['preview', 'a.tsx', '--chrome', 'x'], "Unknown option '--chrome'");
    fails(['browser', 'remove'], 'kadra browser knows only "install", got "remove"');
    fails(['bundle', 'a.tsx'], 'kadra bundle takes <entry> <folder>, got 1 argument');
  });
});
