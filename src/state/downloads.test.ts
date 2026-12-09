import { expect, test } from "nsh/test";
import type { Song } from "../lib/types";
import { createDownloads, fileUrl } from "./downloads";
import { createServersStore } from "./servers";
import { downloadDir } from "./settings";

globalThis.fetch = (async () =>
  new Response(JSON.stringify({ "subsonic-response": { status: "ok" } }))) as typeof fetch;

const song = (id: string, suffix = "flac") => ({ id, title: id, suffix }) as Song;

async function setup(failing = new Set<string>()) {
  const servers = createServersStore();
  await servers.init();
  await servers.addServer({ name: "", url: "music.test", username: "me", password: "pw", savePassword: false });
  const files = new Map<string, number>();
  const requested: string[] = [];
  const downloads = createDownloads({
    servers,
    root: "C:/data/downloads",
    fs: {
      mkdir: async () => undefined,
      writeFile: async (path: any, data: any) => void files.set(String(path), (data as Uint8Array).length),
      unlink: async (path: any) => void files.delete(String(path)),
    } as any,
    fetch: (async (input: any) => {
      const url = String(input);
      requested.push(url);
      const id = new URL(url).searchParams.get("id")!;
      return new Response(failing.has(id) ? "nope" : new Uint8Array([1, 2, 3]), { status: failing.has(id) ? 500 : 200 });
    }) as typeof fetch,
  });
  await downloads.init();
  return { servers, downloads, files, requested };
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

test("a failed download can be retried, a queued one cancelled", async () => {
  const failing = new Set(["bad"]);
  const { downloads } = await setup(failing);
  downloads.download([song("bad")]);
  await settle();
  expect(downloads.status(song("bad"))?.state).toBe("error");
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

test("file URLs", () => {
  expect(fileUrl("/home/me/a b.mp3")).toBe("file:///home/me/a%20b.mp3");
  const bs = String.fromCharCode(92);
  expect(fileUrl(["C:", "Users", "me", "a.mp3"].join(bs))).toBe("file:///C:/Users/me/a.mp3");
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
