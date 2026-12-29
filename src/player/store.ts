import { batch, signal, type Accessor } from "nsh";
import { t } from "../i18n";
import { movedIndex, moveItem } from "../lib/move-item";
import { readSetting, writeSetting } from "../lib/storage";
import type { InternetRadioStation, Song } from "../lib/types";
import { useServers, type ServersStore } from "../state/servers";
import { useDownloads } from "../state/downloads";
import { maxBitRate, scrobble, streamFormat, preferLocal } from "../state/settings";
import { toast } from "../state/toasts";
import { nshEngine, type AudioEngine, type EngineFactory } from "./engine";
import { fetchRadioSongs, RADIO_HISTORY_LIMIT, shuffled } from "./radio";
import { planStream } from "./stream-policy";

/**
 * The player: queue, playback, radio, sleep timer and what is saved between
 * launches. StepUnder drove three engines (an `<audio>` element, libmpv and
 * Android's ExoPlayer) from a Solid provider full of effects; Kanso has one,
 * nsh's `AudioPlayer` (see `engine.ts`), and a plain store whose actions do
 * what those effects did (save, keep the radio going) after each change.
 */

export type RepeatMode = "off" | "all" | "one";

export interface PlayerState {
  queue: Song[];
  index: number;
  playing: boolean;
  loading: boolean;
  position: number;
  duration: number;
  volume: number;
  muted: boolean;
  shuffle: boolean;
  repeat: RepeatMode;
  error: string | null;
  sourceName: string | null;
  /** Track radio: the queue keeps growing with songs Navidrome finds similar. */
  radio: boolean;
  /**
   * An internet radio station playing in place of the queue. The queue stays
   * as it was (and is what gets saved); stopping the station returns to it.
   */
  station: InternetRadioStation | null;
}

interface PersistedPlayer {
  serverId: string;
  queue: Song[];
  index: number;
  position: number;
  volume: number;
  shuffle: boolean;
  repeat: RepeatMode;
  radio?: boolean;
  sourceName?: string | null;
}

interface PersistedPosition {
  serverId: string | null;
  songId?: string;
  index: number;
  position: number;
}

/** Where a track plays from, and what to try when that fails. */
interface PlaybackSource {
  url: string;
  /** The server stream, when `url` is a downloaded file. */
  fallbackUrl?: string;
  /** A FLAC conversion, for formats this device cannot decode. */
  compatibilityUrl?: string;
}

export interface PlayerOptions {
  servers?: ServersStore;
  engine?: EngineFactory;
  /** A downloaded copy of a song, if there is one. */
  localPathFor?: (serverId: string, songId: string) => string | null;
}

const INITIAL_STATE: PlayerState = {
  queue: [],
  index: -1,
  playing: false,
  loading: false,
  position: 0,
  duration: 0,
  volume: 0.8,
  muted: false,
  shuffle: false,
  repeat: "off",
  error: null,
  sourceName: null,
  radio: false,
  station: null,
};

/** Waits before each attempt to reach a station again after its stream drops. */
export const STATION_RETRY_DELAYS = [1000, 3000, 6000];
/** Seconds a station has to play before a later drop counts as a new failure. */
const STATION_STEADY_SECONDS = 15;

/** Engine errors that mean "this device cannot decode it", not "it did not arrive". */
const FORMAT_ERRORS = new Set(["decode", "not-supported"]);
/**
 * Windows' media player reports a source it cannot open as a "network" error
 * carrying MF_E_UNSUPPORTED_BYTESTREAM_TYPE.
 */
const FORMAT_HRESULT = /0xC00D36C4/i;

function isFormatError(code: string, message: string) {
  return FORMAT_ERRORS.has(code) || FORMAT_HRESULT.test(message);
}

export function createPlayer(options: PlayerOptions = {}) {
  const servers = options.servers ?? useServers();
  const makeEngine = options.engine ?? nshEngine;
  const localPathFor = options.localPathFor ?? (() => null);

  const stateSignal = signal<PlayerState>({ ...INITIAL_STATE });
  const state: Accessor<PlayerState> = () => stateSignal();
  // `state` changes on every progress tick, so anything that reads it runs
  // again several times a second. These hold one field each and only notify
  // when that field changes; UI that does not show the position reads these.
  const currentSignal = signal<Song | null>(null);
  const queueSignal = signal<Song[]>(INITIAL_STATE.queue);
  const indexSignal = signal(INITIAL_STATE.index);
  const playingSignal = signal(INITIAL_STATE.playing);
  const positionSignal = signal(INITIAL_STATE.position);
  const durationSignal = signal(INITIAL_STATE.duration);
  const seekRevision = signal(0);
  const queueOpen = signal(false);
  const nowPlayingOpen = signal(false);
  const lyricsOpen = signal(false);
  const sleepDeadline = signal<number | null>(null);
  const radioLoading = signal(false);
  const loadedUrl = signal<string | null>(null);
  const stationSignal = signal<InternetRadioStation | null>(null);
  // Star and rating state shared by the player bar and every track list, so
  // changing it anywhere updates all of them.
  const starOverrides = signal<Record<string, boolean>>({});
  const ratingOverrides = signal<Record<string, number>>({});

  let engine: AudioEngine | null = null;
  let source: (PlaybackSource & { autoplay: boolean }) | null = null;
  /** Bumped per engine, so a replaced engine's late events are ignored. */
  let generation = 0;
  /** Where the current engine starts once it plays (a restored position). */
  let resumeAt = 0;
  let scrobbledCurrent = false;
  let restored = false;
  let settingsLoaded = false;
  let saveTimer: ReturnType<typeof setTimeout> | undefined;
  let sleepTimeout: ReturnType<typeof setTimeout> | undefined;
  let positionTimer: ReturnType<typeof setInterval> | undefined;
  let radioToken = 0;
  let radioFetching = false;
  /** Bumped per playback request, so a play still waiting for the server can be called off. */
  let connectionWait = 0;
  /** Reconnects tried since the station last played steadily. */
  let stationRetries = 0;
  let stationRetryTimer: ReturnType<typeof setTimeout> | undefined;
  let lastServerId: string | null = servers.activeId();

  const current = (): Song | null => currentSignal();

  /** Applies a change, then does what StepUnder's effects did after it. */
  function patch(change: Partial<PlayerState>) {
    const previous = state();
    const next = { ...previous, ...change };
    batch(() => {
      stateSignal.set(next);
      // A station is not a song: song features (lyrics, stars, scrobbles) see nothing playing.
      currentSignal.set(next.station ? null : next.queue[next.index] ?? null);
      stationSignal.set(next.station);
      queueSignal.set(next.queue);
      indexSignal.set(next.index);
      playingSignal.set(next.playing);
      positionSignal.set(next.position);
      durationSignal.set(next.duration);
    });

    if (
      next.queue !== previous.queue ||
      next.volume !== previous.volume ||
      next.shuffle !== previous.shuffle ||
      next.repeat !== previous.repeat ||
      next.radio !== previous.radio
    ) {
      scheduleSave();
    }
    if (next.index !== previous.index && settingsLoaded) savePosition();
    if (next.volume !== previous.volume || next.muted !== previous.muted) applyVolume();
    if (!next.queue[next.index] || next.station) nowPlayingOpen.set(false);
    keepRadioGoing();
  }

  // ------------------------------------------------------------ sources

  function localFile(track: Song): string | null {
    const serverId = servers.activeId();
    // Offline, a download plays whatever the setting says.
    if (!preferLocal() && servers.client()) return null;
    return serverId ? localPathFor(serverId, track.id) : null;
  }

  function playbackSource(track: Song): PlaybackSource {
    const client = servers.client();
    const local = localFile(track);
    const plan = planStream(track, "web", { maxBitRate: maxBitRate(), format: streamFormat() }, local);
    const localUrl = local && (plan.useLocal || !client) ? local : undefined;
    const primary = client?.streamUrl(track.id, plan.primary);
    return {
      url: localUrl ?? primary ?? "",
      fallbackUrl: localUrl ? primary : undefined,
      compatibilityUrl: plan.compatibility && client ? client.streamUrl(track.id, plan.compatibility) : undefined,
    };
  }

  // ------------------------------------------------------------- engine

  function releaseEngine() {
    generation += 1;
    source = null;
    if (engine) {
      try {
        engine.pause();
        engine.dispose();
      } catch {
        // already freed
      }
    }
    engine = null;
  }

  function applyVolume() {
    if (!engine) return;
    const { volume, muted } = state();
    try {
      engine.volume = muted ? 0 : volume;
    } catch {
      // freed meanwhile
    }
  }

  function startEngine(next: PlaybackSource, position: number, autoplay: boolean) {
    releaseEngine();
    const id = generation;
    const live = () => id === generation;
    source = { ...next, autoplay };
    loadedUrl.set(next.url);
    const { volume, muted } = state();
    const created = makeEngine(next.url, muted ? 0 : volume);
    engine = created;

    // Windows' media player aborts opening a stream (0x80004004) when it is
    // sent a seek as soon as it loads, so a resume seeks once it plays.
    resumeAt = position > 0 ? position : 0;
    created.onLoad((duration) => {
      if (!live() || state().station) return;
      if (Number.isFinite(duration) && duration > 0) patch({ duration });
    });
    created.onProgress((currentTime, duration) => {
      if (!live()) return;
      if (state().station) {
        // A live stream has no position to show or save; it only proves the
        // stream is flowing again.
        if (currentTime >= STATION_STEADY_SECONDS) stationRetries = 0;
        if (state().loading) patch({ loading: false });
        return;
      }
      if (resumeAt > 0) {
        const at = resumeAt;
        resumeAt = 0;
        try {
          created.seek(at);
          return;
        } catch {
          // a stream that cannot seek starts over
        }
      }
      patch({
        position: currentTime,
        ...(Number.isFinite(duration) && duration > 0 ? { duration } : {}),
      });
      maybeScrobble();
    });
    created.onBuffer((buffering) => {
      if (live()) patch({ loading: buffering });
    });
    created.onEnd(() => {
      if (!live()) return;
      // A live stream never ends on its own: the connection dropped.
      if (state().station) reconnectStation();
      else advance(true);
    });
    created.onError((code, message) => {
      if (live()) handleEngineError(code, message);
    });

    if (autoplay) playEngine();
    else patch({ playing: false, loading: false });
  }

  function playEngine() {
    const playing = engine;
    const attempt = source;
    if (!playing || !attempt) return;
    attempt.autoplay = true;
    const id = generation;
    patch({ playing: true, loading: true });
    playing.play().then(
      () => {
        if (id === generation) patch({ playing: true, loading: false, error: null });
      },
      () => {
        // The error event follows with the reason; it decides about fallbacks.
      },
    );
  }

  function handleEngineError(code: string, message: string) {
    const failed = source;
    if (!failed) return;
    if (state().station) {
      console.warn("Station stream failed", code, message);
      reconnectStation();
      return;
    }
    const position = engine?.currentTime || state().position;
    const useCompatibility = isFormatError(code, message) && !!failed.compatibilityUrl;
    const url = useCompatibility ? failed.compatibilityUrl : failed.fallbackUrl;
    if (url) {
      patch({ position, error: null, loading: true });
      startEngine(
        { url, compatibilityUrl: useCompatibility ? undefined : failed.compatibilityUrl },
        position,
        failed.autoplay,
      );
      return;
    }
    console.warn("Playback failed", code, message);
    releaseEngine();
    patch({ playing: false, loading: false, error: t("player.streamError") });
  }

  // ------------------------------------------------------------ scrobble

  function reportNowPlaying(track: Song) {
    const client = servers.client();
    if (!client || !scrobble()) return;
    void client.scrobble(track.id, false).catch(() => undefined);
  }

  function maybeScrobble() {
    const track = current();
    const client = servers.client();
    const { duration, position } = state();
    if (!track || !client || scrobbledCurrent || !scrobble()) return;
    if (duration > 30 && position > duration / 2) {
      scrobbledCurrent = true;
      void client.scrobble(track.id, true).catch(() => undefined);
    }
  }

  // ------------------------------------------------------------ playback

  function loadAndPlay(index: number, options: { autoplay?: boolean; position?: number } = {}) {
    const track = state().queue[index];
    if (!track) return;
    if (state().station) leaveStation();
    const wait = ++connectionWait;
    if (!servers.client() && !localFile(track)) {
      // Right after launch the saved server is still being reached; play once
      // it is (or fail then) rather than calling the stream broken.
      patch({ index, error: null, loading: true, playing: options.autoplay !== false });
      void servers.whenConnected().then((client) => {
        // The song may have moved in the queue meanwhile: play it where it is now.
        const { queue, index: now } = state();
        if (wait !== connectionWait || queue[now]?.id !== track.id) return;
        if (client) loadAndPlay(now, options);
        else patch({ playing: false, loading: false, error: t("player.streamError") });
      });
      return;
    }
    scrobbledCurrent = false;
    const position = options.position ?? 0;
    patch({ index, error: null, loading: true, position, duration: track.duration ?? 0 });
    reportNowPlaying(track);
    startEngine(playbackSource(track), position, options.autoplay !== false);
  }

  function playNow(songs: Song[], index = 0, sourceName?: string) {
    const list = songs.filter(Boolean);
    if (!list.length) return;
    const safeIndex = Math.min(Math.max(index, 0), list.length - 1);
    if (!servers.client() && !servers.connectingId() && !localFile(list[safeIndex])) return;
    restored = true;
    stopRadio();
    patch({
      queue: [...list],
      index: safeIndex,
      sourceName: sourceName ?? null,
      position: 0,
      duration: list[safeIndex]?.duration ?? 0,
    });
    loadAndPlay(safeIndex, { autoplay: true });
  }

  function playSong(song: Song, context?: Song[], sourceName?: string) {
    if (context && context.length) {
      const index = context.findIndex((item) => item.id === song.id);
      playNow(context, index >= 0 ? index : 0, sourceName);
    } else {
      playNow([song], 0, sourceName);
    }
  }

  function addToQueue(songs: Song[]) {
    if (!songs.length) return;
    const { queue, index } = state();
    patch({
      queue: [...queue, ...songs],
      ...(index < 0 ? { index: 0, duration: songs[0]?.duration ?? 0 } : {}),
    });
  }

  function playNext(songs: Song[]) {
    if (!songs.length) return;
    const copy = [...state().queue];
    copy.splice(state().index + 1, 0, ...songs);
    patch({ queue: copy });
  }

  function play() {
    const station = state().station;
    if (station) {
      // Live radio picks up where the station is now, not where it paused.
      startStation(station);
      return;
    }
    const { queue, index, position } = state();
    if (!queue.length) return;
    if (index < 0) {
      loadAndPlay(0, { autoplay: true });
      return;
    }
    if (!engine) {
      loadAndPlay(index, { autoplay: true, position });
      return;
    }
    playEngine();
  }

  function pause() {
    connectionWait += 1;
    clearTimeout(stationRetryTimer);
    if (source) source.autoplay = false;
    engine?.pause();
    patch({ playing: false, loading: false });
  }

  /** Pause and rewind to the start of the current track. */
  function stop() {
    if (state().station) {
      stopStation();
      return;
    }
    pause();
    if (state().index >= 0) seek(0);
  }

  function toggle() {
    if (state().playing) pause();
    else play();
  }

  function navigationIndex(step: -1 | 0 | 1, wrap: boolean): number | null {
    const { queue, index } = state();
    const localOnly = !servers.client();
    let candidate = index;
    for (let checked = 0; checked < (step === 0 ? 1 : queue.length); checked++) {
      candidate += step;
      if (candidate < 0 || candidate >= queue.length) {
        if (!wrap) break;
        candidate = step < 0 ? queue.length - 1 : 0;
      }
      const track = queue[candidate];
      if (track && (!localOnly || localFile(track))) return candidate;
    }
    return null;
  }

  function advance(auto: boolean) {
    const { queue, repeat, playing } = state();
    if (!queue.length) return;
    const repeatCurrent = auto && repeat === "one";
    const index = navigationIndex(repeatCurrent ? 0 : 1, !auto || repeat === "all");
    if (index !== null) {
      loadAndPlay(index, { autoplay: auto || playing });
    } else if (auto) {
      pause();
    }
  }

  function next() {
    if (state().station) return;
    advance(false);
  }

  function previous() {
    if (state().station) return;
    if (state().position > 3) {
      seek(0);
      return;
    }
    const index = navigationIndex(-1, true);
    if (index !== null) loadAndPlay(index, { autoplay: state().playing });
  }

  function seek(seconds: number) {
    if (state().station) return;
    const duration = state().duration || current()?.duration || 0;
    const value = Math.min(Math.max(seconds, 0), duration > 0 ? duration : seconds);
    if (!Number.isFinite(value)) return;
    resumeAt = 0;
    try {
      engine?.seek(value);
    } catch {
      // not loaded yet: it moves there once it plays
      if (engine) resumeAt = value;
    }
    batch(() => {
      patch({ position: value });
      seekRevision.update((revision) => revision + 1);
    });
  }

  function setVolume(value: number) {
    const clamped = Math.min(Math.max(value, 0), 1);
    patch({ volume: clamped, muted: clamped === 0 ? state().muted : false });
  }

  function toggleMute() {
    patch({ muted: !state().muted });
  }

  function toggleShuffle() {
    const { shuffle, queue, index } = state();
    if (shuffle) {
      patch({ shuffle: false });
      return;
    }
    const currentTrack = queue[index];
    const rest = queue.filter((_, position) => position !== index);
    patch({
      queue: currentTrack ? [currentTrack, ...shuffled(rest)] : shuffled(rest),
      index: currentTrack ? 0 : index,
      shuffle: true,
    });
  }

  function cycleRepeat() {
    const mode = state().repeat;
    patch({ repeat: mode === "off" ? "all" : mode === "all" ? "one" : "off" });
  }

  function resetQueue() {
    connectionWait += 1;
    clearTimeout(stationRetryTimer);
    releaseEngine();
    loadedUrl.set(null);
    stopRadio();
    patch({
      station: null,
      queue: [],
      index: -1,
      playing: false,
      loading: false,
      position: 0,
      duration: 0,
      sourceName: null,
      error: null,
    });
  }

  /**
   * Replaces the queue without playing it, ready at `position` seconds: a
   * queue continued from another device. Leaves a playing song alone.
   */
  function loadQueue(songs: Song[], index: number, position: number, sourceName: string | null = null): boolean {
    const list = songs.filter(Boolean);
    if (!list.length || state().playing) return false;
    const safeIndex = Math.min(Math.max(index, 0), list.length - 1);
    restored = true;
    pendingRestore = null;
    connectionWait += 1;
    // A paused station keeps its place; only the queue behind it changes.
    if (!state().station) {
      releaseEngine();
      loadedUrl.set(null);
    }
    stopRadio();
    patch({
      queue: [...list],
      index: safeIndex,
      playing: false,
      loading: false,
      position: Math.max(0, position),
      duration: list[safeIndex]?.duration ?? 0,
      sourceName,
      error: null,
    });
    return true;
  }

  function clearQueue() {
    if (state().station) {
      // The station keeps playing; only the songs behind it go.
      stopRadio();
      patch({ queue: [], index: -1, position: 0, duration: 0, sourceName: null });
      toast(t("toast.queueCleared"));
      return;
    }
    resetQueue();
    toast(t("toast.queueCleared"));
  }

  function removeAt(index: number) {
    const { queue: list, index: currentIndex, playing } = state();
    if (index < 0 || index >= list.length) return;
    const queue = list.filter((_, position) => position !== index);
    if (!queue.length) {
      clearQueue();
      return;
    }
    if (index === currentIndex) {
      const target = Math.min(index, queue.length - 1);
      patch({ queue, index: target });
      if (!state().station) loadAndPlay(target, { autoplay: playing });
      return;
    }
    patch({ queue, index: index < currentIndex ? currentIndex - 1 : currentIndex });
  }

  /** Moves a song to another place in the queue. The current song goes on playing, wherever it ends up. */
  function moveInQueue(from: number, to: number) {
    const { queue, index } = state();
    if (from < 0 || from >= queue.length) return;
    const target = Math.max(0, Math.min(to, queue.length - 1));
    if (target === from) return;
    patch({ queue: moveItem(queue, from, target), index: movedIndex(index, from, target) });
  }

  function jumpTo(index: number) {
    if (index < 0 || index >= state().queue.length) return;
    loadAndPlay(index, { autoplay: true });
  }

  // --------------------------------------------------------------- radio

  function stopRadio() {
    radioToken += 1;
    radioFetching = false;
    radioLoading.set(false);
    if (state().radio) patch({ radio: false });
  }

  async function extendRadio(seed: Song, notifyEmpty: boolean) {
    const client = servers.client();
    if (radioFetching || !client) return;
    radioFetching = true;
    radioLoading.set(true);
    const token = radioToken;
    const songs = await fetchRadioSongs(client, seed, new Set(state().queue.map((song) => song.id)));
    if (token !== radioToken) return;
    radioFetching = false;
    radioLoading.set(false);
    if (!songs.length) {
      // Nothing new to add; stop so the radio does not keep asking.
      patch({ radio: false });
      if (notifyEmpty) toast(t("radio.empty"), t("radio.emptyHint"), "error");
      return;
    }
    const { queue, index } = state();
    const trim = Math.max(0, index - RADIO_HISTORY_LIMIT);
    patch({ queue: [...queue.slice(trim), ...songs], index: index - trim });
  }

  /** Near the end of a radio's queue, ask for more songs like the last one. */
  function keepRadioGoing() {
    const { radio, index, queue } = state();
    if (!radio || index < 0 || radioFetching || index < queue.length - 2) return;
    const seed = queue[queue.length - 1];
    if (seed) void extendRadio(seed, false);
  }

  function startRadio(song: Song) {
    if (state().station) leaveStation();
    const sourceName = t("radio.source", { name: song.title });
    const playing = current();
    if (playing?.id === song.id) {
      // Already on this song: rebuild the queue around it without restarting.
      stopRadio();
      patch({ queue: [playing], index: 0, sourceName });
    } else {
      playNow([song], 0, sourceName);
    }
    // Start the request before flagging the radio, so keepRadioGoing sees a
    // fetch in flight and leaves this one (which reports emptiness) alone.
    const pending = extendRadio(song, true);
    patch({ radio: true });
    void pending;
  }

  // ------------------------------------------------------ internet radio

  function startStation(station: InternetRadioStation) {
    clearTimeout(stationRetryTimer);
    patch({ station, playing: true, loading: true, error: null });
    // The stream URL is the station's own server, not Navidrome's stream call.
    startEngine({ url: station.streamUrl }, 0, true);
  }

  /** Plays an internet radio station; the queue waits behind it. */
  function playStation(station: InternetRadioStation) {
    if (!station.streamUrl) return;
    connectionWait += 1;
    stopRadio();
    stationRetries = 0;
    lyricsOpen.set(false);
    nowPlayingOpen.set(false);
    startStation(station);
  }

  /** The stream dropped or failed: try again a few times, then say so once. */
  function reconnectStation() {
    const station = state().station;
    if (!station) return;
    const autoplay = source?.autoplay ?? true;
    releaseEngine();
    if (!autoplay) {
      patch({ playing: false, loading: false });
      return;
    }
    const delay = STATION_RETRY_DELAYS[stationRetries];
    if (delay === undefined) {
      stationRetries = 0;
      patch({ playing: false, loading: false, error: t("stations.streamError") });
      return;
    }
    stationRetries += 1;
    patch({ playing: true, loading: true, error: null });
    clearTimeout(stationRetryTimer);
    stationRetryTimer = setTimeout(() => {
      if (state().station === station && state().playing) startStation(station);
    }, delay);
  }

  /** Drops the station without touching the engine the caller starts next. */
  function leaveStation() {
    clearTimeout(stationRetryTimer);
    stationRetries = 0;
    releaseEngine();
    loadedUrl.set(null);
    patch({ station: null, playing: false, loading: false, error: null });
  }

  /** Stops the station and goes back to the queue, paused where it was. */
  function stopStation() {
    if (!state().station) return;
    connectionWait += 1;
    leaveStation();
  }

  // --------------------------------------------------------- sleep timer

  function cancelSleepTimer() {
    clearTimeout(sleepTimeout);
    sleepTimeout = undefined;
    sleepDeadline.set(null);
  }

  /** Pauses when the deadline passed; call it again when the app wakes up. */
  function reconcileSleepTimer() {
    const deadline = sleepDeadline();
    if (deadline === null) return;
    const remaining = deadline - Date.now();
    if (remaining <= 0) {
      cancelSleepTimer();
      pause();
    } else {
      clearTimeout(sleepTimeout);
      sleepTimeout = setTimeout(reconcileSleepTimer, remaining);
    }
  }

  function startSleepTimerAt(deadline: number) {
    sleepDeadline.set(deadline);
    reconcileSleepTimer();
  }

  // ---------------------------------------------------- stars and ratings

  function isStarred(item: { id: string; starred?: string }) {
    return starOverrides()[item.id] ?? Boolean(item.starred);
  }

  function patchSongStar(songId: string, starred: boolean) {
    starOverrides.update((overrides) => ({ ...overrides, [songId]: starred }));
    patch({
      queue: state().queue.map((song) =>
        song.id === songId ? { ...song, starred: starred ? new Date().toISOString() : undefined } : song,
      ),
    });
  }

  function ratingOf(item: { id: string; userRating?: number }) {
    return ratingOverrides()[item.id] ?? item.userRating ?? 0;
  }

  function patchSongRating(songId: string, rating: number) {
    ratingOverrides.update((overrides) => ({ ...overrides, [songId]: rating }));
    patch({
      queue: state().queue.map((song) =>
        song.id === songId ? { ...song, userRating: rating || undefined } : song,
      ),
    });
  }

  // ------------------------------------------------------------- saving

  function savePosition() {
    // The queue's place is unchanged while a station plays.
    if (state().station) return;
    const payload: PersistedPosition = {
      serverId: servers.activeId(),
      songId: current()?.id,
      index: state().index,
      position: state().position,
    };
    void writeSetting("playerPosition", payload);
  }

  function saveNow() {
    const serverId = servers.activeId();
    if (!settingsLoaded || !servers.ready()) return;
    const { queue, index, position, volume, shuffle, repeat, radio, sourceName } = state();
    if (!serverId || queue.length === 0) {
      void writeSetting("player", null);
      return;
    }
    const payload: PersistedPlayer = {
      serverId,
      queue,
      index,
      position,
      volume,
      shuffle,
      repeat,
      radio,
      sourceName,
    };
    void writeSetting("player", payload);
    savePosition();
  }

  function scheduleSave(delay = 700) {
    if (saveTimer) clearTimeout(saveTimer);
    saveTimer = setTimeout(saveNow, delay);
  }

  /**
   * Restores the saved queue (without loading or playing it) once the saved
   * server is the active one. Call after `servers.init()`; calling it again
   * once the server connects is harmless.
   */
  async function init() {
    if (!settingsLoaded) {
      const [saved, progress] = await Promise.all([
        readSetting<PersistedPlayer | null>("player", null),
        readSetting<PersistedPosition | null>("playerPosition", null),
      ]);
      // Track changes only rewrite the small progress record, so it can name
      // a newer index than the saved queue snapshot.
      if (saved && progress && progress.serverId === saved.serverId &&
        saved.queue?.[progress.index]?.id === progress.songId) {
        saved.index = progress.index;
        saved.position = progress.position;
      }
      settingsLoaded = true;
      if (saved && typeof saved.volume === "number") patch({ volume: saved.volume });
      pendingRestore = saved;
    }
    restore();
    clearInterval(positionTimer);
    positionTimer = setInterval(() => {
      if (state().playing) savePosition();
    }, 12000);
  }

  let pendingRestore: PersistedPlayer | null = null;

  function restore() {
    const saved = pendingRestore;
    const id = servers.activeId();
    if (restored || !saved || !id) return;
    restored = true;
    pendingRestore = null;
    if (saved.serverId !== id || !saved.queue?.length) return;
    const index = Math.min(Math.max(saved.index ?? 0, 0), saved.queue.length - 1);
    const trim = saved.radio ? Math.max(0, index - RADIO_HISTORY_LIMIT) : 0;
    patch({
      queue: saved.queue.slice(trim),
      index: index - trim,
      position: saved.position ?? 0,
      duration: saved.queue[index]?.duration ?? 0,
      volume: typeof saved.volume === "number" ? saved.volume : 0.8,
      shuffle: Boolean(saved.shuffle),
      repeat: saved.repeat ?? "off",
      radio: Boolean(saved.radio),
      sourceName: saved.sourceName ?? null,
    });
  }

  /**
   * Call when `servers.activeId()` may have changed (from an app-level
   * `effect`): a different server stops and clears the queue, and the saved
   * queue restores once its server is active.
   */
  function syncServer() {
    const id = servers.activeId();
    if (id !== lastServerId) {
      const previous = lastServerId;
      lastServerId = id;
      if (previous !== null) resetQueue();
    }
    restore();
  }

  /** Stops playback and timers; the store is unusable after. */
  function dispose() {
    saveNow();
    cancelSleepTimer();
    clearTimeout(stationRetryTimer);
    releaseEngine();
    clearInterval(positionTimer);
    if (saveTimer) clearTimeout(saveTimer);
  }

  function toggleLyrics() {
    // Lyrics are only closed from the full screen player; elsewhere the
    // button brings them back into view.
    if (lyricsOpen() && nowPlayingOpen()) {
      lyricsOpen.set(false);
      return;
    }
    lyricsOpen.set(true);
    nowPlayingOpen.set(true);
  }

  return {
    state,
    current,
    /** Fine-grained reads of `state()`: each changes only with its own field. */
    queue: () => queueSignal(),
    index: () => indexSignal(),
    playing: () => playingSignal(),
    position: () => positionSignal(),
    duration: () => durationSignal(),
    seekRevision: () => seekRevision(),
    queueOpen: () => queueOpen(),
    setQueueOpen: queueOpen.set,
    nowPlayingOpen: () => nowPlayingOpen(),
    setNowPlayingOpen: nowPlayingOpen.set,
    lyricsOpen: () => lyricsOpen(),
    setLyricsOpen: lyricsOpen.set,
    toggleLyrics,
    /** URL the current track plays from: the original stream or a conversion. */
    sourceUrl: () => (current() ? loadedUrl() : null),
    init,
    syncServer,
    dispose,
    playNow,
    playSong,
    startRadio,
    stopRadio,
    /** The internet radio station playing now, if any (then `current()` is null). */
    station: () => stationSignal(),
    playStation,
    stopStation,
    isCurrentStation: (stationId: string) => stationSignal()?.id === stationId,
    /** True while the radio is fetching more songs for the queue. */
    radioLoading: () => radioLoading(),
    addToQueue,
    playNext,
    toggle,
    play,
    pause,
    sleepDeadline: () => sleepDeadline(),
    startSleepTimerAt,
    cancelSleepTimer,
    reconcileSleepTimer,
    stop,
    next,
    previous,
    seek,
    setVolume,
    toggleMute,
    toggleShuffle,
    cycleRepeat,
    moveInQueue,
    removeAt,
    jumpTo,
    clearQueue,
    loadQueue,
    isCurrent: (songId: string) => current()?.id === songId,
    /** Works for songs and albums: anything with an id and `starred`. */
    isStarred,
    patchSongStar,
    /** Works for songs and albums: anything with an id and `userRating`. */
    ratingOf,
    patchSongRating,
  };
}

export type Player = ReturnType<typeof createPlayer>;

let shared: Player | undefined;

/** The app's player. */
export function usePlayer(): Player {
  shared ??= createPlayer({ localPathFor: (serverId, songId) => useDownloads().localPathFor(serverId, songId) });
  return shared;
}
