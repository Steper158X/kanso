import { expect, test } from "nsh/test";
import { fetchLrclib, type LrclibFetch } from "./lrclib";

const song = { id: "s1", title: "Idol", artist: "YOASOBI", album: "Idol", duration: 213 };
const reply = (status: number, body: unknown = null) => ({ ok: status === 200, status, json: async () => body });

function fake(routes: Record<string, ReturnType<typeof reply>>) {
  const urls: string[] = [];
  const headers: unknown[] = [];
  const get: LrclibFetch = async (url, init) => {
    urls.push(url);
    headers.push(init.headers);
    const route = Object.keys(routes).find((prefix) => url.startsWith(prefix));
    return route ? routes[route] : reply(404);
  };
  return { get, urls, headers };
}

test("asks for the exact track and names the app", async () => {
  const lrclib = fake({
    "https://lrclib.net/api/get?": reply(200, { syncedLyrics: "[00:01.00]Hello", plainLyrics: "Hello" }),
  });
  expect(await fetchLrclib(song, lrclib.get)).toEqual({ synced: true, lines: [{ start: 1, value: "Hello" }] });
  expect(lrclib.urls).toEqual([
    "https://lrclib.net/api/get?track_name=Idol&artist_name=YOASOBI&album_name=Idol&duration=213",
  ]);
  expect(JSON.stringify(lrclib.headers[0])).toContain("Lrclib-Client");
});

test("word timings win over the record's LRC", async () => {
  const lyricsfile = "lines:\n- text: Hi you\n  start_ms: 1000\n  words:\n  - text: 'Hi '\n    start_ms: 1000\n  - text: you\n    start_ms: 1500\n";
  const lrclib = fake({
    "https://lrclib.net/api/get?": reply(200, { hasWordSync: true, lyricsfile, syncedLyrics: "[00:01.00]Hi you" }),
  });
  const lyrics = await fetchLrclib(song, lrclib.get);
  expect(lyrics?.lines[0].words?.map((word) => word.start)).toEqual([1, 1.5]);
});

test("without an exact match, takes the closest search result, word timings first", async () => {
  const lrclib = fake({
    "https://lrclib.net/api/search?": reply(200, [
      { duration: 250, hasWordSync: true, lyricsfile: "lines:\n- text: Wrong length\n  start_ms: 0\n  words:\n  - text: x\n    start_ms: 0\n", syncedLyrics: "[00:00.00]x" },
      { duration: 214, plainLyrics: "Plain" },
      { duration: 212, syncedLyrics: "[00:02.00]Synced", plainLyrics: "Synced" },
    ]),
  });
  expect(await fetchLrclib(song, lrclib.get)).toEqual({ synced: true, lines: [{ start: 2, value: "Synced" }] });
  expect(lrclib.urls[1]).toBe("https://lrclib.net/api/search?track_name=Idol&artist_name=YOASOBI");
});

test("no lyrics is null, a failed request throws", async () => {
  expect(await fetchLrclib(song, fake({ "https://lrclib.net/api/search?": reply(200, []) }).get)).toBe(null);
  expect(await fetchLrclib(song, fake({ "https://lrclib.net/api/get?": reply(200, { instrumental: true }) }).get)).toBe(null);
  await expect(fetchLrclib(song, fake({ "https://lrclib.net/api/get?": reply(429) }).get)).rejects.toThrow("429");
  // Nothing to look up without an artist.
  expect(await fetchLrclib({ id: "s2", title: "Idol" }, fake({}).get)).toBe(null);
});
