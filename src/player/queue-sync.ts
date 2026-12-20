import { effect, lifecycle, network, untracked, type Accessor } from "nsh";
import { t } from "../i18n";
import { md5 } from "../lib/md5";
import { readSetting, writeSetting } from "../lib/storage";
import { SubsonicClient, type ServerPlayQueue } from "../lib/subsonic";
import type { ServersStore } from "../state/servers";
import { queueSync } from "../state/settings";
import { toast } from "../state/toasts";
import type { Player } from "./store";

/**
 * Play queue sync: the queue, the current song and the position go to the
 * server (`savePlayQueue`, or `savePlayQueueByIndex` where the server has
 * OpenSubsonic's `indexBasedQueue`, so a song queued twice resumes at the
 * right copy), and a newer queue saved by another device is continued here.
 *
 * Newer wins: the server's `changed` time against the last time this device
 * changed its queue (a song added, removed, moved, or the current song
 * changing). A playing song is never interrupted, and an empty queue is never
 * sent, so clearing it here does not wipe the server's.
 */

export interface QueueSyncOptions {
  player: Player;
  servers: ServersStore;
  /** Whether sync is on; the `queueSync` setting by default. */
  enabled?: Accessor<boolean>;
  /** Whether the device has a network; `network()` by default. */
  online?: Accessor<boolean>;
  /** Whether the app is in the foreground; `lifecycle()` by default. */
  foreground?: Accessor<boolean>;
  now?: () => number;
  /** Fewest milliseconds between two saves. */
  minIntervalMs?: number;
  /** How often a playing queue saves its position. */
  heartbeatMs?: number;
  /** Quiet time after a queue edit before saving, so a burst of edits saves once. */
  editDelayMs?: number;
}

/** What this device last knew its queue to be, kept between launches. */
interface LocalRecord {
  serverId: string;
  /** Hash of the queue's song ids and current index. */
  key: string;
  /** When this device changed its queue to that, ms since the epoch. */
  changedAt: number;
}

interface Snapshot {
  serverId: string;
  key: string;
  positionMs: number;
}

const RECORD_KEY = "queueSyncLocal";
/** Positions closer than this count as the same. */
const POSITION_SLACK_MS = 1500;

function queueKey(ids: string[], index: number): string {
  return md5(`${index}|${ids.join(",")}`);
}

export function createQueueSync(options: QueueSyncOptions) {
  const { player, servers } = options;
  const enabled = options.enabled ?? (() => queueSync());
  const online = options.online ?? (() => network().kind !== "none");
  const foreground = options.foreground ?? (() => lifecycle() !== "background");
  const now = options.now ?? Date.now;
  const minInterval = options.minIntervalMs ?? 5000;
  const heartbeatMs = options.heartbeatMs ?? 45000;
  const editDelay = options.editDelayMs ?? 1500;

  let record: LocalRecord | null = null;
  /** What the server holds, as far as this device knows. */
  let lastSent: Snapshot | null = null;
  /** The client whose server queue was read; saves wait for it. */
  let reconciledFor: SubsonicClient | null = null;
  let reconciling: Promise<void> | null = null;
  let reconcilingFor: SubsonicClient | null = null;
  let pending = false;
  let inFlight: Promise<void> | null = null;
  let lastSendAt = -Infinity;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let heartbeat: ReturnType<typeof setInterval> | undefined;
  let disposed = false;
  const byIndexSupport = new WeakMap<SubsonicClient, Promise<boolean>>();

  function byIndex(client: SubsonicClient): Promise<boolean> {
    let known = byIndexSupport.get(client);
    if (!known) {
      known = client.getOpenSubsonicExtensions().then(
        (names) => names.includes("indexBasedQueue"),
        () => false,
      );
      byIndexSupport.set(client, known);
    }
    return known;
  }

  function localState() {
    const { queue, index, position, playing } = player.state();
    const ids = queue.map((song) => song.id);
    return { ids, index, positionMs: Math.round(position * 1000), playing, key: queueKey(ids, index) };
  }

  /** When this device last changed its queue for the active server. */
  function localChangedAt(): number {
    return record && record.serverId === servers.activeId() ? record.changedAt : 0;
  }

  function remember(key: string, changedAt: number) {
    const serverId = servers.activeId();
    if (!serverId) return;
    record = { serverId, key, changedAt };
    void writeSetting(RECORD_KEY, record);
  }

  /** The queue changed here: note when, unless it is the queue already known. */
  function noteLocalChange() {
    const serverId = servers.activeId();
    if (!serverId) return;
    const { key, ids } = localState();
    if (record && record.serverId === serverId && record.key === key) return;
    remember(key, now());
    if (ids.length) request(editDelay);
  }

  // ----------------------------------------------------------------- save

  /** Asks for a save at least `delay` ms from now, and no sooner than the interval allows. */
  function request(delay = 0) {
    if (disposed || !enabled()) return;
    pending = true;
    const wait = Math.max(delay, lastSendAt + minInterval - now(), 0);
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => {
      timer = undefined;
      void send();
    }, wait);
  }

  async function send(): Promise<void> {
    if (inFlight) {
      // Save again once the one under way is done.
      await inFlight;
      if (pending && !timer) request(0);
      return;
    }
    const client = servers.client();
    const serverId = servers.activeId();
    if (disposed || !pending || !enabled() || !online() || !client || !serverId) return;
    // Until the server's queue was read, saving could overwrite a newer one.
    if (reconciledFor !== client) return;
    const local = localState();
    if (!local.ids.length || local.index < 0) {
      pending = false;
      return;
    }
    const snapshot: Snapshot = { serverId, key: local.key, positionMs: local.positionMs };
    if (
      lastSent &&
      lastSent.serverId === serverId &&
      lastSent.key === snapshot.key &&
      Math.abs(lastSent.positionMs - snapshot.positionMs) < POSITION_SLACK_MS
    ) {
      pending = false;
      return;
    }
    pending = false;
    lastSendAt = now();
    inFlight = (async () => {
      try {
        await client.savePlayQueue(local.ids, local.index, local.positionMs, await byIndex(client));
        lastSent = snapshot;
      } catch (error) {
        // Offline or refused: keep it for the next save, or the reconnect.
        console.warn("Could not save the play queue", error);
        pending = true;
      }
    })();
    try {
      await inFlight;
    } finally {
      inFlight = null;
    }
  }

  /** Saves now if something is unsent: the app is closing or going to the background. */
  async function flush(): Promise<void> {
    if (disposed || !enabled()) return;
    if (timer) clearTimeout(timer);
    timer = undefined;
    pending = true;
    if (inFlight) await inFlight;
    await send();
  }

  // -------------------------------------------------------------- restore

  function applyRemote(remote: ServerPlayQueue, previousIds: string[]) {
    const ids = remote.songs.map((song) => song.id);
    const key = queueKey(ids, remote.index);
    remember(key, remote.changed || now());
    lastSent = { serverId: servers.activeId() ?? "", key, positionMs: remote.positionMs };
    pending = false;
    const loaded = player.loadQueue(remote.songs, remote.index, remote.positionMs / 1000);
    if (loaded && previousIds.join(",") !== ids.join(",")) {
      const device = remote.changedBy || servers.activeServer()?.name || "";
      toast(t("queueSync.continued", { device }));
    }
  }

  /**
   * Reads the server's queue and settles which one wins: on start, after a
   * login, on a server switch and when the network comes back.
   */
  function reconcile(): Promise<void> {
    const client = servers.client();
    if (reconciling && reconcilingFor === client) return reconciling;
    reconcilingFor = client;
    const run = reconcileNow(client).finally(() => {
      if (reconciling === run) {
        reconciling = null;
        reconcilingFor = null;
      }
    });
    reconciling = run;
    return run;
  }

  async function reconcileNow(client: SubsonicClient | null): Promise<void> {
    if (disposed || !enabled() || !online() || !client) return;
    let remote: ServerPlayQueue | null;
    try {
      remote = await client.getPlayQueue(await byIndex(client));
    } catch (error) {
      console.warn("Could not read the play queue", error);
      return;
    }
    if (disposed || client !== servers.client()) return;
    reconciledFor = client;
    const local = localState();
    if (remote) {
      const remoteKey = queueKey(remote.songs.map((song) => song.id), remote.index);
      const serverNewer = remote.changed > localChangedAt();
      if ((serverNewer || !local.ids.length) && !local.playing) {
        const differs =
          remoteKey !== local.key || Math.abs(remote.positionMs - local.positionMs) >= POSITION_SLACK_MS;
        if (differs) {
          applyRemote(remote, local.ids);
        } else {
          remember(remoteKey, Math.max(remote.changed, localChangedAt()));
          lastSent = { serverId: servers.activeId() ?? "", key: remoteKey, positionMs: remote.positionMs };
        }
        return;
      }
      lastSent = { serverId: servers.activeId() ?? "", key: remoteKey, positionMs: remote.positionMs };
      // Playing here: keep it, and let the next track change or heartbeat save it.
      if (serverNewer) return;
    }
    // This device's queue wins: send it unless the server has it already.
    if (local.ids.length) request(0);
  }

  // --------------------------------------------------------------- wiring

  /** Loads what this device knew and starts following the player; call after `player.init()`. */
  async function start() {
    const saved = await readSetting<LocalRecord | null>(RECORD_KEY, null);
    if (saved && typeof saved.serverId === "string" && typeof saved.key === "string") {
      record = { serverId: saved.serverId, key: saved.key, changedAt: Number(saved.changedAt) || 0 };
    }
    if (disposed) return;
    // The queue restored from the device is the one it already knew.
    const restored = localState();
    const activeId = servers.activeId();
    if (restored.ids.length && (!record || record.serverId !== activeId || record.key !== restored.key)) {
      remember(restored.key, record && record.serverId === activeId ? record.changedAt : 0);
    }

    let lastIndex = player.index();
    effect(() => {
      player.queue();
      const index = player.index();
      if (disposed) return;
      untracked(() => {
        const trackChanged = index !== lastIndex;
        lastIndex = index;
        noteLocalChange();
        if (trackChanged) request(0);
      });
    });

    let wasPlaying = player.playing();
    effect(() => {
      const playing = player.playing();
      if (disposed) return;
      untracked(() => {
        if (wasPlaying && !playing) request(0);
        wasPlaying = playing;
      });
    });

    effect(() => {
      const client = servers.client();
      const on = enabled();
      const reachable = online();
      if (disposed) return;
      untracked(() => {
        if (client !== reconciledFor) reconciledFor = null;
        if (client && on && reachable) void reconcile();
      });
    });

    effect(() => {
      const visible = foreground();
      if (!visible && !disposed) untracked(() => void flush());
    });

    heartbeat = setInterval(() => {
      if (!disposed && player.playing()) request(0);
    }, heartbeatMs);
  }

  function dispose() {
    disposed = true;
    if (timer) clearTimeout(timer);
    clearInterval(heartbeat);
  }

  return {
    start,
    dispose,
    flush,
    reconcile,
    /** True while a change waits to be sent. */
    pending: () => pending,
  };
}

export type QueueSync = ReturnType<typeof createQueueSync>;
