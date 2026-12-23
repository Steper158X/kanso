import { AudioPlayer } from "nsh";
import { attachEqualizer, equalizerStarting, equalizerVolume, onEqualizerVolume } from "../state/equalizer";

/**
 * What the player store needs from an audio engine: nsh's `AudioPlayer`, or a
 * fake in tests. One engine plays one source; a new track makes a new engine.
 */
export interface AudioEngine {
  play(): Promise<void>;
  pause(): void;
  seek(seconds: number): void;
  volume: number;
  readonly currentTime: number;
  dispose(): void;
  onLoad(listener: (duration: number) => void): void;
  onProgress(listener: (currentTime: number, duration: number) => void): void;
  onBuffer(listener: (buffering: boolean) => void): void;
  onEnd(listener: () => void): void;
  /** `code`: `"network"`, `"decode"`, `"not-supported"`, `"not-allowed"`, … */
  onError(listener: (code: string, message: string) => void): void;
}

export type EngineFactory = (src: string, volume: number) => AudioEngine;

/** An `AudioPlayer` from nsh behind the `AudioEngine` shape. */
export const nshEngine: EngineFactory = (src, volume) => {
  const player = new AudioPlayer(src, { volume: volume * equalizerVolume() });
  let wanted = false;
  const applyVolume = () => {
    player.volume = volume * equalizerVolume();
  };
  const stopListening = onEqualizerVolume(applyVolume);
  const start = () => {
    const started = player.play();
    attachEqualizer();
    return started;
  };
  return {
    play: () => {
      wanted = true;
      const starting = equalizerStarting();
      if (!starting) return start();
      // Right after launch: a player made before the equalizer is ready would play without it.
      return starting.then(() => (wanted ? start() : Promise.reject(new Error("paused before it played"))));
    },
    pause: () => {
      wanted = false;
      player.pause();
    },
    seek: (seconds) => player.seek(seconds),
    get volume() {
      return volume;
    },
    set volume(value: number) {
      volume = value;
      applyVolume();
    },
    get currentTime() {
      return player.currentTime;
    },
    dispose: () => {
      wanted = false;
      stopListening();
      player.dispose();
    },
    onLoad: (listener) => void player.on("load", ({ duration }) => listener(duration)),
    onProgress: (listener) =>
      void player.on("progress", ({ currentTime, duration }) => listener(currentTime, duration)),
    onBuffer: (listener) => void player.on("buffer", ({ buffering }) => listener(buffering)),
    onEnd: (listener) => void player.on("end", listener),
    onError: (listener) => void player.on("error", ({ code, message }) => listener(code, message)),
  };
};
