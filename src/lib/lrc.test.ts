import { expect, test } from "nsh/test";
import { parseLrc, parseLyricsfile, splitWords } from "./lrc";

test("parses LRC lines, repeated stamps, the offset and metadata", () => {
  const lyrics = parseLrc("[ar:Someone]\n[offset:500]\n[00:01.50]First\n[00:10.00][00:20.00]Chorus\n[00:15.00]\n");
  expect(lyrics).toEqual({
    synced: true,
    lines: [
      { start: 1, value: "First" },
      { start: 9.5, value: "Chorus" },
      { start: 19.5, value: "Chorus" },
    ],
  });
});

test("plain text without stamps stays plain", () => {
  expect(parseLrc("\nOne\n\n[Chorus]\nTwo\n")).toEqual({
    synced: false,
    lines: [{ value: "One" }, { value: "" }, { value: "[Chorus]" }, { value: "Two" }],
  });
  expect(parseLrc("  \n")).toBe(null);
});

test("reads Enhanced LRC word stamps", () => {
  const lyrics = parseLrc("[00:12.00]<00:12.00>Hello <00:12.50>big <00:13.25>world<00:14.00>");
  expect(lyrics?.lines[0]).toEqual({
    start: 12,
    value: "Hello big world",
    words: [
      { start: 12, text: "Hello " },
      { start: 12.5, text: "big " },
      { start: 13.25, text: "world" },
    ],
  });
  // Text before the first stamp starts with the line.
  expect(splitWords("Oh <00:02.00>yes", 1).words).toEqual([
    { start: 1, text: "Oh " },
    { start: 2, text: "yes" },
  ]);
  expect(splitWords("no stamps", 1)).toEqual({ value: "no stamps" });
});

const LYRICSFILE = `version: '1.0'
metadata:
  title: Idol
  duration_ms: 213000
lines:
- text: Couldn't beat her smile
  start_ms: 550
  end_ms: 3454
  words:
  - text: 'Couldn''t '
    start_ms: 550
  - text: 'beat '
    start_ms: 1123
  - text: "her\\u0020"
    start_ms: 1326
  - text: smile
    start_ms: 1430
- text: '"Untimed words" line'
  start_ms: 5000
  end_ms: 6000
plain: |-
  Couldn't beat her smile
`;

test("reads word timings from an LRCLIB Lyricsfile", () => {
  expect(parseLyricsfile(LYRICSFILE)).toEqual({
    synced: true,
    lines: [
      {
        start: 0.55,
        value: "Couldn't beat her smile",
        words: [
          { start: 0.55, text: "Couldn't " },
          { start: 1.123, text: "beat " },
          { start: 1.326, text: "her " },
          { start: 1.43, text: "smile" },
        ],
      },
      { start: 5, value: '"Untimed words" line' },
    ],
  });
});

test("a Lyricsfile in a form it does not read gives null, not wrong lyrics", () => {
  expect(parseLyricsfile("version: '1.0'\n")).toBe(null);
  expect(parseLyricsfile("lines:\n- text: >-\n    folded\n  start_ms: 1\n")).toBe(null);
  expect(parseLyricsfile("lines:\n- text: no time\n")).toBe(null);
});
