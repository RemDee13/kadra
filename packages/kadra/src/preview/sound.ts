import type { SoundEntry } from '../runtime/sounds.ts';
import { isPlayableSpeed, needsSeek, soundTime } from './playback.ts';

// Volume moves this fast, in seconds to about two thirds of the way: a fade drawn frame by
// frame stays smooth, and a cut stays short.
const VOLUME_SMOOTHING_S = 0.015;

/** One sound of the scenes, played from its track on the server or from the file itself. */
class Voice {
  readonly src: string;
  readonly #audio: HTMLAudioElement;
  readonly #source: MediaElementAudioSourceNode;
  readonly #gain: GainNode;
  readonly #context: AudioContext;
  readonly #listening = new AbortController();
  #started = false;

  constructor(context: AudioContext, src: string, url: string, onFail: () => void) {
    this.src = src;
    this.#context = context;
    this.#audio = new Audio();
    this.#audio.preload = 'auto';
    // The render keeps the pitch at other speeds too.
    this.#audio.preservesPitch = true;
    this.#audio.addEventListener('error', onFail, { signal: this.#listening.signal });
    this.#audio.src = url;
    this.#source = context.createMediaElementSource(this.#audio);
    // A gain node, as an element's volume stops at 1 and a scene may ask for more.
    this.#gain = context.createGain();
    this.#source.connect(this.#gain).connect(context.destination);
  }

  /** Plays from `time` seconds of the source, unless it is already about there. */
  play(time: number, speed: number, volume: number): void {
    const playable = isPlayableSpeed(speed);
    const gain = playable ? volume : 0;
    if (this.#started) {
      this.#gain.gain.setTargetAtTime(gain, this.#context.currentTime, VOLUME_SMOOTHING_S);
    } else {
      this.#gain.gain.value = gain;
      this.#started = true;
    }
    if (playable) this.#audio.playbackRate = speed;
    if (needsSeek(this.#audio.currentTime, time)) this.#audio.currentTime = Math.max(0, time);
    if (this.#audio.paused) void this.#audio.play().catch(() => undefined);
  }

  stop(): void {
    this.#listening.abort();
    this.#audio.pause();
    this.#audio.removeAttribute('src');
    this.#audio.load();
    this.#source.disconnect();
    this.#gain.disconnect();
  }
}

/** The sounds of the frames playback draws, kept in step with it. */
export class SoundPlayer {
  readonly #trackUrl: (src: string) => string;
  readonly #voices = new Map<string, Voice>();
  // Sources without a sound track, or whose track could not be made: not asked for again.
  readonly #silent = new Set<string>();
  #context: AudioContext | undefined;
  #gain = 1;

  constructor(trackUrl: (src: string) => string) {
    this.#trackUrl = trackUrl;
  }

  /**
   * Readies the sound output. Call it in a click or key press: browsers keep a page quiet
   * until the user has done something on it.
   */
  unlock(): void {
    this.#context ??= new AudioContext();
    void this.#context.resume();
  }

  /** Sets the gain of all the sound, from the next sync on: 1 keeps the level. */
  setGain(gain: number): void {
    this.#gain = gain;
  }

  /** Plays the sounds of `frame`, at `position` seconds of playback, and stops the rest. */
  sync(sounds: readonly SoundEntry[], frame: number, fps: number, position: number): void {
    const context = this.#context;
    if (!context) return;
    const playing = new Set<string>();
    for (const sound of sounds) {
      if (this.#silent.has(sound.src)) continue;
      let voice = this.#voices.get(sound.id);
      if (voice && voice.src !== sound.src) {
        voice.stop();
        voice = undefined;
      }
      if (!voice) {
        const { id, src } = sound;
        const created: Voice = new Voice(context, src, this.#trackUrl(src), () => {
          this.#silent.add(src);
          if (this.#voices.get(id) !== created) return;
          created.stop();
          this.#voices.delete(id);
        });
        voice = created;
        this.#voices.set(id, voice);
      }
      playing.add(sound.id);
      voice.play(soundTime(sound, frame, fps, position), sound.speed, sound.volume * this.#gain);
    }
    for (const [id, voice] of this.#voices) {
      if (playing.has(id)) continue;
      voice.stop();
      this.#voices.delete(id);
    }
  }

  stop(): void {
    for (const voice of this.#voices.values()) voice.stop();
    this.#voices.clear();
  }

  /** Forgets which sources had no sound: after the scenes reload, they may have some. */
  reset(): void {
    this.stop();
    this.#silent.clear();
  }
}
