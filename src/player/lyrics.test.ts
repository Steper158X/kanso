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
