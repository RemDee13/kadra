import { describe, expect, it } from 'vitest';
import { decodeError, decoderArgs, ShowinfoParser } from './decoder.ts';

describe('decoderArgs', () => {
  it('converts with the colour tags of the source to RGBA, keeping alpha when there is some', () => {
    const args = decoderArgs(
      '/clips/a.mov',
      {
        color: { matrix: 'bt709', range: 'pc' },
        hdr: 'none',
        alpha: true,
        frameRate: 25,
        inputOptions: ['-c:v', 'libvpx-vp9'],
      },
      1.5,
    );
    expect(args.join(' ')).toContain('-ss 1.500000 -c:v libvpx-vp9 -i /clips/a.mov');
    expect(args[args.indexOf('-vf') + 1]).toBe(
      'showinfo,scale=in_color_matrix=bt709:in_range=pc:flags=accurate_rnd+full_chroma_int,' +
        'format=gbrap,format=rgba',
    );
  });

  it('does not seek when it decodes from the start', () => {
    const args = decoderArgs(
      '/clips/a.flv',
      {
        color: { matrix: 'bt709', range: 'tv' },
        hdr: 'none',
        alpha: false,
        frameRate: 25,
        inputOptions: [],
      },
      0,
    );
    expect(args).not.toContain('-ss');
  });

  it('tone maps HDR to BT.709 before the conversion to RGB', () => {
    const video = {
      color: { matrix: 'bt709', range: 'tv' as const },
      hdr: 'tone-map' as const,
      alpha: false,
      frameRate: 25,
      inputOptions: [],
    };
    const filters = (alpha: boolean) => {
      const args = decoderArgs('/clips/hdr.mov', { ...video, alpha }, 0);
      return args[args.indexOf('-vf') + 1];
    };
    expect(filters(false)).toBe(
      'showinfo,zscale=t=linear:npl=100,format=gbrpf32le,zscale=p=bt709,' +
        'tonemap=hable:desat=0,zscale=t=bt709:m=bt709:r=tv,format=yuv444p10le,' +
        'scale=in_color_matrix=bt709:in_range=tv:flags=accurate_rnd+full_chroma_int,' +
        'format=gbrp,format=rgba',
    );
    expect(filters(true)).toContain(
      'format=gbrapf32le,zscale=p=bt709,tonemap=hable:desat=0,zscale=t=bt709:m=bt709:r=tv,' +
        'format=yuva444p10le,',
    );
  });
});

describe('decodeError', () => {
  it('names zscale when this ffmpeg lacks it', () => {
    const error = decodeError([
      "[AVFilterGraph @ 0x1] No such filter: 'zscale'",
      'Error opening output files: Filter not found',
    ]);
    expect(error?.message).toMatch(/no zscale filter, which kadra needs to turn HDR video/);
  });

  it('keeps the lines that read like errors, and says nothing without any', () => {
    expect(decodeError(['Input #0, mov', 'Invalid data found'])?.message).toBe(
      'Invalid data found',
    );
    expect(decodeError(['Input #0, mov'])).toBeUndefined();
  });
});

describe('ShowinfoParser', () => {
  it('reads timestamps in the time base and sizes of the frames', () => {
    const parser = new ShowinfoParser();
    const lines = [
      '[Parsed_showinfo_0 @ 0x1] config in time_base: 1/15360, frame_rate: 30/1',
      '[Parsed_showinfo_0 @ 0x1] config out time_base: 0/0, frame_rate: 0/0',
      '[Parsed_showinfo_0 @ 0x1] n:   0 pts:      0 pts_time:0       duration:    512 fmt:yuv420p s:640x360 i:P',
      '[Parsed_showinfo_0 @ 0x1] color_range:tv color_space:bt709',
      '[Parsed_showinfo_0 @ 0x1] n:   1 pts:    512 pts_time:0.0333333 duration:    512 fmt:yuv420p s:640x360 i:P',
      '[h264 @ 0x2] something else',
    ];
    expect(lines.map((line) => parser.push(line))).toEqual([true, true, true, true, true, false]);
    expect(parser.frames).toEqual([
      { pts: 0, width: 640, height: 360 },
      { pts: 512 / 15360, width: 640, height: 360 },
    ]);
  });
});
