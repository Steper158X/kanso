import type { LyricLine, LyricWord, Lyrics } from "./types";

/** `mm:ss`, `mm:ss.xx` or `mm:ss:xx`, in seconds. */
function seconds(minutes: string, rest: string): number {
  return Number(minutes) * 60 + Number(rest.replace(":", "."));
}

const LINE_STAMP = /^\[(\d+):(\d+(?:[.:]\d+)?)\]/;
const WORD_STAMP = /<(\d+):(\d+(?:[.:]\d+)?)>/g;

/**
 * Splits Enhanced LRC word stamps (`<00:12.30>Hello <00:12.80>world`) out of a
 * line. Text before the first stamp starts with the line; a stamp with no text
 * after it only ends the word before it.
 */
export function splitWords(value: string, start: number): { value: string; words?: LyricWord[] } {
  const parts = value.split(WORD_STAMP);
  if (parts.length === 1) return { value };
  const words: LyricWord[] = [];
  if (parts[0].trim()) words.push({ start, text: parts[0].trimStart() });
  for (let index = 1; index < parts.length; index += 3) {
    const text = parts[index + 2];
    if (text) words.push({ start: seconds(parts[index], parts[index + 1]), text });
  }
  const joined = words.map((word) => word.text).join("");
  const trimmed = joined.trim();
  if (!trimmed) return { value: "" };
  // Leading and trailing spaces belong to no word worth lighting.
  words[0] = { ...words[0], text: words[0].text.trimStart() };
  const last = words.length - 1;
  words[last] = { ...words[last], text: words[last].text.trimEnd() };
  return { value: trimmed, words };
}

/**
 * Parses LRC text, Enhanced LRC word stamps included. Lines with several
 * stamps repeat at each; a positive `[offset:ms]` shows lines sooner. Returns
 * plain lyrics when no line has a stamp.
 */
export function parseLrc(text: string): Lyrics | null {
  let offset = 0;
  const timed: LyricLine[] = [];
  const plain: string[] = [];
  for (const raw of text.split(/\r?\n/)) {
    let rest = raw.trim();
    const offsetTag = /^\[offset:\s*([+-]?\d+)\s*\]$/i.exec(rest);
    if (offsetTag) {
      offset = Number(offsetTag[1]) / 1000;
      continue;
    }
    const starts: number[] = [];
    for (let stamp = LINE_STAMP.exec(rest); stamp; stamp = LINE_STAMP.exec(rest)) {
      starts.push(seconds(stamp[1], stamp[2]));
      rest = rest.slice(stamp[0].length);
    }
    if (starts.length) {
      for (const start of starts) timed.push({ start, value: rest.trim() });
    } else if (!/^\[[a-z]+:.*\]$/i.test(rest)) {
      plain.push(rest);
    }
  }

  if (!timed.length) {
    while (plain.length && !plain[0]) plain.shift();
    while (plain.length && !plain[plain.length - 1]) plain.pop();
    return plain.length ? { synced: false, lines: plain.map((value) => ({ value })) } : null;
  }

  const shift = (time: number) => Math.max(0, time - offset);
  const lines = timed
    .sort((a, b) => a.start! - b.start!)
    .map((line) => {
      const { value, words } = splitWords(line.value, line.start!);
      return words
        ? { start: shift(line.start!), value, words: words.map((word) => ({ ...word, start: shift(word.start) })) }
        : { start: shift(line.start!), value };
    })
    .filter((line) => line.value.length > 0);
  return lines.length ? { synced: true, lines } : null;
}

/** A YAML scalar as the Lyricsfile writers emit it: plain, `'single'` or `"double"` quoted. */
function scalar(raw: string): string {
  const value = raw.trim();
  if (value.startsWith("'") && value.endsWith("'") && value.length > 1) {
    return value.slice(1, -1).replace(/''/g, "'");
  }
  if (value.startsWith('"') && value.endsWith('"') && value.length > 1) return JSON.parse(value);
  return value;
}

/**
 * Reads the `lines` of an LRCLIB Lyricsfile (YAML): each line's `text` and
 * `start_ms`, and its `words` when it has them. Only the flat form LRCLIB
 * writes is understood; anything else (a multi-line scalar, a missing time)
 * returns null, so the caller can fall back to the LRC.
 */
export function parseLyricsfile(yaml: string): Lyrics | null {
  const rows = yaml.split(/\r?\n/);
  const begin = rows.findIndex((row) => /^lines:\s*$/.test(row));
  if (begin < 0) return null;

  type Item = { text?: string; start?: number };
  const lines: { line: Item; words: Item[] }[] = [];
  let lineIndent = -1;
  let current: Item | null = null;
  try {
    for (const row of rows.slice(begin + 1)) {
      if (!row.trim()) continue;
      const indent = row.length - row.trimStart().length;
      if (indent === 0 && !row.startsWith("-")) break;
      const item = /^(\s*)- (.*)$/.exec(row);
      let body = row.trim();
      if (item) {
        if (lineIndent < 0) lineIndent = item[1].length;
        current = {};
        if (item[1].length === lineIndent) lines.push({ line: current, words: [] });
        else if (lines.length) lines[lines.length - 1].words.push(current);
        else return null;
        body = item[2];
      }
      const field = /^([a-z_]+):(?:\s+(.*))?$/.exec(body);
      if (!field || !current) return null;
      const [, key, value = ""] = field;
      if (key === "words" || key === "end_ms") continue;
      if (key === "text") {
        if (!value) return null;
        current.text = scalar(value);
      } else if (key === "start_ms") {
        const ms = Number(value);
        if (!Number.isFinite(ms)) return null;
        current.start = ms / 1000;
      }
    }
  } catch {
    return null;
  }

  const result: LyricLine[] = [];
  for (const { line, words } of lines) {
    if (line.start === undefined || line.text === undefined) return null;
    const timed = words.filter((word): word is LyricWord => word.start !== undefined && word.text !== undefined);
    if (timed.length !== words.length) return null;
    const value = (timed.length ? timed.map((word) => word.text).join("") : line.text).trim();
    if (!value) continue;
    result.push(timed.length ? { start: line.start, value, words: timed } : { start: line.start, value });
  }
  return result.length ? { synced: true, lines: result } : null;
}
