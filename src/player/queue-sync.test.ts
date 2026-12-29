import { signal } from "nsh";
import { expect, test } from "nsh/test";
import type { Song } from "../lib/types";
import { createServersStore } from "../state/servers";
import { toasts } from "../state/toasts";
import type { AudioEngine } from "./engine";
import { createQueueSync, type QueueSyncOptions } from "./queue-sync";
import { createPlayer } from "./store";

// ------------------------------------------------------------ fake server

interface FakeQueue {
  ids: string[];
  index: number;
  position: number;
  changed: number;
  changedBy: string;
}

interface Save {
  endpoint: string;
  ids: string[];
  index: number;
  current: string | null;
  position: number;
  client: string | null;
}

const server = {
  queue: null as FakeQueue | null,
  byIndex: true,
  offline: false,
  saves: [] as Save[],
  reads: 0,
  /** Server time for `changed`. */
  clock: () => Date.now(),
};

const songOf = (id: string): Song => ({ id, title: `Song ${id}`, duration: 200, suffix: "mp3" });

globalThis.fetch = (async (input: any, init?: RequestInit) => {
  if (server.offline) throw new TypeError("Network request failed");
  const url = new URL(String(input));
  const params = init?.body ? new URLSearchParams(String(init.body)) : url.searchParams;
  const endpoint = url.pathname.split("/").pop()!;
  const ok = (body: object = {}) =>
    new Response(JSON.stringify({ "subsonic-response": { status: "ok", openSubsonic: true, ...body } }));

  switch (endpoint) {
    case "getOpenSubsonicExtensions":
      return ok({
        openSubsonicExtensions: server.byIndex ? [{ name: "indexBasedQueue", versions: [1] }] : [],
      });
    case "getPlayQueue":
    case "getPlayQueueByIndex": {
      server.reads += 1;
      const queue = server.queue;
      if (!queue) return ok();
      const common = {
        entry: queue.ids.map(songOf),
        position: queue.position,
        username: "me",
        changed: new Date(queue.changed).toISOString(),
        changedBy: queue.changedBy,
      };
      return endpoint === "getPlayQueueByIndex"
        ? ok({ playQueueByIndex: { ...common, currentIndex: queue.index } })
        : ok({ playQueue: { ...common, current: queue.ids[queue.index] } });
    }
    case "savePlayQueue":
    case "savePlayQueueByIndex": {
      const ids = params.getAll("id");
      const current = params.get("current");
      const index = endpoint === "savePlayQueueByIndex" ? Number(params.get("currentIndex")) : ids.indexOf(current ?? "");
      const position = Number(params.get("position") ?? 0);
      server.saves.push({ endpoint, ids, index, current, position, client: params.get("c") });
      server.queue = ids.length
        ? { ids, index, position, changed: server.clock(), changedBy: params.get("c") ?? "" }
        : null;
      return ok();
    }
    default:
      return ok();
  }
}) as typeof fetch;

class FakeEngine implements AudioEngine {
  static all: FakeEngine[] = [];
  playing = false;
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
    this.currentTime = seconds;
  }
  dispose() {}
  onLoad(listener: (duration: number) => void) { this.listeners.load = listener; }
  onProgress(listener: (time: number, duration: number) => void) { this.listeners.progress = listener; }
  onBuffer(listener: (buffering: boolean) => void) { this.listeners.buffer = listener; }
  onEnd(listener: () => void) { this.listeners.end = listener; }
  onError(listener: (code: string, message: string) => void) { this.listeners.error = listener; }
  emit(event: string, ...args: unknown[]) {
    this.listeners[event]?.(...args);
  }
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const songs = (...ids: string[]) => ids.map(songOf);

async function setup(options: Partial<QueueSyncOptions> = {}) {
  FakeEngine.all = [];
  server.saves = [];
  server.reads = 0;
  const servers = createServersStore();
  await servers.init();
  await servers.addServer({ name: "Home", url: "music.test", username: "me", password: "pw", savePassword: false });
  const player = createPlayer({ servers, engine: (src, volume) => new FakeEngine(src, volume) });
  await player.init();
  const sync = createQueueSync({
    player,
    servers,
    minIntervalMs: 150,
    editDelayMs: 20,
    heartbeatMs: 60_000,
    ...options,
  });
  await sync.start();
  await sleep(30);
  return { player, servers, sync };
}

function reset(queue: FakeQueue | null = null) {
  server.queue = queue;
  server.byIndex = true;
  server.offline = false;
  server.clock = () => Date.now();
}

// ------------------------------------------------------------------ tests

test("saves the queue, the current song and the position by index", async () => {
  reset();
  const { player, sync } = await setup();
  // The same song twice: the index keeps the right copy.
  player.playNow(songs("a", "b", "a"), 2);
  await sleep(60);
  expect(server.saves.length).toBe(1);
  expect(server.saves[0]).toMatchObject({ endpoint: "savePlayQueueByIndex", ids: ["a", "b", "a"], index: 2, position: 0 });
  expect(server.saves[0].client?.startsWith("Kanso (")).toBe(true);

  // Pausing saves the position, in milliseconds, once the interval allows.
  FakeEngine.last().emit("progress", 42.5, 200);
  player.pause();
  await sleep(200);
  expect(server.saves.length).toBe(2);
  expect(server.saves[1]).toMatchObject({ index: 2, position: 42500 });
  sync.dispose();
  player.dispose();
});

test("falls back to savePlayQueue with the current song id on plain Subsonic", async () => {
  reset();
  server.byIndex = false;
  const { player, sync } = await setup();
  player.playNow(songs("a", "b", "c"), 1);
  await sleep(60);
  expect(server.saves.length).toBe(1);
  expect(server.saves[0]).toMatchObject({ endpoint: "savePlayQueue", ids: ["a", "b", "c"], current: "b" });
  sync.dispose();
  player.dispose();
});

test("restores the server's queue paused at its position on start", async () => {
  reset({ ids: ["x", "y", "x"], index: 2, position: 61000, changed: Date.now() - 1000, changedBy: "Kanso (Android)" });
  const { player, sync } = await setup();
  expect(player.queue().map((song) => song.id)).toEqual(["x", "y", "x"]);
  expect(player.state()).toMatchObject({ index: 2, position: 61, playing: false });
  expect(FakeEngine.all.length).toBe(0);
  expect(toasts().some((item) => item.title.includes("Kanso (Android)"))).toBe(true);
  // What it just loaded is not sent straight back.
  await sleep(200);
  expect(server.saves.length).toBe(0);
  sync.dispose();
  player.dispose();
});

test("the newer queue wins, and a playing song is never interrupted", async () => {
  reset();
  let clock = 1_000_000;
  server.clock = () => clock;
  const { player, sync } = await setup({ now: () => clock });
  player.playNow(songs("a", "b"));
  player.pause();
  await sleep(200);
  expect(server.queue?.ids).toEqual(["a", "b"]);
  const saves = server.saves.length;

  // Older than this device's last change: kept here, and this one goes up.
  server.queue = { ids: ["old"], index: 0, position: 0, changed: clock - 60_000, changedBy: "Kanso (Linux)" };
  await sync.reconcile();
  await sleep(200);
  expect(player.queue().map((song) => song.id)).toEqual(["a", "b"]);
  expect(server.saves.length).toBe(saves + 1);
  expect(server.queue?.ids).toEqual(["a", "b"]);

  // Newer, from another device, while playing: left alone.
  clock += 10_000;
  player.play();
  server.queue = { ids: ["new1", "new2"], index: 1, position: 5000, changed: clock + 60_000, changedBy: "Kanso (iOS)" };
  await sync.reconcile();
  expect(player.queue().map((song) => song.id)).toEqual(["a", "b"]);
  expect(player.state().playing).toBe(true);

  // Newer while paused: continued here.
  player.pause();
  await sync.reconcile();
  expect(player.queue().map((song) => song.id)).toEqual(["new1", "new2"]);
  expect(player.state()).toMatchObject({ index: 1, position: 5, playing: false });
  sync.dispose();
  player.dispose();
});

test("debounces: a burst of changes saves at most once per interval", async () => {
  reset();
  const { player, sync } = await setup({ minIntervalMs: 300 });
  player.playNow(songs("a", "b", "c", "d"));
  await sleep(40);
  expect(server.saves.length).toBe(1);
  for (let i = 0; i < 6; i += 1) {
    player.addToQueue(songs(`n${i}`));
    await sleep(5);
  }
  player.next();
  await sleep(5);
  player.next();
  await sleep(40);
  expect(server.saves.length).toBe(1);
  await sleep(400);
  expect(server.saves.length).toBe(2);
  expect(server.saves[1].ids.length).toBe(10);
  expect(server.saves[1].index).toBe(2);
  const times = server.saves.length;
  await sleep(400);
  expect(server.saves.length).toBe(times);
  sync.dispose();
  player.dispose();
});

test("keeps working offline and syncs when the connection comes back", async () => {
  reset();
  const online = signal(true);
  const { player, sync } = await setup({ online: () => online() });
  online.set(false);
  server.offline = true;
  player.playNow(songs("a", "b"));
  player.addToQueue(songs("c"));
  await sleep(250);
  expect(server.saves.length).toBe(0);
  expect(player.queue().length).toBe(3);
  expect(sync.pending()).toBe(true);

  server.offline = false;
  online.set(true);
  await sleep(250);
  expect(server.reads).toBeGreaterThan(0);
  expect(server.saves.length).toBe(1);
  expect(server.saves[0].ids).toEqual(["a", "b", "c"]);
  sync.dispose();
  player.dispose();
});

test("a failed save is kept and sent on the next chance", async () => {
  reset();
  const { player, sync } = await setup();
  server.offline = true;
  player.playNow(songs("a"));
  await sleep(60);
  expect(server.saves.length).toBe(0);
  expect(sync.pending()).toBe(true);
  server.offline = false;
  await sync.flush();
  expect(server.saves.length).toBe(1);
  sync.dispose();
  player.dispose();
});

test("never sends an empty queue, and does nothing while the setting is off", async () => {
  reset({ ids: ["keep"], index: 0, position: 0, changed: Date.now() - 1000, changedBy: "Kanso (Windows)" });
  const { player, sync } = await setup();
  player.clearQueue();
  await sleep(250);
  await sync.flush();
  expect(server.saves.length).toBe(0);
  expect(server.queue?.ids).toEqual(["keep"]);
  sync.dispose();
  player.dispose();

  reset({ ids: ["remote"], index: 0, position: 0, changed: Date.now() - 1000, changedBy: "Kanso (Windows)" });
  const off = await setup({ enabled: () => false });
  expect(off.player.queue().length).toBe(0);
  off.player.playNow(songs("a"));
  await sleep(250);
  expect(server.reads).toBe(0);
  expect(server.saves.length).toBe(0);
  off.sync.dispose();
  off.player.dispose();
});

test("moving a song saves the new order and place once", async () => {
  reset();
  const { player, sync } = await setup();
  player.playNow(songs("a", "b", "c"), 1);
  await sleep(60);
  player.moveInQueue(2, 0);
  await sleep(250);
  expect(server.saves.length).toBe(2);
  expect(server.saves[1]).toMatchObject({ ids: ["c", "a", "b"], index: 2 });
  sync.dispose();
  player.dispose();
});
