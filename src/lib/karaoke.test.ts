import { expect, test } from "nsh/test";
import { karaokeWords, lyricsDisplay } from "./karaoke";

const words = { start: 1, value: "a b", words: [{ start: 1, text: "a " }, { start: 1.8, text: "b" }] };
const wordTimed = { synced: true, lines: [words, { start: 2, value: "cc dd" }] };
const lineTimed = { synced: true, lines: [{ start: 1, value: "a b" }, { start: 2, value: "cc dd" }] };
const plain = { synced: false, lines: [{ value: "a b" }, { value: "cc dd" }] };

test("karaoke lights words only with the source's word timings", () => {
  expect(lyricsDisplay(wordTimed, "karaoke")).toBe("karaoke");
  // Line timestamps only: the sung line is lit as a whole, no word timing is guessed.
  expect(lyricsDisplay(lineTimed, "karaoke")).toBe("line");
  // Unsynced: plain text.
  expect(lyricsDisplay(plain, "karaoke")).toBe("static");
});

test("line lights lines only with line timestamps", () => {
  expect(lyricsDisplay(wordTimed, "line")).toBe("line");
  expect(lyricsDisplay(lineTimed, "line")).toBe("line");
  expect(lyricsDisplay(plain, "line")).toBe("static");
  // Marked synced but without a single timestamp.
  expect(lyricsDisplay({ synced: true, lines: [{ value: "a" }] }, "line")).toBe("static");
});

test("static stays static, and no lyrics show as static", () => {
  expect(lyricsDisplay(wordTimed, "static")).toBe("static");
  expect(lyricsDisplay(lineTimed, "static")).toBe("static");
  expect(lyricsDisplay(plain, "static")).toBe("static");
  expect(lyricsDisplay(null, "karaoke")).toBe("static");
});

test("lights only the source's word timings, never guessed ones", () => {
  expect(karaokeWords(wordTimed.lines, 0)).toBe(words.words);
  // A line without word timings in otherwise word-timed lyrics is lit as a whole.
  expect(karaokeWords(wordTimed.lines, 1)).toBe(undefined);
  expect(karaokeWords(lineTimed.lines, 0)).toBe(undefined);
  expect(karaokeWords([{ start: 1, value: "a", words: [] }], 0)).toBe(undefined);
  expect(karaokeWords(wordTimed.lines, 5)).toBe(undefined);
});
