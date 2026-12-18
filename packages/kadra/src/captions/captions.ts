/** A timed piece of a caption's text, usually one word. Times are in seconds. */
export interface CaptionWord {
  readonly start: number;
  readonly end: number;
  readonly text: string;
}

/** One caption: plain text, its lines joined by `\n`. Times are in seconds. */
export interface Caption {
  readonly start: number;
  readonly end: number;
  readonly text: string;
  /** Present when the file times the words, as WebVTT karaoke timestamps do. */
  readonly words?: readonly CaptionWord[] | undefined;
}

const TIME = /^(?:(\d+):)?(\d{1,2}):(\d{2})[.,](\d{1,3})$/;
const TIMING = /^(\S+)\s+-->\s+(\S+)/;
const INLINE_TIME = /<((?:\d+:)?\d{1,2}:\d{2}[.,]\d{1,3})>/;
const ENTITIES: Readonly<Record<string, string>> = {
  '&amp;': '&',
  '&lt;': '<',
  '&gt;': '>',
  '&quot;': '"',
  '&#39;': "'",
  '&nbsp;': '\u00a0',
  '&lrm;': '\u200e',
  '&rlm;': '\u200f',
};

/**
 * Reads SubRip (`.srt`) or WebVTT (`.vtt`) captions into plain text with times in seconds.
 * Styling tags are dropped; WebVTT timestamps inside a cue become timed words.
 */
export function parseCaptions(source: string): Caption[] {
  const text = source.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  const vtt = /^WEBVTT(?:[ \t].*)?(?:\n|$)/.test(text);
  const blocks = text.split(/\n[ \t]*\n/);
  const captions: Caption[] = [];
  for (const block of vtt ? blocks.slice(1) : blocks) {
    const lines = block.split('\n').filter((line, index) => index > 0 || line.trim() !== '');
    const at = lines.findIndex((line) => line.includes('-->'));
    if (at < 0) continue;
    const name = `Caption ${String(captions.length + 1)}`;
    const timing = TIMING.exec(lines[at]?.trim() ?? '');
    const start = timing ? seconds(timing[1] ?? '') : undefined;
    const end = timing ? seconds(timing[2] ?? '') : undefined;
    if (start === undefined || end === undefined) {
      throw new RangeError(`${name}: cannot read the times in "${lines[at]?.trim() ?? ''}"`);
    }
    if (end < start) {
      throw new RangeError(`${name}: it ends before it starts, at ${lines[at]?.trim() ?? ''}`);
    }
    const body = lines.slice(at + 1).join('\n');
    const words = vtt ? timedWords(body, start, end) : undefined;
    captions.push({ start, end, text: plain(body), ...(words ? { words } : {}) });
  }
  return captions.sort((a, b) => a.start - b.start);
}

/** The caption on screen at `time` seconds: the one that started last, if several are. */
export function captionAt(captions: readonly Caption[], time: number): Caption | undefined {
  let found: Caption | undefined;
  for (const caption of captions) {
    if (caption.start <= time + EPSILON && time + EPSILON < caption.end) {
      if (!found || caption.start >= found.start) found = caption;
    }
  }
  return found;
}

/** The index of the word being spoken at `time`, or the last one already spoken. */
export function wordAt(caption: Caption, time: number): number | undefined {
  const words = caption.words;
  if (!words || words.length === 0) return undefined;
  let index: number | undefined;
  for (const [i, word] of words.entries()) {
    if (word.start <= time + EPSILON) index = i;
  }
  return index;
}

// Frame times are fractions such as 7 / 30; a caption at 0.233 s starts on that frame.
const EPSILON = 1e-6;

function seconds(value: string): number | undefined {
  const match = TIME.exec(value);
  if (!match) return undefined;
  const [, hours = '0', minutes = '0', secs = '0', fraction = '0'] = match;
  const ms = Number(fraction.padEnd(3, '0'));
  if (Number(minutes) > 59 || Number(secs) > 59) return undefined;
  return Number(hours) * 3600 + Number(minutes) * 60 + Number(secs) + ms / 1000;
}

function plain(text: string): string {
  return decode(text.replace(/<[^>]*>/g, ''))
    .split('\n')
    .map((line) => line.trim())
    .join('\n')
    .trim();
}

function decode(text: string): string {
  return text.replace(
    /&(?:amp|lt|gt|quot|#39|nbsp|lrm|rlm);/g,
    (entity) => ENTITIES[entity] ?? entity,
  );
}

/** Splits a WebVTT cue at its timestamps; undefined when it has none. */
function timedWords(body: string, start: number, end: number): CaptionWord[] | undefined {
  const pieces = body.split(INLINE_TIME);
  if (pieces.length < 3) return undefined;
  const words: { start: number; text: string }[] = [];
  let time = start;
  for (const [index, piece] of pieces.entries()) {
    if (index % 2 === 1) {
      time = Math.min(end, Math.max(time, seconds(piece) ?? time));
      continue;
    }
    const text = plain(piece).replace(/\s+/g, ' ');
    if (text !== '') words.push({ start: time, text });
  }
  return words.map((word, index) => ({ ...word, end: words[index + 1]?.start ?? end }));
}
