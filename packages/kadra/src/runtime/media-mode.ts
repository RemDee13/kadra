import { createContext } from 'react';

/** How `<Video>` gets its frames. */
export interface MediaMode {
  /**
   * `server`: frames decoded by ffmpeg on the server, exactly as the render draws them.
   * `browser`: the browser plays the file itself, which needs only plain file serving.
   */
  readonly source: 'server' | 'browser';
  /**
   * Playback in real time: a video the browser plays runs on its own and each frame
   * shows where it is, unless it is too far off.
   */
  readonly live: boolean;
}

export const SERVER_MEDIA: MediaMode = { source: 'server', live: false };

export const MediaModeContext = createContext<MediaMode>(SERVER_MEDIA);
