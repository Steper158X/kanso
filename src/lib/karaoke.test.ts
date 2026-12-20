import { expect, test } from "nsh/test";
import { estimateWords, karaokePieces, karaokeWords } from "./karaoke";

test("cuts spaced words whole and Japanese, Chinese and Thai text by character", () => {
  expect(karaokePieces("Hello big world")).toEqual(["Hello ", "big ", "world"]);
  expect(karaokePieces("君の名は")).toEqual(["君", "の", "名", "は"]);
  expect(karaokePieces("我爱你 baby")).toEqual(["我", "爱", "你 ", "baby"]);
  // Thai vowel and tone marks stay with the consonant before them.
  expect(karaokePieces("รักน้อง")).toEqual(["รั", "ก", "น้", "อ", "ง"]);
  // Korean is written with spaces, so it lights word by word.
  expect(karaokePieces("사랑해 너를")).toEqual(["사랑해 ", "너를"]);
  expect(karaokePieces("Hello big world").join("")).toBe("Hello big world");
});

test("spreads a line's time over its words by length", () => {
  expect(estimateWords({ start: 10, value: "ab cd" }, 11)).toEqual([
    { start: 10, text: "ab " },
    { start: 10.5, text: "cd" },
  ]);
  expect(estimateWords({ start: 0, value: "一二三四" }, 2)).toEqual([
    { start: 0, text: "一" },
    { start: 0.5, text: "二" },
    { start: 1, text: "三" },
    { start: 1.5, text: "四" },
  ]);
});

test("does not stretch a line over a long break, or guess without a start", () => {
  // Two characters take at most 0.6 s each, though the next line is a minute away.
  expect(estimateWords({ start: 5, value: "愛し" }, 65)).toEqual([
    { start: 5, text: "愛" },
    { start: 5.6, text: "し" },
  ]);
  // The last line has no next one, so it takes the capped time too.
  expect(estimateWords({ start: 5, value: "愛し" })?.[1].start).toBe(5.6);
  expect(estimateWords({ value: "plain" }, 3)).toBe(undefined);
  expect(estimateWords({ start: 1, value: "  " }, 3)).toBe(undefined);
});

test("prefers the source's word timings", () => {
  const timed = { start: 1, value: "a b", words: [{ start: 1, text: "a " }, { start: 1.8, text: "b" }] };
  const lines = [timed, { start: 2, value: "cc dd" }, { start: 4, value: "next" }];
  expect(karaokeWords(lines, 0)).toBe(timed.words);
  expect(karaokeWords(lines, 1)).toEqual([
    { start: 2, text: "cc " },
    { start: 2.5, text: "dd" },
  ]);
  expect(karaokeWords(lines, 5)).toBe(undefined);
});
