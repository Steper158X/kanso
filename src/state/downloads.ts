/**
 * Downloaded songs, for offline playback. StepUnder's Rust side
 * (src-tauri/src/downloads.rs) did the transfer; here `fetch` streams each track
 * into a native writer. The index of finished files lives in Storage.
 */
import { signal } from "nsh";
import * as nodeFs from "fs/promises";
import process from "process";
import { t } from "../i18n";
import type { Song } from "../lib/types";
import { readSetting, writeSetting } from "../lib/storage";
import { useServers, type ServersStore } from "./servers";
import { downloadBitRate, downloadConcurrency, downloadDir, downloadFormat, type StreamFormat } from "./settings";
import { toast } from "./toasts";

export interface DownloadEntry {
  key: string;
  serverId: string;
  songId: string;
  /** Absolute path of the file. */
  path: string;
  size: number;
  format: StreamFormat;
  song: Song;
  downloadedAt: number;
}

export interface DownloadJob {
  key: string;
  serverId: string;
  song: Song;
  state: "queued" | "downloading" | "error";
  error?: string;
}

export type DownloadStatus =
  | { state: "done"; entry: DownloadEntry }
  | { state: "queued" | "downloading" | "error"; job: DownloadJob };

type Fs = Pick<typeof nodeFs, "mkdir" | "writeFile" | "unlink">;
type Writer = {
  append(chunk: Uint8Array): Promise<void>;
  commit(): Promise<void>;
  abort(): Promise<void>;
};
type OpenWriter = (folder: string, server: string, filename: string) => Promise<Writer>;
const CHUNK_SIZE = 256 * 1024;
class DownloadHttpError extends Error {
  constructor(readonly status: number) { super(); }
}

const nativeWriter: OpenWriter = async (folder, server, filename) => {
  const { DownloadFiles } = await import("kanso-native");
  return DownloadFiles.start(folder, server, filename);
};

export interface DownloadsDeps {
  servers?: ServersStore;
  fs?: Fs;
  openWriter?: OpenWriter;
  fetch?: typeof fetch;
  /** The folder downloads go under; `null` where the app has no data directory. */
  root?: string | null;
}

const INDEX_KEY = "downloads";
const COVERS_KEY = "download-covers";
/** Size of a saved cover: enough for the full-screen player. */
export const SAVED_COVER_SIZE = 600;

export const downloadKey = (serverId: string, songId: string) => `${serverId}:${songId}`;

/** What a file of `format` ends in: the song's own suffix for the original file. */
function extension(song: Song, format: StreamFormat) {
  if (format !== "raw") return format === "aac" ? "m4a" : format;
  return (song.suffix || "mp3").replace(/[^a-z0-9]/gi, "").toLowerCase() || "mp3";
}

/** A `file:` URL `AudioPlayer` reads, from an absolute path (Windows' too). */
export function fileUrl(path: string) {
  const forward = path.replace(/\\/g, "/");
  return encodeURI(forward.startsWith("/") ? `file://${forward}` : `file:///${forward}`);
}

const safe = (part: string) => part.replace(/[^a-zA-Z0-9._-]/g, "_");

export function createDownloads(deps: DownloadsDeps = {}) {
  const servers = deps.servers ?? useServers();
  const fs = deps.fs ?? nodeFs;
  const openWriter = deps.openWriter ?? nativeWriter;
  const http = deps.fetch ?? ((input, init) => fetch(input, init));
  /** The app's own folder, used until the user picks another (`downloadDir`). */
  const defaultRoot = deps.root === undefined ? (process.dataDir ? `${process.dataDir}/downloads` : null) : deps.root;
  /**
   * Where new downloads go. Songs downloaded before a change stay where they are: the index keeps
   * each file's own path.
   */
  const folder = () => (defaultRoot ? downloadDir().trim() || defaultRoot : null);

  const entries = signal<Record<string, DownloadEntry>>({});
  const jobs = signal<Record<string, DownloadJob>>({});
  /** Covers saved beside downloaded songs, by `downloadKey(serverId, coverArt)`: their paths. */
  const covers = signal<Record<string, string>>({});
  const pendingCovers = new Set<string>();
  const transfers = new Map<string, { controller: AbortController; publishing: boolean }>();
  let active = 0;
  let finishedBatch = 0;

  async function init() {
    const saved = await readSetting<Record<string, DownloadEntry>>(INDEX_KEY, {});
    entries.set(saved && typeof saved === "object" ? saved : {});
    const savedCovers = await readSetting<Record<string, string>>(COVERS_KEY, {});
    covers.set(savedCovers && typeof savedCovers === "object" ? savedCovers : {});
  }

  const save = () => writeSetting(INDEX_KEY, entries());
  const saveCovers = () => writeSetting(COVERS_KEY, covers());

  /** Saves the song's cover beside it once, so it shows offline. Best effort. */
  async function saveCover(serverId: string, coverArt: string | undefined) {
    const client = servers.client();
    if (!coverArt || !client || servers.activeId() !== serverId) return;
    const key = downloadKey(serverId, coverArt);
    if (covers()[key] || pendingCovers.has(key)) return;
    const dir = `${folder()}/${safe(serverId)}/covers`;
    const path = `${dir}/${safe(coverArt)}.img`;
    pendingCovers.add(key);
    try {
      const response = await http(client.coverUrl(coverArt, SAVED_COVER_SIZE));
      if (!response.ok) return;
      const bytes = new Uint8Array(await response.arrayBuffer());
      if (!bytes.length) return;
      await fs.mkdir(dir, { recursive: true });
      await fs.writeFile(path, bytes);
      covers.update((all) => ({ ...all, [key]: path }));
      await saveCovers();
    } catch {
      // The song plays without it; the cover comes from the server when online.
    } finally {
      pendingCovers.delete(key);
    }
  }

  async function removeFile(path: string): Promise<boolean> {
    try {
      await fs.unlink(path);
      return true;
    } catch (error) {
      return (error as { code?: string })?.code === "ENOENT";
    }
  }

  /** Deletes covers no downloaded song of their server uses any more. */
  async function pruneCovers() {
    const used = new Set(
      Object.values(entries())
        .filter((entry) => entry.song.coverArt)
        .map((entry) => downloadKey(entry.serverId, entry.song.coverArt!)),
    );
    const removed: string[] = [];
    for (const [key, path] of Object.entries(covers())) {
      if (!used.has(key) && await removeFile(path)) removed.push(key);
    }
    if (!removed.length) return;
    covers.update((all) => {
      const next = { ...all };
      for (const key of removed) delete next[key];
      return next;
    });
    await saveCovers();
  }

  function setJob(key: string, job: DownloadJob | undefined) {
    jobs.update((all) => {
      const next = { ...all };
      if (job) next[key] = job;
      else delete next[key];
      return next;
    });
  }

  function status(song: Pick<Song, "id">, serverId = servers.activeId()): DownloadStatus | null {
    if (!serverId) return null;
    const key = downloadKey(serverId, song.id);
    const entry = entries()[key];
    if (entry) return { state: "done", entry };
    const job = jobs()[key];
    return job ? { state: job.state, job } : null;
  }

  function download(songs: Song[]) {
    const serverId = servers.activeId();
    if (!folder() || !serverId) return;
    const additions: Record<string, DownloadJob> = {};
    let added = 0;
    for (const song of songs) {
      const key = downloadKey(serverId, song.id);
      const current = additions[key] ?? jobs()[key];
      if (entries()[key] || (current && current.state !== "error")) continue;
      additions[key] = { key, serverId, song, state: "queued" };
      added += 1;
    }
    if (added) {
      jobs.update((all) => ({ ...all, ...additions }));
      toast(t("download.started", { count: added }), undefined, "success");
    } else if (songs.length) toast(t("download.alreadyDownloaded"));
    pump();
  }

  function pump() {
    while (active < downloadConcurrency()) {
      const next = Object.values(jobs()).find((job) => job.state === "queued" && !transfers.has(job.key));
      if (!next) break;
      active += 1;
      void run(next).finally(() => {
        active -= 1;
        pump();
        if (active === 0 && !Object.values(jobs()).some((job) => job.state === "queued") && finishedBatch) {
          toast(t("download.finished", { count: finishedBatch }), undefined, "success");
          finishedBatch = 0;
        }
      });
    }
  }

  async function run(job: DownloadJob) {
    const client = servers.client();
    if (!client || servers.activeId() !== job.serverId) {
      setJob(job.key, { ...job, state: "error", error: t("download.failed") });
      return;
    }
    const controller = new AbortController();
    const transfer = { controller, publishing: false };
    transfers.set(job.key, transfer);
    setJob(job.key, { ...job, state: "downloading" });
    const format = downloadFormat();
    const root = folder()!;
    const server = safe(job.serverId);
    const dir = `${root}/${server}`;
    const filename = `${safe(job.song.id)}.${extension(job.song, format)}`;
    const path = `${dir}/${filename}`;
    const signal = controller.signal;
    let writer: Writer | undefined;
    let reader: ReadableStreamDefaultReader<Uint8Array> | undefined;
    let readAll = false;
    const stopReading = () => { void reader?.cancel().catch(() => {}); };
    signal.addEventListener("abort", stopReading);
    try {
      const response = await http(client.downloadUrl(job.song.id, { format, maxBitRate: downloadBitRate() }), { signal });
      reader = response.body?.getReader();
      if (!response.ok) throw new DownloadHttpError(response.status);
      signal.throwIfAborted();
      await fs.mkdir(dir, { recursive: true });
      signal.throwIfAborted();
      writer = await openWriter(root, server, filename);
      let size = 0;
      while (reader) {
        signal.throwIfAborted();
        const chunk = await reader.read();
        if (chunk.done) break;
        for (let offset = 0; offset < chunk.value.length; offset += CHUNK_SIZE) {
          signal.throwIfAborted();
          const bytes = chunk.value.subarray(offset, offset + CHUNK_SIZE);
          await writer.append(bytes);
          size += bytes.length;
        }
      }
      readAll = true;
      if (size === 0) throw new Error("empty download");
      signal.throwIfAborted();
      // Cancellation ends at the commit point. Once rename starts, the file belongs to the index.
      transfer.publishing = true;
      await writer.commit();
      writer = undefined;
      entries.update((all) => ({
        ...all,
        [job.key]: {
          key: job.key,
          serverId: job.serverId,
          songId: job.song.id,
          path,
          size,
          format,
          song: job.song,
          downloadedAt: Date.now(),
        },
      }));
      setJob(job.key, undefined);
      finishedBatch += 1;
      await save();
      await saveCover(job.serverId, job.song.coverArt);
    } catch (error) {
      if (signal.aborted || !jobs()[job.key]) return;
      const message = error instanceof DownloadHttpError ? `HTTP ${error.status}` : t("download.failed");
      setJob(job.key, { ...job, state: "error", error: message });
    } finally {
      signal.removeEventListener("abort", stopReading);
      if (reader) {
        if (!readAll) void reader.cancel().catch(() => {});
        reader.releaseLock();
      }
      await writer?.abort().catch(() => {});
      transfers.delete(job.key);
    }
  }

  function cancel(songs: Pick<Song, "id">[]) {
    const serverId = servers.activeId();
    if (!serverId) return;
    for (const song of songs) {
      const key = downloadKey(serverId, song.id);
      const transfer = transfers.get(key);
      if (transfer?.publishing) continue;
      transfer?.controller.abort();
      setJob(key, undefined);
    }
  }

  async function remove(songs: Pick<Song, "id">[], serverId = servers.activeId()) {
    if (!serverId) return;
    const doomed = songs.map((song) => entries()[downloadKey(serverId, song.id)]).filter(Boolean);
    const removed: DownloadEntry[] = [];
    for (const entry of doomed) {
      if (await removeFile(entry.path)) removed.push(entry);
    }
    if (removed.length) {
      entries.update((all) => {
        const next = { ...all };
        for (const entry of removed) {
          if (next[entry.key] === entry) delete next[entry.key];
        }
        return next;
      });
      await save();
      await pruneCovers();
    }
    if (removed.length < doomed.length) toast(t("download.deleteFailed"), undefined, "error");
  }

  /** The player's source for a downloaded song: a `file:` URL, or `null`. */
  function localPathFor(serverId: string, songId: string) {
    const entry = entries()[downloadKey(serverId, songId)];
    return entry ? fileUrl(entry.path) : null;
  }

  function localCoverPathFor(coverArt: string | undefined, serverId = servers.activeId()) {
    if (!coverArt || !serverId) return null;
    return covers()[downloadKey(serverId, coverArt)] ?? null;
  }

  /** A saved cover of the active server as a `file:` URL, or `null`. */
  function localCoverFor(coverArt: string | undefined, serverId = servers.activeId()) {
    const path = localCoverPathFor(coverArt, serverId);
    return path ? fileUrl(path) : null;
  }

  return {
    available: () => Boolean(defaultRoot),
    /** Where new downloads go. */
    folder,
    /** The app's own folder, where downloads go without a picked one. */
    defaultFolder: () => defaultRoot,
    /** Bytes of the downloaded songs. */
    usedBytes: () => Object.values(entries()).reduce((sum, entry) => sum + (entry.size || 0), 0),
    init,
    entries: () => Object.values(entries()).sort((a, b) => b.downloadedAt - a.downloadedAt),
    jobs: () => Object.values(jobs()),
    status,
    download,
    cancel,
    remove,
    retry: (songs: Song[]) => download(songs),
    localPathFor,
    localCoverFor,
    localCoverPathFor,
  };
}

export type DownloadsStore = ReturnType<typeof createDownloads>;

let shared: DownloadsStore | undefined;

export function useDownloads(): DownloadsStore {
  shared ??= createDownloads();
  return shared;
}
