import { expect, test } from "nsh/test";
import { activeLine, loadLyrics } from "./lyrics";

test("finds the sung line", () => {
  const lines = [{ start: 1, value: "a" }, { start: 5, value: "b" }, { start: 9, value: "c" }];
  expect(activeLine(lines, 0)).toBe(-1);
  expect(activeLine(lines, 5)).toBe(1);
  expect(activeLine(lines, 100)).toBe(2);
  expect(activeLine(lines, 8.9)).toBe(1);
  expect(activeLine(lines, 9)).toBe(2);
  expect(activeLine([], 3)).toBe(-1);
  // Lines past the first one without a time never count.
  expect(activeLine([...lines, { value: "d" }], 100)).toBe(2);
});

test("falls back to legacy lyrics and caches", async () => {
  let calls = 0;
  const client = {
    baseUrl: "https://music.test",
    getLyricsBySongId: async () => {
      calls += 1;
      return null;
    },
    getLyrics: async () => ({ synced: false, lines: [{ value: "hello" }] }),
  };
  const song = { id: "s1", title: "Song" };
  expect((await loadLyrics(client, song))?.lines[0].value).toBe("hello");
  await loadLyrics(client, song);
  expect(calls).toBe(1);
});

test("online lyrics replace the server's only when they are richer", async () => {
  const words = { synced: true, lines: [{ start: 1, value: "hi", words: [{ start: 1, text: "hi" }] }] };
  const synced = { synced: true, lines: [{ start: 1, value: "hi" }] };
  const server = (lyrics: typeof synced | null) => ({
    baseUrl: "https://online.test",
    getLyricsBySongId: async () => lyrics,
    getLyrics: async () => null,
  });
  let asked = 0;
  const online = async () => {
    asked += 1;
    return words;
  };
  const provider = (find: () => Promise<typeof synced | null>) => [{ id: "test", find }];
  expect(await loadLyrics(server(synced), { id: "a", title: "A" }, provider(online))).toBe(words);
  expect(await loadLyrics(server(null), { id: "b", title: "B" }, provider(async () => synced))).toBe(synced);
  expect(await loadLyrics(server(synced), { id: "c", title: "C" }, provider(async () => synced))).toBe(synced);
  // Off, the server's lyrics are used and nothing is looked up.
  expect(await loadLyrics(server(synced), { id: "a", title: "A" })).toBe(synced);
  expect(asked).toBe(1);
});

test("a failed online lookup keeps the server's lyrics and is tried again", async () => {
  const client = { baseUrl: "https://retry.test", getLyricsBySongId: async () => null, getLyrics: async () => null };
  const song = { id: "s1", title: "Song" };
  let calls = 0;
  const failing = async () => {
    calls += 1;
    throw new Error("offline");
  };
  const providers = [{ id: "down", find: failing }];
  expect(await loadLyrics(client, song, providers)).toBe(null);
  expect(await loadLyrics(client, song, providers)).toBe(null);
  expect(calls).toBe(2);
});

test("providers are asked in order until one has word timings", async () => {
  const client = { baseUrl: "https://order.test", getLyricsBySongId: async () => null, getLyrics: async () => null };
  const synced = { synced: true, lines: [{ start: 1, value: "line" }] };
  const words = { synced: true, lines: [{ start: 1, value: "w", words: [{ start: 1, text: "w" }] }] };
  const asked: string[] = [];
  const provider = (id: string, lyrics: typeof synced) => ({
    id,
    find: async () => {
      asked.push(id);
      return lyrics;
    },
  });
  const song = { id: "s1", title: "Song" };
  expect(await loadLyrics(client, song, [provider("first", synced), provider("second", words), provider("third", synced)])).toBe(words);
  expect(asked).toEqual(["first", "second"]);
});
