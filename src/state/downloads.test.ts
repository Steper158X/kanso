import { expect, test } from "nsh/test";
import type { Song } from "../lib/types";
import { createDownloads, fileUrl } from "./downloads";
import { createServersStore } from "./servers";
import { downloadDir } from "./settings";

globalThis.fetch = (async () =>
  new Response(JSON.stringify({ "subsonic-response": { status: "ok" } }))) as typeof fetch;

const song = (id: string, suffix = "flac") => ({ id, title: id, suffix }) as Song;

async function setup(failing = new Set<string>(), transfer?: typeof fetch) {
  const servers = createServersStore();
  await servers.init();
  await servers.addServer({ name: "", url: "music.test", username: "me", password: "pw", savePassword: false });
  const files = new Map<string, Uint8Array>();
  const temporary = new Set<string>();
  const locked = new Set<string>();
  const requested: string[] = [];
  const downloads = createDownloads({
    servers,
    root: "C:/data/downloads",
    fs: {
      mkdir: async () => undefined,
      writeFile: async (path, data) => void files.set(path, typeof data === "string" ? new TextEncoder().encode(data) : data),
      unlink: async (path) => {
        if (locked.has(path)) throw { code: "EACCES" };
        if (!files.delete(path)) throw { code: "ENOENT" };
      },
    },
    openWriter: async (folder, server, filename) => {
      const path = `${folder}/${server}/${filename}`;
      const chunks: Uint8Array[] = [];
      temporary.add(path);
      return {
        append: async (chunk) => {
          if (chunk.length > 256 * 1024) throw new Error("oversized write");
          chunks.push(chunk.slice());
        },
        commit: async () => {
          const payload = new Uint8Array(chunks.reduce((size, chunk) => size + chunk.length, 0));
          let offset = 0;
          for (const chunk of chunks) {
            payload.set(chunk, offset);
            offset += chunk.length;
          }
          files.set(path, payload);
          temporary.delete(path);
        },
        abort: async () => { temporary.delete(path); },
      };
    },
    fetch: transfer ?? (async (input: any) => {
      const url = String(input);
      requested.push(url);
      const id = new URL(url).searchParams.get("id")!;
      return new Response(failing.has(id) ? "nope" : new Uint8Array([1, 2, 3]), { status: failing.has(id) ? 500 : 200 });
    }) as typeof fetch,
  });
  await downloads.init();
  return { servers, downloads, files, temporary, requested, locked };
}

const settle = async () => {
  for (let i = 0; i < 20; i++) await new Promise((resolve) => setTimeout(resolve, 0));
};

test("downloads the original files and plays them from disk", async () => {
  const { servers, downloads, files, requested } = await setup();
  downloads.download([song("a"), song("b", "mp3")]);
  expect(downloads.status(song("a"))?.state).toBe("downloading");
  await settle();
  expect(downloads.status(song("a"))?.state).toBe("done");
  expect(requested[0]).toContain("/rest/download");
  const serverId = servers.activeId()!;
  expect([...files.keys()].sort()).toEqual([
    `C:/data/downloads/${serverId}/a.flac`,
    `C:/data/downloads/${serverId}/b.mp3`,
  ]);
  expect(downloads.localPathFor(serverId, "a")).toBe(`file:///C:/data/downloads/${serverId}/a.flac`);

  // The index survives a restart.
  const again = createDownloads({ servers, root: "C:/data/downloads" });
  await again.init();
  expect(again.entries().length).toBe(2);

  await downloads.remove([song("a")]);
  expect(files.size).toBe(1);
  expect(downloads.localPathFor(serverId, "a")).toBeNull();
});

test("a batch skips repeated songs and songs already in progress or on disk", async () => {
  const { downloads, requested } = await setup();
  downloads.download([song("a"), song("a"), song("b")]);
  downloads.download([song("b"), song("c")]);
  await settle();
  downloads.download([song("a"), song("c")]);
  await settle();
  expect(requested.map((url) => new URL(url).searchParams.get("id"))).toEqual(["a", "b", "c"]);
});

test("removal keeps locked songs and their covers but forgets missing files", async () => {
  const { downloads, files, locked, servers } = await setup();
  const songs = [{ ...song("a"), coverArt: "al1" }, song("b"), song("c")];
  downloads.download(songs);
  await settle();
  const root = `C:/data/downloads/${servers.activeId()}`;
  locked.add(`${root}/a.flac`);
  files.delete(`${root}/b.flac`);
  await downloads.remove(songs);
  expect(downloads.status(song("a"))?.state).toBe("done");
  expect(downloads.status(song("b"))).toBeNull();
  expect(downloads.status(song("c"))).toBeNull();
  expect(files.has(`${root}/covers/al1.img`)).toBe(true);
  locked.clear();
  await downloads.remove([song("a")]);
  expect(files.size).toBe(0);
});

test("a locked cover remains indexed until the next successful cleanup", async () => {
  const { downloads, files, locked, servers } = await setup();
  const path = `C:/data/downloads/${servers.activeId()}/covers/al1.img`;
  downloads.download([{ ...song("a"), coverArt: "al1" }, song("b")]);
  await settle();
  locked.add(path);
  await downloads.remove([song("a")]);
  expect(downloads.localCoverFor("al1")).toBe(fileUrl(path));
  locked.clear();
  await downloads.remove([song("b")]);
  expect(downloads.localCoverFor("al1")).toBeNull();
  expect(files.size).toBe(0);
});

test("a failed download can be retried, a queued one cancelled", async () => {
  const failing = new Set(["bad"]);
  const { downloads } = await setup(failing);
  downloads.download([song("bad")]);
  await settle();
  const failed = downloads.status(song("bad"));
  expect(failed?.state === "error" && failed.job.error).toBe("HTTP 500");
  failing.clear();
  downloads.retry([song("bad")]);
  await settle();
  expect(downloads.status(song("bad"))?.state).toBe("done");

  downloads.download([song("x1"), song("x2"), song("x3"), song("x4")]);
  downloads.cancel([song("x4")]);
  await settle();
  expect(downloads.status(song("x4"))).toBeNull();
  expect(downloads.status(song("x3"))?.state).toBe("done");
});

test("streams a track over 8 MiB with its bytes unchanged and publishes it only at EOF", async () => {
  const size = 9 * 1024 * 1024 + 3;
  const expected = Uint8Array.from({ length: size }, (_, index) => (index * 11) % 251);
  let stream: ReadableStreamDefaultController<Uint8Array>;
  const response = new Response(new ReadableStream<Uint8Array>({ start: (controller) => { stream = controller; } }));
  const { downloads, files, temporary } = await setup(undefined, async () => response);
  downloads.download([song("large")]);
  stream!.enqueue(expected.subarray(0, 300_000));
  await settle();
  expect(temporary.size).toBe(1);
  expect(files.size).toBe(0);
  for (let offset = 300_000; offset < size; offset += 300_000) stream!.enqueue(expected.subarray(offset, offset + 300_000));
  stream!.close();
  await settle();
  const status = downloads.status(song("large"));
  expect(status?.state).toBe("done");
  if (status?.state !== "done") throw new Error("track was not published");
  const actual = files.get(status.entry.path)!;
  expect(status.entry.size).toBe(size);
  expect(actual.length).toBe(size);
  expect(actual.every((byte, index) => byte === expected[index])).toBe(true);
  expect(temporary.size).toBe(0);
});

test("aborting a pending read removes the partial transfer and lets the same song retry; an empty body fails", async () => {
  let cancelled = false;
  const response = new Response(new ReadableStream<Uint8Array>({
    start: (controller) => controller.enqueue(new Uint8Array([42])),
    cancel: () => { cancelled = true; },
  }));
  let calls = 0;
  const { downloads, files, temporary } = await setup(undefined, async () => calls++ ? new Response(null) : response);
  downloads.download([song("abort")]);
  await settle();
  expect(temporary.size).toBe(1);
  downloads.cancel([song("abort")]);
  await settle();
  expect(cancelled).toBe(true);
  expect(temporary.size).toBe(0);
  expect(files.size).toBe(0);
  expect(downloads.status(song("abort"))).toBeNull();
  downloads.retry([song("abort")]);
  await settle();
  expect(downloads.status(song("abort"))?.state).toBe("error");
  expect(temporary.size).toBe(0);
  expect(files.size).toBe(0);
});

test("transfer failure discards partial bytes without exposing credentials", async () => {
  let stream: ReadableStreamDefaultController<Uint8Array>;
  const response = new Response(new ReadableStream<Uint8Array>({ start: (controller) => { stream = controller; } }));
  const { downloads, files, temporary } = await setup(undefined, async () => response);
  downloads.download([song("broken")]);
  stream!.enqueue(new Uint8Array([42]));
  await settle();
  expect(temporary.size).toBe(1);
  stream!.error(new Error("https://music.test/rest/download?p=SECRET"));
  await settle();
  const result = downloads.status(song("broken"));
  expect(result?.state).toBe("error");
  if (result?.state !== "error") throw new Error("failure was not shown");
  expect(result.job.error?.includes("SECRET")).toBe(false);
  expect(temporary.size).toBe(0);
  expect(files.size).toBe(0);
});

test("file URLs", () => {
  expect(fileUrl("/home/me/a b.mp3")).toBe("file:///home/me/a%20b.mp3");
  const bs = String.fromCharCode(92);
  expect(fileUrl(["C:", "Users", "me", "a.mp3"].join(bs))).toBe("file:///C:/Users/me/a.mp3");
});

test("concurrent songs share a pending cover and a later song can retry a failed cover", async () => {
  let requests = 0;
  let release!: () => void;
  const pending = new Promise<void>((resolve) => { release = resolve; });
  const { downloads } = await setup(undefined, (async (input) => {
    if (String(input).includes("/rest/getCoverArt")) {
      requests++;
      await pending;
      if (requests === 1) return new Response(null, { status: 500 });
    }
    return new Response(new Uint8Array([1]));
  }) as typeof fetch);
  const track = (id: string) => ({ ...song(id), coverArt: "shared" });
  downloads.download([track("a"), track("b")]);
  await settle();
  release();
  await settle();
  expect(requests).toBe(1);
  expect(downloads.localCoverFor("shared")).toBeNull();
  downloads.download([track("c")]);
  await settle();
  expect(requests).toBe(2);
  expect(downloads.localCoverFor("shared")).not.toBeNull();
});

test("saves each cover once beside its songs and drops it with the last one", async () => {
  const { servers, downloads, files, requested } = await setup();
  const withCover = (id: string) => ({ ...song(id), coverArt: "al1" }) as Song;
  downloads.download([withCover("a"), withCover("b")]);
  await settle();
  const serverId = servers.activeId()!;
  const coverPath = `C:/data/downloads/${serverId}/covers/al1.img`;
  expect(files.has(coverPath)).toBe(true);
  expect(requested.filter((url) => url.includes("/rest/getCoverArt")).length).toBe(1);
  expect(downloads.localCoverFor("al1")).toBe(`file:///${coverPath}`);
  expect(downloads.localCoverFor("other")).toBeNull();

  await downloads.remove([withCover("a")]);
  expect(files.has(coverPath)).toBe(true);
  await downloads.remove([withCover("b")]);
  expect(files.has(coverPath)).toBe(false);
  expect(downloads.localCoverFor("al1")).toBeNull();
});

test("new downloads go to the picked folder; earlier ones stay where they are", async () => {
  const { servers, downloads, files } = await setup();
  const serverId = servers.activeId()!;
  const before = downloads.usedBytes();
  downloads.download([song("a")]);
  await settle();
  downloadDir.set("D:/Music/Kanso", false);
  try {
    expect(downloads.folder()).toBe("D:/Music/Kanso");
    downloads.download([song("b")]);
    await settle();
    expect([...files.keys()].sort()).toEqual([`C:/data/downloads/${serverId}/a.flac`, `D:/Music/Kanso/${serverId}/b.flac`]);
    expect(downloads.localPathFor(serverId, "a")).toBe(`file:///C:/data/downloads/${serverId}/a.flac`);
    expect(downloads.usedBytes() - before).toBe(6);
  } finally {
    downloadDir.set("", false);
  }
  expect(downloads.folder()).toBe("C:/data/downloads");
  expect(downloads.defaultFolder()).toBe("C:/data/downloads");
});
