import { describe, expect, it } from 'vitest';
import { parseProbe, sourceColor } from './probe.ts';

describe('sourceColor', () => {
  it('follows the tags of the source', () => {
    expect(sourceColor({ color_space: 'bt709', color_range: 'tv', height: 480 })).toEqual({
      matrix: 'bt709',
      range: 'tv',
    });
    expect(sourceColor({ color_space: 'bt470bg', color_range: 'pc' })).toEqual({
      matrix: 'bt470',
      range: 'pc',
    });
    expect(sourceColor({ color_space: 'bt2020nc' }).matrix).toBe('bt2020');
  });

  it('guesses by height when the source has no matrix tag', () => {
    expect(sourceColor({ height: 720 })).toEqual({ matrix: 'bt709', range: 'tv' });
    expect(sourceColor({ height: 576, color_space: 'unknown' })).toEqual({
      matrix: 'bt601',
      range: 'tv',
    });
  });
});

describe('parseProbe', () => {
  it('reads the video stream, the duration and whether there is sound', () => {
    const info = parseProbe({
      streams: [
        { codec_type: 'video', codec_name: 'mjpeg', disposition: { attached_pic: 1 } },
        {
          codec_type: 'video',
          codec_name: 'h264',
          height: 1080,
          pix_fmt: 'yuv420p',
          color_space: 'bt709',
          avg_frame_rate: '30000/1001',
        },
        { codec_type: 'audio', codec_name: 'aac', channels: 2 },
      ],
      format: { duration: '12.5' },
    });
    expect(info).toEqual({
      duration: 12.5,
      hasAudio: true,
      audioChannels: 2,
      video: {
        color: { matrix: 'bt709', range: 'tv' },
        alpha: false,
        frameRate: 30000 / 1001,
        inputOptions: [],
      },
    });
  });

  it('keeps the alpha of ProRes 4444 and of VP9, which needs the libvpx decoder', () => {
    const prores = parseProbe({
      streams: [{ codec_type: 'video', codec_name: 'prores', pix_fmt: 'yuva444p12le' }],
    });
    expect(prores.video?.alpha).toBe(true);
    expect(prores.video?.inputOptions).toEqual([]);
    const vp9 = parseProbe({
      streams: [
        { codec_type: 'video', codec_name: 'vp9', pix_fmt: 'yuv420p', tags: { alpha_mode: '1' } },
      ],
    });
    expect(vp9.video).toMatchObject({ alpha: true, inputOptions: ['-c:v', 'libvpx-vp9'] });
  });

  it('accepts audio files and missing fields', () => {
    expect(parseProbe({ streams: [{ codec_type: 'audio' }], format: {} })).toEqual({
      duration: undefined,
      video: undefined,
      hasAudio: true,
      audioChannels: undefined,
    });
    expect(
      parseProbe({ streams: [{ codec_type: 'video', r_frame_rate: '0/0' }] }).video?.frameRate,
    ).toBeUndefined();
  });
});
