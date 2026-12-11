import { expect, test } from "nsh/test";
import { fetchNetease, parseYrc, type NeteaseFetch } from "./netease";

const YRC = [
  '{"t":0,"c":[{"tx":"作词: "},{"tx":"Ayase"}]}',
  "[4980,1110](4980,210,0)So (5190,840,0)mysterious(6030,60,0) ",
  "[630,2610](630,390,0)Couldn't (1020,240,0)beat (2460,600,0)media(3060,180,0) ",
].join("\n");

test("reads yrc word timings, skipping credits and the closing mark", () => {
  expect(parseYrc(YRC)).toEqual({
    synced: true,
    lines: [
      {
        start: 0.63,
        value: "Couldn't beat media",
        words: [
          { start: 0.63, text: "Couldn't " },
          { start: 1.02, text: "beat " },
          { start: 2.46, text: "media" },
        ],
      },
      { start: 4.98, value: "So mysterious", words: [{ start: 4.98, text: "So " }, { start: 5.19, text: "mysterious" }] },
    ],
  });
  expect(parseYrc('{"t":0,"c":[]}')).toBe(null);
});

const song = { id: "s1", title: "Idol", artist: "YOASOBI", duration: 213 };
const reply = (status: number, body: unknown = null) => ({ ok: status === 200, status, json: async () => body });
const results = {
  result: {
    songs: [
      { id: 1, name: "IDOL (MMA ver.)", duration: 285544, artists: [{ name: "YOASOBI" }] },
      { id: 2, name: "Idol", duration: 213000, artists: [{ name: "Cover Band" }] },
      { id: 3, name: "Idol", duration: 213233, artists: [{ name: "YOASOBI" }] },
    ],
  },
};

function fake(lyric: unknown) {
  const urls: string[] = [];
  const get: NeteaseFetch = async (url) => {
    urls.push(url);
    if (url.includes("/search/get?")) return reply(200, results);
    if (url.includes("/song/lyric/v1?")) return reply(200, lyric);
    return reply(404);
  };
  return { get, urls };
}

test("picks the result with the same title, length and artist, and prefers its word timings", async () => {
  const netease = fake({ lrc: { lyric: "[00:00.50]Line" }, yrc: { lyric: YRC } });
  const lyrics = await fetchNetease(song, netease.get);
  expect(lyrics?.lines[0].words?.length).toBe(3);
  expect(netease.urls[1]).toBe("https://music.163.com/api/song/lyric/v1?id=3&lv=1&yv=1");
});

test("falls back to the LRC without its credit lines", async () => {
  const netease = fake({ lrc: { lyric: "[00:00.00] 作词 : Ayase\n[00:01.00]Hello" } });
  expect(await fetchNetease(song, netease.get)).toEqual({ synced: true, lines: [{ start: 1, value: "Hello" }] });
});

test("no match is null, a failed request throws", async () => {
  expect(await fetchNetease({ ...song, title: "Something else" }, fake({}).get)).toBe(null);
  await expect(fetchNetease(song, async () => reply(503))).rejects.toThrow("503");
});
