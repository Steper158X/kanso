import { effect } from "nsh";
import { expect, test } from "nsh/test";
import { readSetting } from "../lib/storage";
import type { Song } from "../lib/types";
import { createServersStore } from "../state/servers";
import type { AudioEngine } from "./engine";
import { connectMediaControls } from "./media-session";
import { createPlayer, type Player, STATION_RETRY_DELAYS } from "./store";

const endpoints: string[] = [];
const radioSongs = (start: number, count: number) =>
  Array.from({ length: count }, (_, i) => ({ id: `r${start + i}`, title: `R${start + i}` }));
/** While set, pings wait for it: a server that has not answered yet. */
let pingGate: Promise<void> | null = null;
globalThis.fetch = (async (input: any) => {
  const url = new URL(String(input));
  const endpoint = url.pathname.split("/").pop()!;
  if (endpoint === "ping" && pingGate) await pingGate;
  endpoints.push(`${endpoint}:${url.searchParams.get("submission") ?? ""}`);
  const body: Record<string, object> = {
    getSimilarSongs: { similarSongs: { song: radioSongs(1, 12) } },
  };
  return new Response(JSON.stringify({ "subsonic-response": { status: "ok", ...(body[endpoint] ?? {}) } }));
}) as typeof fetch;

class FakeEngine implements AudioEngine {
  static all: FakeEngine[] = [];
  playing = false;
  disposed = false;
  seeks: number[] = [];
  currentTime = 0;
  private listeners: Record<string, (...args: any[]) => void> = {};
  constructor(readonly src: string, public volume: number) {
    FakeEngine.all.push(this);
  }
  static last() {
    return FakeEngine.all[FakeEngine.all.length - 1];
  }
  async play() {
    this.playing = true;
  }
  pause() {
    this.playing = false;
  }
  seek(seconds: number) {
    this.seeks.push(seconds);
    this.currentTime = seconds;
  }
  dispose() {
    this.disposed = true;
  }
  onLoad(listener: (duration: number) => void) { this.listeners.load = listener; }
  onProgress(listener: (time: number, duration: number) => void) { this.listeners.progress = listener; }
  onBuffer(listener: (buffering: boolean) => void) { this.listeners.buffer = listener; }
  onEnd(listener: () => void) { this.listeners.end = listener; }
  onError(listener: (code: string, message: string) => void) { this.listeners.error = listener; }
  emit(event: string, ...args: unknown[]) {
    this.listeners[event]?.(...args);
  }
}

const tick = () => new Promise((resolve) => setTimeout(resolve, 0));
const songs = (count: number): Song[] =>
  Array.from({ length: count }, (_, i) => ({ id: `s${i}`, title: `Song ${i}`, duration: 200, suffix: "mp3" }));

async function setup() {
  FakeEngine.all = [];
  endpoints.length = 0;
  const servers = createServersStore();
  await servers.init();
  await servers.addServer({ name: "", url: "music.test", username: "me", password: "pw", savePassword: false });
  const player = createPlayer({ servers, engine: (src, volume) => new FakeEngine(src, volume) });
  await player.init();
  return { player, servers };
}

test("native media follows seeks and playback without publishing each progress tick", async () => {
  const { player } = await setup();
  const positions: number[] = [];
  let press: (command: string) => void = () => {};
  let clears = 0;
  connectMediaControls(player, {
    update: async (now) => { positions.push(now.position ?? -1); },
    clear: async () => { clears++; },
    command: () => new Promise((resolve) => { press = resolve; }),
  });
  player.playNow(songs(1));
  await tick();
  expect(positions.at(-1)).toBe(0);
  const started = positions.length;
  const engine = FakeEngine.last();
  for (let frame = 1; frame <= 8; frame++) engine.emit("progress", frame / 4, 200);
  await tick();
  expect(positions.length).toBe(started);

  player.seek(2.5);
  await tick();
  expect(positions.slice(started)).toEqual([2500]);
  press("seekBy:750");
  await tick();
  expect(engine.seeks).toEqual([2.5, 3.25]);
  expect(positions.slice(started)).toEqual([2500, 3250]);

  engine.emit("progress", 20, 200);
  await tick();
  expect(positions.at(-1)).toBe(20000);
  engine.emit("load", 180);
  await tick();
  expect(positions.slice(started)).toEqual([2500, 3250, 20000, 20000]);
  player.clearQueue();
  await tick();
  expect(clears).toBe(1);
  player.dispose();
});

test("plays a list, advances on end and scrobbles past half", async () => {
  const { player } = await setup();
  player.playNow(songs(3), 1, "Album");
  await tick();
  const engine = FakeEngine.last();
  expect(new URL(engine.src).searchParams.get("id")).toBe("s1");
  expect(engine.playing).toBe(true);
  expect(player.state()).toMatchObject({ index: 1, playing: true, loading: false, sourceName: "Album" });

  engine.emit("load", 180);
  engine.emit("progress", 100, 180);
  expect(player.state().duration).toBe(180);
  expect(endpoints).toContain("scrobble:true");

  engine.emit("end");
  expect(engine.disposed).toBe(true);
  expect(player.current()?.id).toBe("s2");
  FakeEngine.last().emit("end");
  expect(player.state().playing).toBe(false);
  player.dispose();
});

test("repeat one replays; previous rewinds first; seek and volume reach the engine", async () => {
  const { player } = await setup();
  player.playNow(songs(2));
  player.cycleRepeat();
  player.cycleRepeat();
  expect(player.state().repeat).toBe("one");
  FakeEngine.last().emit("end");
  expect(player.current()?.id).toBe("s0");
  expect(FakeEngine.all.length).toBe(2);

  player.seek(50);
  expect(FakeEngine.last().seeks).toEqual([50]);
  player.previous();
  expect(player.state().position).toBe(0);
  expect(player.current()?.id).toBe("s0");

  player.setVolume(0.3);
  expect(FakeEngine.last().volume).toBe(0.3);
  player.toggleMute();
  expect(FakeEngine.last().volume).toBe(0);
  player.dispose();
});

test("falls back to a FLAC conversion when the device cannot decode", async () => {
  const { player } = await setup();
  player.playNow(songs(1));
  const first = FakeEngine.last();
  first.emit("error", "not-supported", "no decoder");
  const second = FakeEngine.last();
  expect(second).not.toBe(first);
  expect(new URL(second.src).searchParams.get("format")).toBe("flac");
  second.emit("error", "network", "gone");
  expect(player.state().error).toBeTruthy();
  expect(player.state().playing).toBe(false);
  player.dispose();
});

test("a FLAC Windows cannot open falls back to MP3", async () => {
  const { player } = await setup();
  player.playNow([{ id: "big", title: "Big cover", duration: 206, suffix: "flac" }]);
  const first = FakeEngine.last();
  expect(new URL(first.src).searchParams.has("format")).toBe(false);
  first.emit("error", "network", "The source cannot be played (unsupported format, or not found). (0xC00D36C4)");
  const second = FakeEngine.last();
  expect(second).not.toBe(first);
  const url = new URL(second.src);
  expect(url.searchParams.get("format")).toBe("mp3");
  expect(url.searchParams.get("maxBitRate")).toBe("320");
  expect(player.state().error).toBe(null);
  player.dispose();
});

test("queue editing keeps the current song", async () => {
  const { player } = await setup();
  player.playNow(songs(3), 1);
  player.playNext([{ id: "n", title: "Next" }]);
  expect(player.state().queue.map((s) => s.id)).toEqual(["s0", "s1", "n", "s2"]);
  player.removeAt(0);
  expect(player.state().index).toBe(0);
  expect(player.current()?.id).toBe("s1");
  player.toggleShuffle();
  expect(player.current()?.id).toBe("s1");
  expect(player.state().index).toBe(0);
  player.clearQueue();
  expect(player.state().queue).toEqual([]);
  expect(FakeEngine.last().disposed).toBe(true);
  player.dispose();
});

test("radio fills the queue with similar songs", async () => {
  const { player } = await setup();
  player.startRadio({ id: "seed", title: "Seed" });
  expect(player.state().radio).toBe(true);
  await tick();
  await tick();
  expect(player.state().queue.length).toBe(13);
  expect(player.radioLoading()).toBe(false);
  player.stopRadio();
  expect(player.state().radio).toBe(false);
  player.dispose();
});

test("saves the queue and restores it on the next launch without playing", async () => {
  const { player, servers } = await setup();
  player.playNow(songs(3), 2);
  FakeEngine.last().emit("progress", 42, 200);
  player.dispose();
  expect((await readSetting<{ index: number } | null>("player", null))?.index).toBe(2);

  const count = FakeEngine.all.length;
  const next = createPlayer({ servers, engine: (src, volume) => new FakeEngine(src, volume) });
  await next.init();
  expect(next.current()?.id).toBe("s2");
  expect(next.state().position).toBe(42);
  expect(next.state().playing).toBe(false);
  expect(FakeEngine.all.length).toBe(count);

  next.play();
  expect(FakeEngine.last().seeks).toEqual([]);
  // Windows aborts a stream sent a seek as it loads: it seeks once it plays.
  FakeEngine.last().emit("load", 200);
  expect(FakeEngine.last().seeks).toEqual([]);
  FakeEngine.last().emit("progress", 0.25, 200);
  expect(FakeEngine.last().seeks).toEqual([42]);
  expect(next.state().position).toBe(42);
  FakeEngine.last().emit("progress", 43, 200);
  expect(FakeEngine.last().seeks).toEqual([42]);
  expect(next.state().position).toBe(43);
  next.dispose();
});

test("play right after launch waits for the saved server instead of failing", async () => {
  FakeEngine.all = [];
  const first = createServersStore();
  await first.init();
  await first.addServer({ name: "", url: "music.test", username: "me", password: "pw", savePassword: true });
  const player = createPlayer({ servers: first, engine: (src, volume) => new FakeEngine(src, volume) });
  await player.init();
  player.playNow(songs(3), 1);
  player.dispose();

  let answer!: () => void;
  pingGate = new Promise((resolve) => (answer = resolve));
  try {
    const servers = createServersStore();
    await servers.init();
    expect(servers.client()).toBe(null);
    expect(servers.connectingId()).not.toBe(null);

    const next = createPlayer({ servers, engine: (src, volume) => new FakeEngine(src, volume) });
    await next.init();
    expect(next.current()?.id).toBe("s1");
    const count = FakeEngine.all.length;
    next.play();
    expect(next.state().error).toBe(null);
    expect(next.state().loading).toBe(true);
    expect(FakeEngine.all.length).toBe(count);

    answer();
    for (let i = 0; i < 5; i++) await tick();
    expect(servers.client()).not.toBe(null);
    expect(next.state().error).toBe(null);
    expect(FakeEngine.all.length).toBe(count + 1);
    expect(FakeEngine.last().src).toContain("id=s1");
    next.dispose();
  } finally {
    pingGate = null;
    answer();
  }
});

test("sleep timer pauses at the deadline", async () => {
  const { player } = await setup();
  player.playNow(songs(1));
  player.startSleepTimerAt(Date.now() + 5);
  await new Promise((resolve) => setTimeout(resolve, 30));
  expect(player.state().playing).toBe(false);
  expect(player.sleepDeadline()).toBeNull();
  player.dispose();
});

test("progress ticks only wake readers of the position", async () => {
  const { player } = await setup();
  player.playNow(songs(3));
  await tick();
  let currentRuns = 0;
  let queueRuns = 0;
  let positionRuns = 0;
  effect(() => {
    player.current();
    currentRuns += 1;
  });
  effect(() => {
    player.queue();
    queueRuns += 1;
  });
  effect(() => {
    player.position();
    positionRuns += 1;
  });
  await tick();
  const before = { currentRuns, queueRuns, positionRuns };
  const engine = FakeEngine.last();
  for (let second = 1; second <= 5; second += 1) engine.emit("progress", second, 200);
  await tick();
  expect(player.position()).toBe(5);
  expect(player.state().position).toBe(5);
  expect(currentRuns).toBe(before.currentRuns);
  expect(queueRuns).toBe(before.queueRuns);
  expect(positionRuns).toBeGreaterThan(before.positionRuns);
  player.next();
  await tick();
  expect(player.current()?.id).toBe("s1");
  expect(player.index()).toBe(1);
  expect(currentRuns).toBeGreaterThan(before.currentRuns);
  player.dispose();
});

const station = { id: "st1", name: "Jazz FM", streamUrl: "https://jazz.example/live", homePageUrl: "https://jazz.example" };

test("a station plays its own stream live, with the queue waiting behind it", async () => {
  const { player } = await setup();
  player.playNow(songs(3), 1);
  FakeEngine.last().emit("progress", 50, 200);
  endpoints.length = 0;

  player.playStation(station);
  await tick();
  const engine = FakeEngine.last();
  expect(engine.src).toBe("https://jazz.example/live");
  expect(engine.playing).toBe(true);
  expect(player.station()?.name).toBe("Jazz FM");
  // Song features see no song: no lyrics, stars or scrobbles for a station.
  expect(player.current()).toBe(null);
  expect(player.state().queue.length).toBe(3);

  engine.emit("load", Infinity);
  engine.emit("progress", 400, 0);
  expect(player.state().position).toBe(50);
  expect(player.state().duration).toBe(200);
  player.next();
  player.previous();
  player.seek(10);
  expect(engine.seeks).toEqual([]);
  expect(FakeEngine.last()).toBe(engine);
  expect(endpoints.filter((endpoint) => endpoint.startsWith("scrobble"))).toEqual([]);

  // Pausing and playing again joins the broadcast where it is now.
  player.pause();
  player.play();
  expect(FakeEngine.last()).not.toBe(engine);
  expect(FakeEngine.last().src).toBe("https://jazz.example/live");

  // Stopping returns to the queue where it was, paused.
  player.stop();
  expect(player.station()).toBe(null);
  expect(player.current()?.id).toBe("s1");
  expect(player.state()).toMatchObject({ playing: false, position: 50 });
  player.dispose();
});

test("playing a song leaves the station", async () => {
  const { player } = await setup();
  player.playStation(station);
  player.playNow(songs(2));
  expect(player.station()).toBe(null);
  expect(new URL(FakeEngine.last().src).searchParams.get("id")).toBe("s0");
  player.dispose();
});

test("a station that drops reconnects, then reports the failure once", async () => {
  const delays = STATION_RETRY_DELAYS.splice(0, STATION_RETRY_DELAYS.length, 0, 0);
  try {
    const { player } = await setup();
    player.playStation(station);
    const first = FakeEngine.last();
    first.emit("end");
    expect(first.disposed).toBe(true);
    expect(player.state()).toMatchObject({ playing: true, loading: true, error: null });
    await tick();
    expect(FakeEngine.all.length).toBe(2);
    FakeEngine.last().emit("error", "network", "reset");
    await tick();
    expect(FakeEngine.all.length).toBe(3);
    FakeEngine.last().emit("error", "network", "reset");
    await tick();
    expect(FakeEngine.all.length).toBe(3);
    expect(player.state()).toMatchObject({ playing: false, loading: false });
    expect(player.state().error).toBeTruthy();
    expect(player.station()?.id).toBe("st1");

    // Play tries again from the start.
    player.play();
    expect(FakeEngine.all.length).toBe(4);
    expect(player.state().error).toBe(null);
    player.dispose();
  } finally {
    STATION_RETRY_DELAYS.splice(0, STATION_RETRY_DELAYS.length, ...delays);
  }
});

test("the saved queue never holds a station", async () => {
  const { player } = await setup();
  player.playNow(songs(2));
  player.playStation(station);
  player.dispose();
  const saved = await readSetting<{ queue: Song[] } | null>("player", null);
  expect(saved?.queue.map((song) => song.id)).toEqual(["s0", "s1"]);
});

test("a queue from another device goes behind a paused station", async () => {
  const { player } = await setup();
  player.playStation(station);
  player.pause();
  const engine = FakeEngine.last();
  expect(player.loadQueue(songs(2), 1, 30)).toBe(true);
  expect(player.station()?.id).toBe("st1");
  expect(engine.disposed).toBe(false);
  player.stopStation();
  expect(player.current()?.id).toBe("s1");
  expect(player.state().position).toBe(30);
  player.dispose();
});

const ids = (player: Player) => player.state().queue.map((song) => song.id);

test("moving songs in the queue keeps the current one playing and its place", async () => {
  const { player } = await setup();
  player.playNow(songs(5), 2);
  await tick();
  const engines = FakeEngine.all.length;
  FakeEngine.last().emit("progress", 30, 200);

  const move = (from: number, to: number, queue: string[], index: number) => {
    player.moveInQueue(from, to);
    expect(ids(player)).toEqual(queue);
    expect(player.state().index).toBe(index);
    expect(player.current()?.id).toBe("s2");
  };
  // Across the current song both ways, on one side of it, and the current song itself.
  move(0, 4, ["s1", "s2", "s3", "s4", "s0"], 1);
  move(4, 0, ["s0", "s1", "s2", "s3", "s4"], 2);
  move(3, 4, ["s0", "s1", "s2", "s4", "s3"], 2);
  move(0, 1, ["s1", "s0", "s2", "s4", "s3"], 2);
  move(2, 0, ["s2", "s1", "s0", "s4", "s3"], 0);
  move(0, 99, ["s1", "s0", "s4", "s3", "s2"], 4);
  // Nowhere to go or nothing there.
  move(1, 1, ["s1", "s0", "s4", "s3", "s2"], 4);
  move(-1, 2, ["s1", "s0", "s4", "s3", "s2"], 4);
  move(5, 2, ["s1", "s0", "s4", "s3", "s2"], 4);

  expect(FakeEngine.all.length).toBe(engines);
  expect(FakeEngine.last().playing).toBe(true);
  expect(player.state()).toMatchObject({ playing: true, position: 30 });
  player.moveInQueue(4, 0);
  FakeEngine.last().emit("end");
  expect(player.current()?.id).toBe("s1");
  player.dispose();
});

test("moving works with the same song twice, shuffle and repeat", async () => {
  const { player } = await setup();
  const [a, b, c] = songs(3);
  player.playNow([a, b, a, c], 2);
  player.moveInQueue(0, 3);
  expect(ids(player)).toEqual(["s1", "s0", "s2", "s0"]);
  expect(player.state().index).toBe(1);
  player.moveInQueue(3, 0);
  expect(player.state().index).toBe(2);

  player.toggleShuffle();
  const before = ids(player);
  const current = player.state().index;
  player.moveInQueue(before.length - 1, current + 1);
  expect(ids(player)[current + 1]).toBe(before[before.length - 1]);
  expect(player.state()).toMatchObject({ shuffle: true, index: current });
  player.toggleShuffle();
  expect(player.current()?.id).toBe("s0");

  player.playNow(songs(3), 2);
  player.cycleRepeat();
  player.moveInQueue(2, 0);
  player.moveInQueue(0, 2);
  FakeEngine.last().emit("end");
  expect(player.current()?.id).toBe("s0");
  player.dispose();
});

test("the queue can be moved behind a radio station", async () => {
  const { player } = await setup();
  player.playNow(songs(3), 1);
  player.playStation({ id: "r", name: "Radio", streamUrl: "https://radio.test/live" });
  const engine = FakeEngine.last();
  player.moveInQueue(1, 2);
  expect(player.state().index).toBe(2);
  expect(FakeEngine.last()).toBe(engine);
  expect(player.station()?.id).toBe("r");
  player.dispose();
});

test("a moved queue is saved and comes back in its new order", async () => {
  const { player, servers } = await setup();
  player.playNow(songs(4), 1);
  player.moveInQueue(3, 0);
  player.dispose();
  const next = createPlayer({ servers, engine: (src, volume) => new FakeEngine(src, volume) });
  await next.init();
  expect(ids(next)).toEqual(["s3", "s0", "s1", "s2"]);
  expect(next.current()?.id).toBe("s1");
  next.dispose();
});

test("a song moved or removed while the server is still being reached plays once it answers", async () => {
  const edits: [(player: Player) => void, string][] = [
    [(player) => player.moveInQueue(1, 2), "s1"],
    [(player) => player.moveInQueue(2, 0), "s1"],
    [(player) => player.removeAt(0), "s1"],
    [(player) => player.removeAt(1), "s2"],
  ];
  for (const [edit, plays] of edits) {
    FakeEngine.all = [];
    const first = createServersStore();
    await first.init();
    await first.addServer({ name: "", url: "music.test", username: "me", password: "pw", savePassword: true });
    const player = createPlayer({ servers: first, engine: (src, volume) => new FakeEngine(src, volume) });
    await player.init();
    player.playNow(songs(3), 1);
    player.dispose();

    let answer!: () => void;
    pingGate = new Promise((resolve) => (answer = resolve));
    try {
      const servers = createServersStore();
      await servers.init();
      const next = createPlayer({ servers, engine: (src, volume) => new FakeEngine(src, volume) });
      await next.init();
      const count = FakeEngine.all.length;
      next.play();
      expect(next.state().loading).toBe(true);
      edit(next);
      answer();
      // Connecting takes a few turns, more on a busy machine; then a few more, for a second engine to show.
      for (let i = 0; i < 200 && next.state().loading; i++) await tick();
      for (let i = 0; i < 5; i++) await tick();
      expect(next.current()?.id).toBe(plays);
      expect(FakeEngine.all.length).toBe(count + 1);
      expect(FakeEngine.last().src).toContain(`id=${plays}`);
      expect(next.state()).toMatchObject({ loading: false, playing: true, error: null });
      next.dispose();
    } finally {
      pingGate = null;
      answer();
    }
  }
});
