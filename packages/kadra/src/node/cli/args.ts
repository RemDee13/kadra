import { parseArgs, type ParseArgsOptionsConfig } from 'node:util';
import type { NetworkAccess } from '../browser/launch.ts';
import { CODEC_NAMES, type Codec } from '../render/encoder.ts';

/** A mistake in how kadra was called, as opposed to a failure while running. */
export class UsageError extends Error {
  readonly command: string | undefined;

  constructor(message: string, command?: string) {
    super(message);
    this.name = 'UsageError';
    this.command = command;
  }
}

export interface ProjectOptions {
  entry: string;
  assetRoots: Record<string, string>;
  ffmpegPath: string | undefined;
  ffprobePath: string | undefined;
  chromePath: string | undefined;
  network: NetworkAccess | undefined;
}

/** Props as given: JSON text, or `@file` for a JSON file to read. */
export type PropsSource = { json: string } | { file: string } | undefined;

export type Command =
  | { kind: 'help'; topic: CommandName | undefined }
  | { kind: 'version' }
  | (ProjectOptions & {
      kind: 'render';
      composition: string;
      output: string;
      props: PropsSource;
      codec: Codec;
      alpha: boolean;
      crf: number | undefined;
      imageFormat: 'png' | 'jpeg' | undefined;
      jpegQuality: number | undefined;
      concurrency: number | undefined;
      from: number | undefined;
      duration: number | undefined;
      muted: boolean;
    })
  | (ProjectOptions & {
      kind: 'still';
      composition: string;
      output: string;
      props: PropsSource;
      frame: number;
      alpha: boolean;
    })
  | (Omit<ProjectOptions, 'chromePath' | 'network'> & {
      kind: 'preview';
      port: number | undefined;
    })
  | (ProjectOptions & { kind: 'compositions'; json: boolean })
  | { kind: 'bundle'; entry: string; outDir: string }
  | { kind: 'browser-install'; project: boolean };

export const COMMAND_NAMES = [
  'render',
  'still',
  'preview',
  'compositions',
  'bundle',
  'browser',
] as const;
export type CommandName = (typeof COMMAND_NAMES)[number];

const project = {
  'asset-root': { type: 'string', multiple: true },
  ffmpeg: { type: 'string' },
  ffprobe: { type: 'string' },
  chrome: { type: 'string' },
  network: { type: 'string' },
  help: { type: 'boolean', short: 'h' },
} as const satisfies ParseArgsOptionsConfig;

const renderOptions = {
  ...project,
  props: { type: 'string' },
  codec: { type: 'string' },
  alpha: { type: 'boolean' },
  crf: { type: 'string' },
  'image-format': { type: 'string' },
  'jpeg-quality': { type: 'string' },
  concurrency: { type: 'string' },
  from: { type: 'string' },
  duration: { type: 'string' },
  muted: { type: 'boolean' },
} as const satisfies ParseArgsOptionsConfig;

const stillOptions = {
  ...project,
  props: { type: 'string' },
  frame: { type: 'string' },
  alpha: { type: 'boolean' },
} as const satisfies ParseArgsOptionsConfig;

// The preview draws in the user's own browser, so it takes no --chrome or --network.
const previewOptions = {
  'asset-root': project['asset-root'],
  ffmpeg: project.ffmpeg,
  ffprobe: project.ffprobe,
  help: project.help,
  port: { type: 'string' },
} as const satisfies ParseArgsOptionsConfig;

const compositionsOptions = {
  ...project,
  json: { type: 'boolean' },
} as const satisfies ParseArgsOptionsConfig;

const bundleOptions = {
  help: { type: 'boolean', short: 'h' },
} as const satisfies ParseArgsOptionsConfig;

const browserOptions = {
  project: { type: 'boolean' },
  help: { type: 'boolean', short: 'h' },
} as const satisfies ParseArgsOptionsConfig;

/** Reads the command line, without touching files or the network. */
export function parseCommand(argv: readonly string[]): Command {
  const [first, ...rest] = argv;
  if (first === undefined || first === '--help' || first === '-h' || first === 'help') {
    const topic = first === 'help' ? rest[0] : undefined;
    return { kind: 'help', topic: topic === undefined ? undefined : commandName(topic) };
  }
  if (first === '--version' || first === '-v') return { kind: 'version' };
  const name = commandName(first);
  switch (name) {
    case 'render':
      return parseRender(rest);
    case 'still':
      return parseStill(rest);
    case 'preview':
      return parsePreview(rest);
    case 'compositions':
      return parseCompositions(rest);
    case 'bundle':
      return parseBundle(rest);
    case 'browser':
      return parseBrowser(rest);
  }
}

function commandName(word: string): CommandName {
  const found = COMMAND_NAMES.find((name) => name === word);
  if (!found) {
    throw new UsageError(`Unknown command "${word}"; kadra has ${COMMAND_NAMES.join(', ')}`);
  }
  return found;
}

function read<T extends ParseArgsOptionsConfig>(
  command: string,
  args: readonly string[],
  options: T,
) {
  try {
    return parseArgs({ args: [...args], options, allowPositionals: true, strict: true });
  } catch (error) {
    // parseArgs explains the problem well, e.g. an unknown option or a missing value.
    throw new UsageError(error instanceof Error ? error.message : String(error), command);
  }
}

function positionals(
  command: string,
  given: readonly string[],
  names: readonly string[],
): string[] {
  if (given.length !== names.length) {
    throw new UsageError(
      `kadra ${command} takes ${names.map((name) => `<${name}>`).join(' ')}, got ${String(given.length)} argument${given.length === 1 ? '' : 's'}`,
      command,
    );
  }
  return [...given];
}

function projectOptions(
  command: string,
  entry: string,
  values: {
    'asset-root'?: string[] | undefined;
    ffmpeg?: string | undefined;
    ffprobe?: string | undefined;
    chrome?: string | undefined;
    network?: string | undefined;
  },
): ProjectOptions {
  const assetRoots: Record<string, string> = {};
  for (const pair of values['asset-root'] ?? []) {
    const at = pair.indexOf('=');
    const name = pair.slice(0, at);
    const dir = pair.slice(at + 1);
    if (at <= 0 || dir === '') {
      throw new UsageError(`--asset-root takes name=folder, got "${pair}"`, command);
    }
    if (Object.hasOwn(assetRoots, name)) {
      throw new UsageError(`--asset-root "${name}" is given twice`, command);
    }
    assetRoots[name] = dir;
  }
  return {
    entry,
    assetRoots,
    ffmpegPath: values.ffmpeg,
    ffprobePath: values.ffprobe,
    chromePath: values.chrome,
    network: network(command, values.network),
  };
}

function network(command: string, value: string | undefined): NetworkAccess | undefined {
  if (value === undefined || value === 'all' || value === 'local') return value;
  throw new UsageError(`--network takes all or local; got "${value}"`, command);
}

function props(value: string | undefined): PropsSource {
  if (value === undefined) return undefined;
  return value.startsWith('@') ? { file: value.slice(1) } : { json: value };
}

function integer(
  command: string,
  option: string,
  value: string | undefined,
  min: number,
  max = Number.MAX_SAFE_INTEGER,
): number | undefined {
  if (value === undefined) return undefined;
  const number = /^-?\d+$/.test(value) ? Number(value) : Number.NaN;
  if (!Number.isSafeInteger(number) || number < min || number > max) {
    const range =
      max === Number.MAX_SAFE_INTEGER
        ? `${String(min)} or more`
        : `${String(min)} to ${String(max)}`;
    throw new UsageError(`--${option} takes a whole number, ${range}; got "${value}"`, command);
  }
  return number;
}

function codec(command: string, value: string | undefined, output: string): Codec {
  if (value === undefined) {
    if (/\.webm$/i.test(output)) return 'vp9';
    return /\.gif$/i.test(output) ? 'gif' : 'h264';
  }
  const found = CODEC_NAMES.find((name) => name === value);
  if (!found) {
    throw new UsageError(`--codec takes ${CODEC_NAMES.join(', ')}; got "${value}"`, command);
  }
  return found;
}

function imageFormat(command: string, value: string | undefined): 'png' | 'jpeg' | undefined {
  if (value === undefined || value === 'png' || value === 'jpeg') return value;
  throw new UsageError(`--image-format takes png or jpeg; got "${value}"`, command);
}

function parseRender(args: readonly string[]): Command {
  const { values, positionals: given } = read('render', args, renderOptions);
  if (values.help === true) return { kind: 'help', topic: 'render' };
  const [entry = '', composition = '', output = ''] = positionals('render', given, [
    'entry',
    'composition',
    'output',
  ]);
  return {
    kind: 'render',
    ...projectOptions('render', entry, values),
    composition,
    output,
    props: props(values.props),
    codec: codec('render', values.codec, output),
    alpha: values.alpha === true,
    crf: integer('render', 'crf', values.crf, 0, 63),
    imageFormat: imageFormat('render', values['image-format']),
    jpegQuality: integer('render', 'jpeg-quality', values['jpeg-quality'], 0, 100),
    concurrency: integer('render', 'concurrency', values.concurrency, 1),
    from: integer('render', 'from', values.from, 0),
    duration: integer('render', 'duration', values.duration, 1),
    muted: values.muted === true,
  };
}

function parseStill(args: readonly string[]): Command {
  const { values, positionals: given } = read('still', args, stillOptions);
  if (values.help === true) return { kind: 'help', topic: 'still' };
  const [entry = '', composition = '', output = ''] = positionals('still', given, [
    'entry',
    'composition',
    'output',
  ]);
  return {
    kind: 'still',
    ...projectOptions('still', entry, values),
    composition,
    output,
    props: props(values.props),
    frame: integer('still', 'frame', values.frame, 0) ?? 0,
    alpha: values.alpha === true,
  };
}

function parsePreview(args: readonly string[]): Command {
  const { values, positionals: given } = read('preview', args, previewOptions);
  if (values.help === true) return { kind: 'help', topic: 'preview' };
  const [entry = ''] = positionals('preview', given, ['entry']);
  const { assetRoots, ffmpegPath, ffprobePath } = projectOptions('preview', entry, values);
  return {
    kind: 'preview',
    entry,
    assetRoots,
    ffmpegPath,
    ffprobePath,
    port: integer('preview', 'port', values.port, 0, 65_535),
  };
}

function parseCompositions(args: readonly string[]): Command {
  const { values, positionals: given } = read('compositions', args, compositionsOptions);
  if (values.help === true) return { kind: 'help', topic: 'compositions' };
  const [entry = ''] = positionals('compositions', given, ['entry']);
  return {
    kind: 'compositions',
    ...projectOptions('compositions', entry, values),
    json: values.json === true,
  };
}

function parseBundle(args: readonly string[]): Command {
  const { values, positionals: given } = read('bundle', args, bundleOptions);
  if (values.help === true) return { kind: 'help', topic: 'bundle' };
  const [entry = '', outDir = ''] = positionals('bundle', given, ['entry', 'folder']);
  return { kind: 'bundle', entry, outDir };
}

function parseBrowser(args: readonly string[]): Command {
  const { values, positionals: given } = read('browser', args, browserOptions);
  if (values.help === true) return { kind: 'help', topic: 'browser' };
  const [action = ''] = positionals('browser', given, ['action']);
  if (action !== 'install') {
    throw new UsageError(`kadra browser knows only "install", got "${action}"`, 'browser');
  }
  return { kind: 'browser-install', project: values.project === true };
}
