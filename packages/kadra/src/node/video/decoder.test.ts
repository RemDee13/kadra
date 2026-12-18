import { describe, expect, it } from 'vitest';
import { decoderArgs, ShowinfoParser } from './decoder.ts';

describe('decoderArgs', () => {
  it('converts with the colour tags of the source to RGBA, keeping alpha when there is some', () => {
    const args = decoderArgs(
      '/clips/a.mov',
      {
        color: { matrix: 'bt709', range: 'pc' },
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
      { color: { matrix: 'bt709', range: 'tv' }, alpha: false, frameRate: 25, inputOptions: [] },
      0,
    );
    expect(args).not.toContain('-ss');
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
