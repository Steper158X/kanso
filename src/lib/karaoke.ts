import type { LyricLine, LyricWord } from "./types";

/** Scripts written without spaces between words: each character lights on its own. */
const CHARACTER_SCRIPT = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}]/u;
/** Marks that belong to the character before them (Thai vowels and tones, accents, dakuten). */
const MARK = /\p{M}/u;
/** Longest a guessed character takes, in seconds, so a line before a long break does not crawl. */
const MAX_PER_CHARACTER = 0.6;
/** Longest a guessed letter of a spaced word takes, in seconds. */
const MAX_PER_LETTER = 0.2;
/** Shortest a guessed spaced word may be capped to, in seconds. */
const MIN_WORD = 0.5;

/** `text` cut into characters, each with the marks that follow it. */
function characters(text: string): string[] {
  const result: string[] = [];
  for (const char of text) {
    if (MARK.test(char) && result.length) result[result.length - 1] += char;
    else result.push(char);
  }
  return result;
}

interface Piece {
  text: string;
  /** How much of the line's time it takes: its characters, spaces aside. */
  weight: number;
  /** The longest it may take, in seconds. */
  cap: number;
}

/**
 * Cuts a line into the pieces karaoke lights one by one: spaced words, and single characters of
 * Japanese, Chinese and Thai text. Spaces stay on the piece before them, so the pieces' texts
 * joined give the line back.
 */
export function karaokePieces(value: string): string[] {
  return pieces(value).map((piece) => piece.text);
}

function pieces(value: string): Piece[] {
  const result: Piece[] = [];
  /** The last piece is a spaced word still being read. */
  let open = false;
  for (const char of characters(value)) {
    const last = result[result.length - 1];
    if (/^\s+$/.test(char)) {
      if (last) last.text += char;
      else result.push({ text: char, weight: 0, cap: 0 });
      open = false;
    } else if (CHARACTER_SCRIPT.test(char)) {
      result.push({ text: char, weight: 1, cap: MAX_PER_CHARACTER });
      open = false;
    } else if (open && last) {
      last.text += char;
      last.weight += 1;
      last.cap = Math.max(MIN_WORD, last.weight * MAX_PER_LETTER);
    } else {
      result.push({ text: char, weight: 1, cap: MIN_WORD });
      open = true;
    }
  }
  return result;
}

/**
 * Guessed word timings for a line that only has its start: its time, up to `end` (the next line's
 * start, when there is one), shared out over its pieces by their length. Each piece is capped to a
 * plausible length, so a line followed by a long break does not stretch over the whole break.
 * Returns undefined for a line without a start or text.
 */
export function estimateWords(line: LyricLine, end?: number): LyricWord[] | undefined {
  const start = line.start;
  if (start === undefined || !line.value.trim()) return undefined;
  const parts = pieces(line.value);
  const weight = parts.reduce((sum, part) => sum + part.weight, 0);
  const cap = parts.reduce((sum, part) => sum + part.cap, 0);
  if (!weight) return undefined;
  const duration = end !== undefined && end > start ? Math.min(end - start, cap) : cap;
  const words: LyricWord[] = [];
  let done = 0;
  for (const part of parts) {
    words.push({ start: start + (duration * done) / weight, text: part.text });
    done += part.weight;
  }
  return words;
}

/** The word timings karaoke lights for line `index`: the source's, or guessed from the line times. */
export function karaokeWords(lines: LyricLine[], index: number): LyricWord[] | undefined {
  const line = lines[index];
  if (!line) return undefined;
  if (line.words) return line.words;
  const next = lines.slice(index + 1).find((later) => later.start !== undefined && later.start > (line.start ?? 0));
  return estimateWords(line, next?.start);
}
