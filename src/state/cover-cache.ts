/**
 * Cover art cached on disk, so covers show at once on later visits and after
 * a restart (StepUnder's src-tauri/src/cover_cache.rs). NSH's `Image` keeps
 * decoded images in memory only.
 *
 * A cover is cached per server, cover id and size under
 * `${process.dataDir}/covers`, the index (path, bytes, when fetched, when
 * last used) in Storage. A miss shows the server's URL and saves a copy in
 * the background for next time; the page never switches source mid-view.
 * Copies older than `coverCacheMaxDays` are fetched again (offline, any copy
 * does); past `coverCacheMaxMb` the least recently used go.
 */
import { network, signal, untracked } from "nsh";
import * as nodeFs from "fs/promises";
import process from "process";
import { md5 } from "../lib/md5";
import { readSetting, writeSetting } from "../lib/storage";
import { fileUrl } from "./downloads";
import { useServers, type ServersStore } from "./servers";
import { coverCacheEnabled, coverCacheMaxDays, coverCacheMaxMb } from "./settings";

export interface CoverCacheEntry {
  path: string;
  bytes: number;
  /** When it was downloaded (ms): for `coverCacheMaxDays`. */
  fetchedAt: number;
  /** When it was last shown (ms): the least recently used go first. */
  usedAt: number;
}

type Fs = Pick<typeof nodeFs, "mkdir" | "writeFile" | "unlink"> & {
  readFile?: (path: string) => Promise<Uint8Array>;
};

interface CoverRequest {
  serverId: string;
  key: string;
  url: string | null;
}

function coverKey(serverId: string, baseUrl: string, username: string, id: string, size: number) {
  return md5(JSON.stringify([serverId, baseUrl, username, id, size]));
}

export interface CoverCacheDeps {
  servers?: ServersStore;
  fs?: Fs;
  fetch?: typeof fetch;
  /** The cache's folder; `null` where the app has no data directory. */
  root?: string | null;
  now?: () => number;
}

const INDEX_KEY = "cover-cache";
const DAY = 24 * 60 * 60 * 1000;
const MB = 1024 * 1024;
/** Index writes wait this long so a page of covers saves it once. */
const SAVE_DELAY = 2000;
const BACKGROUND_LIMIT = 4;

type Transfer = {
  bytes: Promise<Uint8Array | null>;
  saved: Promise<void>;
};

export function createCoverCache(deps: CoverCacheDeps = {}) {
  const servers = deps.servers ?? useServers();
  const fs = deps.fs ?? nodeFs;
  const http = deps.fetch ?? ((input, init) => fetch(input, init));
  const root = deps.root === undefined ? (process.dataDir ? `${process.dataDir}/covers` : null) : deps.root;
  const now = deps.now ?? Date.now;

  const index = signal<Record<string, CoverCacheEntry>>({});
  const pending = new Map<string, Transfer>();
  const queued = new Map<string, string>();
  let background = 0;
  /** When each cover was last shown, kept out of `index` so a lookup during rendering writes no signal. */
  const usedAt: Record<string, number> = {};
  const lastUsed = (key: string, entry: CoverCacheEntry) => usedAt[key] ?? entry.usedAt;
  let saveTimer: ReturnType<typeof setTimeout> | undefined;
  /** Bumped when a fetch, a trim or a clear finishes, for the settings' numbers. */
  const revision = signal(0);

  async function init() {
    const saved = await readSetting<Record<string, CoverCacheEntry>>(INDEX_KEY, {});
    index.set(saved && typeof saved === "object" ? saved : {});
  }

  function save() {
    if (saveTimer) clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
      saveTimer = undefined;
      const all = index();
      const merged: Record<string, CoverCacheEntry> = {};
      for (const [key, entry] of Object.entries(all)) merged[key] = { ...entry, usedAt: lastUsed(key, entry) };
      void writeSetting(INDEX_KEY, merged);
    }, SAVE_DELAY);
  }

  function request(id: string, size: number): CoverRequest | null {
    const serverId = servers.activeId();
    const client = servers.client();
    const server = client ? { url: client.baseUrl, username: client.username } : servers.activeServer();
    if (!serverId || !server) return null;
    return {
      serverId,
      key: coverKey(serverId, server.url, server.username, id, size),
      url: client?.coverUrl(id, size) ?? null,
    };
  }

  const entryFor = (key: string) => root && coverCacheEnabled() ? index()[key] : undefined;

  const fresh = (entry: CoverCacheEntry) => {
    const days = coverCacheMaxDays();
    return days === 0 || now() - entry.fetchedAt < days * DAY || !network().online;
  };

  function touch(key: string) {
    usedAt[key] = now();
    save();
  }

  /**
   * A cached copy's `file:` URL, or `null` after starting to cache it. Reads
   * nothing reactively: a cover saved meanwhile shows on the next visit.
   */
  function lookup(id: string, size: number): string | null {
    return untracked(() => {
      if (!root || !coverCacheEnabled()) return null;
      const cover = request(id, size);
      if (!cover?.url) return null;
      const entry = entryFor(cover.key);
      if (entry && fresh(entry)) touch(cover.key);
      else if (network().online) queueCover(cover.key, cover.url);
      return entry ? fileUrl(entry.path) : null;
    });
  }

  async function readBytes(cover: CoverRequest): Promise<Uint8Array | null> {
    const { key, url } = cover;
    const entry = untracked(() => entryFor(key));
    const refresh = () => {
      if (!url || !untracked(() => network().online)) return null;
      return fetchCover(key, url, untracked(coverCacheEnabled) ? root : null).bytes;
    };
    if (entry) {
      const bytes = await (fs.readFile ?? nodeFs.readFile)(entry.path).catch(() => null);
      if (bytes?.length) {
        touch(key);
        if (url && !untracked(() => fresh(entry))) queueCover(key, url);
        return bytes;
      }
    }
    return refresh();
  }

  function queueCover(key: string, url: string) {
    if (pending.has(key) || queued.has(key)) return;
    queued.set(key, url);
    drainQueue();
  }

  function drainQueue() {
    if (!root || !untracked(coverCacheEnabled) || !untracked(() => network().online)) {
      queued.clear();
      return;
    }
    while (background < BACKGROUND_LIMIT) {
      const next = queued.entries().next();
      if (next.done) break;
      const [key, url] = next.value;
      background++;
      void fetchCover(key, url, root).saved.finally(() => {
        background--;
        drainQueue();
      });
    }
  }

  function fetchCover(key: string, url: string, cacheRoot: string | null): Transfer {
    queued.delete(key);
    const existing = pending.get(key);
    if (existing) return existing;
    const bytes = Promise.resolve().then(async () => {
      const response = await http(url);
      if (!response.ok) return null;
      const bytes = new Uint8Array(await response.arrayBuffer());
      return bytes.length ? bytes : null;
    }).catch(() => null);
    const saved = bytes.then(async (data) => {
      if (!data || !cacheRoot) return;
      const path = `${cacheRoot}/${key}.img`;
      await fs.mkdir(cacheRoot, { recursive: true });
      await fs.writeFile(path, data);
      const at = now();
      index.update((all) => ({ ...all, [key]: { path, bytes: data.length, fetchedAt: at, usedAt: at } }));
      await trim();
      save();
    }).catch((error) => {
      console.warn("Failed to cache a cover", error);
    }).finally(() => {
      pending.delete(key);
      if (cacheRoot) revision.update((n) => n + 1);
    });
    const transfer = { bytes, saved };
    pending.set(key, transfer);
    return transfer;
  }

  /** Removes the least recently used copies until the cache fits `coverCacheMaxMb`. */
  async function trim() {
    const limit = coverCacheMaxMb() * MB;
    const entries = Object.entries(index());
    let total = entries.reduce((sum, [, entry]) => sum + entry.bytes, 0);
    if (total <= limit) return;
    entries.sort(([ka, a], [kb, b]) => lastUsed(ka, a) - lastUsed(kb, b));
    const doomed: string[] = [];
    for (const [key, entry] of entries) {
      if (total <= limit) break;
      total -= entry.bytes;
      doomed.push(key);
      await fs.unlink(entry.path).catch(() => {});
    }
    index.update((all) => {
      const next = { ...all };
      for (const key of doomed) {
        delete next[key];
        delete usedAt[key];
      }
      return next;
    });
    save();
    revision.update((n) => n + 1);
  }

  /** A cached copy failed to load: drop it so the server's URL is used. */
  function forget(url: string) {
    const key = Object.keys(index()).find((k) => fileUrl(index()[k].path) === url);
    if (!key) return;
    const entry = index()[key];
    index.update((all) => {
      const next = { ...all };
      delete next[key];
      return next;
    });
    void fs.unlink(entry.path).catch(() => {});
    save();
  }

  /** Deletes every cached cover. */
  async function clear() {
    queued.clear();
    const entries = Object.values(index());
    let failed = false;
    for (const entry of entries) {
      await fs.unlink(entry.path).catch((error: { code?: string }) => {
        if (error?.code !== "ENOENT") failed = true;
      });
    }
    index.set({});
    for (const key of Object.keys(usedAt)) delete usedAt[key];
    if (saveTimer) clearTimeout(saveTimer);
    saveTimer = undefined;
    await writeSetting(INDEX_KEY, {});
    revision.update((n) => n + 1);
    if (failed) throw new Error("Some cached covers could not be deleted");
  }

  return {
    available: () => Boolean(root),
    folder: () => root,
    init,
    lookup,
    request,
    readBytes,
    forget,
    clear,
    trim,
    /** How many covers are cached and their bytes (reactive). */
    stats: () => {
      revision();
      const entries = Object.values(index());
      return { files: entries.length, bytes: entries.reduce((sum, entry) => sum + entry.bytes, 0) };
    },
  };
}

export type CoverCache = ReturnType<typeof createCoverCache>;

let shared: CoverCache | undefined;

export function useCoverCache(): CoverCache {
  shared ??= createCoverCache();
  return shared;
}
