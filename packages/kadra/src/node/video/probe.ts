import { z } from 'zod';
import {
  INPUT_FORMAT_ARGS,
  inputPath,
  isRefusedFormat,
  READ_FORMATS,
  runTool,
  withInput,
  type MediaInput,
} from './tools.ts';

export interface SourceColor {
  /** `in_color_matrix` of ffmpeg's scale filter. */
  matrix: string;
  range: 'tv' | 'pc';
}

export interface VideoStreamInfo {
  /** The colours as `scale` reads them: after tone mapping, when there is some. */
  color: SourceColor;
  /** How the picture reaches SDR: as it is, tone mapped from HLG or PQ, or not at all. */
  hdr: 'none' | 'tone-map' | 'unsupported';
  alpha: boolean;
  /** Frames per second, when the file states it. */
  frameRate: number | undefined;
  /** Input options before `-i`, e.g. the decoder that keeps the alpha of VP9. */
  inputOptions: string[];
}

export interface MediaInfo {
  /** Seconds, when the file states it. */
  duration: number | undefined;
  video: VideoStreamInfo | undefined;
  hasAudio: boolean;
  /** Channels of the first sound track. */
  audioChannels: number | undefined;
}

const Stream = z.object({
  codec_type: z.string(),
  codec_name: z.string().optional(),
  channels: z.number().optional(),
  height: z.number().optional(),
  pix_fmt: z.string().optional(),
  color_space: z.string().optional(),
  color_range: z.string().optional(),
  color_transfer: z.string().optional(),
  avg_frame_rate: z.string().optional(),
  r_frame_rate: z.string().optional(),
  tags: z.record(z.string(), z.string()).optional(),
  disposition: z.object({ attached_pic: z.number().optional() }).optional(),
  side_data_list: z.array(z.object({ side_data_type: z.string().optional() })).optional(),
});

const Probe = z.object({
  streams: z.array(Stream),
  format: z.object({ duration: z.string().optional() }).optional(),
});

// ffprobe's color_space names and the matching in_color_matrix of the scale filter.
const MATRICES: Readonly<Record<string, string>> = {
  bt709: 'bt709',
  smpte170m: 'smpte170m',
  bt470bg: 'bt470',
  bt2020nc: 'bt2020',
  bt2020c: 'bt2020',
  smpte240m: 'smpte240m',
  fcc: 'fcc',
};

/** The colour conversion for a source: by its tags, else BT.709 from 720 lines up. */
export function sourceColor(stream: {
  color_space?: string | undefined;
  color_range?: string | undefined;
  height?: number | undefined;
}): SourceColor {
  const tagged = stream.color_space === undefined ? undefined : MATRICES[stream.color_space];
  return {
    matrix: tagged ?? ((stream.height ?? 0) >= 720 ? 'bt709' : 'bt601'),
    range: stream.color_range === 'pc' ? 'pc' : 'tv',
  };
}

// PQ (HDR10 and most Dolby Vision) and HLG.
const HDR_TRANSFERS: ReadonlySet<string> = new Set(['smpte2084', 'arib-std-b67']);

/**
 * How a source reaches SDR. Dolby Vision from phones sits on an HLG or PQ base layer and
 * is tone mapped from it; Dolby Vision with no such layer has colours zscale cannot read.
 */
export function hdrConversion(stream: {
  color_transfer?: string | undefined;
  side_data_list?: { side_data_type?: string | undefined }[] | undefined;
}): VideoStreamInfo['hdr'] {
  if (stream.color_transfer !== undefined && HDR_TRANSFERS.has(stream.color_transfer)) {
    return 'tone-map';
  }
  const dolbyVision = stream.side_data_list?.some(
    (data) => data.side_data_type?.includes('DOVI') === true,
  );
  return dolbyVision === true ? 'unsupported' : 'none';
}

function rate(value: string | undefined): number | undefined {
  const match = /^(\d+)\/(\d+)$/.exec(value ?? '');
  if (!match) return undefined;
  const result = Number(match[1]) / Number(match[2]);
  return Number.isFinite(result) && result > 0 ? result : undefined;
}

export function parseProbe(json: unknown): MediaInfo {
  const probe = Probe.parse(json);
  const video = probe.streams.find(
    (stream) => stream.codec_type === 'video' && stream.disposition?.attached_pic !== 1,
  );
  const duration = Number(probe.format?.duration);
  let info: VideoStreamInfo | undefined;
  if (video) {
    // VP9 keeps alpha in a side channel that only the libvpx decoder reads.
    const vp9Alpha = video.codec_name === 'vp9' && video.tags?.alpha_mode === '1';
    const pixelFormat = video.pix_fmt ?? '';
    const hdr = hdrConversion(video);
    info = {
      // Tone mapping ends in BT.709 TV-range YUV, whatever the source was.
      color: hdr === 'tone-map' ? { matrix: 'bt709', range: 'tv' } : sourceColor(video),
      hdr,
      alpha: vp9Alpha || /^(yuva|gbrap|ya\d|rgba|bgra|argb|abgr)/.test(pixelFormat),
      frameRate: rate(video.avg_frame_rate) ?? rate(video.r_frame_rate),
      inputOptions: vp9Alpha ? ['-c:v', 'libvpx-vp9'] : [],
    };
  }
  return {
    duration: Number.isFinite(duration) && duration > 0 ? duration : undefined,
    video: info,
    hasAudio: probe.streams.some((stream) => stream.codec_type === 'audio'),
    audioChannels: probe.streams.find((stream) => stream.codec_type === 'audio')?.channels,
  };
}

export async function probeMedia(file: MediaInput, ffprobePath: string): Promise<MediaInfo> {
  const result = await withInput(file, (name, fd) =>
    runTool(
      ffprobePath,
      'ffprobe',
      'ffprobePath',
      [
        '-v',
        'error',
        ...INPUT_FORMAT_ARGS,
        '-print_format',
        'json',
        '-show_streams',
        '-show_format',
        name,
      ],
      fd,
    ),
  );
  if (result.code !== 0 && isRefusedFormat(result.stderr)) {
    throw new Error(`${inputPath(file)} is not in a format kadra reads: ${READ_FORMATS}`);
  }
  if (result.code !== 0) {
    throw new Error(
      `ffprobe could not read ${inputPath(file)}: ${result.stderr.trim() || 'no output'}`,
    );
  }
  return parseProbe(JSON.parse(result.stdout.toString('utf8')));
}
