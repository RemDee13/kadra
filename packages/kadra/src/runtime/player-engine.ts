import {
  isConnect,
  PLAYER_PROTOCOL,
  readCommand,
  type PlayerCommand,
  type PlayerEvent,
  type PlayerSettings,
} from '../player/protocol.ts';
import { Playback } from '../preview/playback.ts';
import { sitePath } from '../preview/site-path.ts';
import { SoundPlayer } from '../preview/sound.ts';
import { clampFrame, LatestOnly } from '../preview/state.ts';
import type { CompositionMetadata } from '../timeline/composition.ts';
import type { CompositionInfo, ShownFrame, ShowOptions } from './page.tsx';

// Playback of the render page in a player's frame: the player sends commands, and the page
// draws the frames and plays the sound itself, next to the media it loads.

/** What the player needs from the render page. */
export interface PlayerPage {
  compositions(): CompositionInfo[];
  metadata(id: string, props: object): Promise<CompositionMetadata>;
  show(id: string, props: object, frame: number, options: ShowOptions): Promise<ShownFrame>;
}

// Must match SOUND_SEGMENT in node/server.ts.
const SOUND_SEGMENT = '@sound';

/** Lets the page that embeds this one play it through `kadra-video/player`. */
export function listenForPlayer(page: PlayerPage): void {
  // A page that is not in a frame has no player; a render opens it so.
  if (window.parent === window) return;
  let engine: PlayerEngine | undefined;
  window.addEventListener('message', (event) => {
    if (event.source !== window.parent || !isConnect(event.data)) return;
    const [port] = event.ports;
    if (!port) return;
    if (event.data.protocol !== PLAYER_PROTOCOL) {
      const message =
        `The player speaks protocol ${String(event.data.protocol)} and this page ` +
        `${String(PLAYER_PROTOCOL)}: build the site with the kadra-video version of the player`;
      port.postMessage({ type: 'error', message, fatal: true } satisfies PlayerEvent);
      port.close();
      return;
    }
    // A player that connects again, e.g. after it timed out waiting, takes over.
    engine?.close();
    engine = new PlayerEngine(page, port);
  });
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function describe(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function sameMetadata(a: CompositionMetadata | undefined, b: CompositionMetadata): boolean {
  return (
    a?.width === b.width &&
    a.height === b.height &&
    a.fps === b.fps &&
    a.durationInFrames === b.durationInFrames
  );
}

class PlayerEngine {
  readonly #page: PlayerPage;
  readonly #port: MessagePort;
  readonly #queue = new LatestOnly();
  readonly #sounds: SoundPlayer;
  #settings: PlayerSettings = {
    media: 'browser',
    loop: false,
    everyFrame: false,
    volume: 1,
    muted: false,
  };
  #id: string | undefined;
  #props: Record<string, unknown> = {};
  #metadata: CompositionMetadata | undefined;
  #metadataStale = true;
  #frame = 0;
  #playback: Playback | undefined;
  #failed = false;
  #closed = false;

  constructor(page: PlayerPage, port: MessagePort) {
    this.#page = page;
    this.#port = port;
    this.#sounds = new SoundPlayer((src) => this.#trackUrl(src));
    // Setting onmessage starts the port.
    port.onmessage = (event: MessageEvent<unknown>) => {
      const command = readCommand(event.data);
      if (command && !this.#closed) this.#command(command);
    };
    const compositions = page.compositions();
    try {
      this.#port.postMessage({ type: 'ready', protocol: PLAYER_PROTOCOL, compositions });
    } catch {
      // Default props that do not copy, such as functions, stay in the page.
      const ids = compositions.map(({ id }) => ({ id, defaultProps: undefined }));
      this.#post({ type: 'ready', protocol: PLAYER_PROTOCOL, compositions: ids });
    }
  }

  close(): void {
    this.#closed = true;
    this.#playback = undefined;
    this.#sounds.stop();
    this.#port.close();
  }

  #post(event: PlayerEvent): void {
    if (!this.#closed) this.#port.postMessage(event);
  }

  #trackUrl(src: string): string {
    if (this.#settings.media === 'browser') return src;
    const path = sitePath(src, document.baseURI);
    return new URL(`./${SOUND_SEGMENT}?src=${encodeURIComponent(path)}`, document.baseURI).href;
  }

  #command(command: PlayerCommand): void {
    switch (command.type) {
      case 'open':
        this.#stop(false);
        this.#id = command.composition;
        this.#props = command.props;
        this.#frame = command.frame;
        this.#metadata = undefined;
        this.#metadataStale = true;
        this.#draw();
        return;
      case 'props':
        this.#props = command.props;
        this.#metadataStale = true;
        // Playback reads the props again at its next frame.
        this.#draw();
        return;
      case 'seek': {
        const total = this.#metadata?.durationInFrames;
        this.#frame = total === undefined ? command.frame : clampFrame(command.frame, total);
        if (this.#playback) this.#playback.seek(this.#frame, performance.now());
        else this.#draw();
        return;
      }
      case 'play':
        this.#start();
        return;
      case 'pause':
        this.#stop(true);
        return;
      case 'settings':
        this.#applySettings(command.settings);
        return;
    }
  }

  #applySettings(settings: PlayerSettings): void {
    const before = this.#settings;
    this.#settings = settings;
    this.#sounds.setGain(settings.muted ? 0 : settings.volume);
    if (settings.media !== before.media) {
      // The sounds play from other URLs now, and the videos come from elsewhere.
      this.#sounds.reset();
      this.#draw();
    }
    const playback = this.#playback;
    if (!playback) return;
    playback.options.loop = settings.loop;
    if (settings.everyFrame !== playback.options.everyFrame) {
      playback.options.everyFrame = settings.everyFrame;
      // The clock starts again from the frame on screen in the other mode.
      playback.seek(this.#frame, performance.now());
    }
  }

  /** The composition's metadata for the current props, read again after they change. */
  async #currentMetadata(id: string): Promise<CompositionMetadata> {
    if (this.#metadataStale || !this.#metadata) {
      this.#metadataStale = false;
      let metadata: CompositionMetadata;
      try {
        metadata = await this.#page.metadata(id, this.#props);
      } catch (error) {
        this.#metadataStale = true;
        throw error;
      }
      const changed = !sameMetadata(this.#metadata, metadata);
      this.#metadata = metadata;
      if (changed) this.#post({ type: 'metadata', metadata });
    }
    return this.#metadata;
  }

  /** Draws the current frame, unless playback does; only the last of the draws asked for. */
  #draw(): void {
    if (this.#playback) return;
    this.#queue.run(async () => {
      const id = this.#id;
      if (this.#playback || this.#closed || id === undefined) return;
      try {
        const metadata = await this.#currentMetadata(id);
        this.#frame = clampFrame(this.#frame, metadata.durationInFrames);
        const frame = this.#frame;
        await this.#page.show(id, this.#props, frame, {
          media: { source: this.#settings.media, live: false },
        });
        this.#shown(frame);
      } catch (error) {
        this.#fail(error);
      }
    });
  }

  #start(): void {
    const id = this.#id;
    if (this.#playback || id === undefined) return;
    // Sound starts only once the page may play it: in a frame, when the page that embeds
    // it lets it, as with allow="autoplay" after a click there.
    this.#sounds.unlock();
    this.#queue.run(async () => {
      if (this.#playback || this.#closed || this.#id !== id) return;
      let metadata: CompositionMetadata;
      try {
        metadata = await this.#currentMetadata(id);
      } catch (error) {
        this.#fail(error);
        return;
      }
      const { everyFrame, loop } = this.#settings;
      const playback = new Playback(
        { fps: metadata.fps, total: metadata.durationInFrames, everyFrame, loop },
        clampFrame(this.#frame, metadata.durationInFrames),
        performance.now(),
      );
      this.#playback = playback;
      this.#post({ type: 'playing', playing: true });
      await this.#play(playback);
    });
  }

  /** Stops playback; `redraw` draws the frame it stopped on with paused videos. */
  #stop(redraw: boolean): void {
    if (!this.#playback) return;
    this.#playback = undefined;
    this.#sounds.stop();
    this.#post({ type: 'playing', playing: false });
    if (redraw) this.#draw();
  }

  /** Draws the frames `playback` asks for, with their sounds, until it stops. */
  async #play(playback: Playback): Promise<void> {
    try {
      while (this.#playback === playback) {
        const id = this.#id;
        if (id === undefined) break;
        const metadata = await this.#currentMetadata(id);
        if (this.#playback !== playback) break;
        const { options } = playback;
        if (metadata.fps !== options.fps || metadata.durationInFrames !== options.total) {
          // New props changed the length or the rate: go on from the same frame.
          options.fps = metadata.fps;
          options.total = metadata.durationInFrames;
          playback.seek(clampFrame(this.#frame, metadata.durationInFrames), performance.now());
        }
        const step = playback.next(performance.now());
        if ('end' in step) {
          this.#frame = step.end;
          // The last frame, which playback may have skipped.
          this.#stop(true);
          break;
        }
        if ('wait' in step) {
          await delay(step.wait);
          continue;
        }
        const frame = step.draw;
        const shown = await this.#page.show(id, this.#props, frame, {
          media: { source: this.#settings.media, live: !options.everyFrame },
        });
        if (this.#playback !== playback) break;
        playback.drawn(frame);
        this.#shown(frame);
        if (options.everyFrame) {
          this.#sounds.stop();
        } else {
          this.#sounds.sync(shown.sounds, frame, options.fps, playback.position(performance.now()));
        }
      }
    } catch (error) {
      if (this.#playback === playback) this.#stop(false);
      this.#fail(error);
    }
  }

  #shown(frame: number): void {
    this.#frame = frame;
    this.#post({ type: 'frame', frame });
    if (this.#failed) {
      this.#failed = false;
      this.#post({ type: 'error', message: null, fatal: false });
    }
  }

  #fail(error: unknown): void {
    this.#failed = true;
    this.#post({ type: 'error', message: describe(error), fatal: false });
  }
}
