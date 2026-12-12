/**
 * Splits Japanese text into words with their readings: kuromoji's Viterbi
 * search (https://github.com/takuyaa/kuromoji.js, Apache-2.0) over IPADIC,
 * which `scripts/build-japanese-dictionary.mjs` packs into one buffer of flat
 * arrays. Nothing is unpacked into objects: the buffer is all a tokenizer holds.
 */

export interface Word {
  surface: string;
  /** Part of speech, e.g. `助詞`. */
  pos: string;
  /** Its subdivision, e.g. `接続助詞`. */
  detail: string;
  /** In katakana; absent for words without kanji and those the dictionary has no reading for. */
  reading?: string;
}

/** How runs of characters missing from the dictionary become words. */
interface CharacterClass {
  /** Offered even where the dictionary has words. */
  always: boolean;
  /** Takes the whole run of characters of this class. */
  groups: boolean;
  words: { context: number; cost: number; pos: number }[];
}

/** What the packed file starts with, as JSON. */
export interface DictionaryHeader {
  /** Element counts of the arrays after it, in the order `openDictionary` reads them. */
  surfaces: number;
  words: number;
  surfaceChars: number;
  readingChars: number;
  contexts: number;
  pos: [pos: string, detail: string][];
  classes: CharacterClass[];
  defaultClass: number;
}

/** A word's entry packs its reading's offset above its part of speech. */
export const POS_BITS = 6;
export const CHARACTER_CODES = 0x10000;

function openDictionary(buffer: ArrayBufferLike) {
  const [headerChars] = new Uint32Array(buffer, 0, 1);
  const header = JSON.parse(
    Array.from(new Uint16Array(buffer, 4, headerChars), (code) => String.fromCharCode(code)).join(""),
  ) as DictionaryHeader;
  let offset = 4 + headerChars * 2;
  const next = <T>(type: { new (buffer: ArrayBufferLike, offset: number, length: number): T; BYTES_PER_ELEMENT: number }, length: number): T => {
    offset = Math.ceil(offset / 4) * 4;
    const view = new type(buffer, offset, length);
    offset += length * type.BYTES_PER_ELEMENT;
    return view;
  };
  return {
    ...header,
    /** Where each surface's characters start, and those of the one after the last. Surfaces are sorted by code unit. */
    surfaceStart: next(Uint32Array, header.surfaces + 1),
    /** Where each surface's words start, as `surfaceStart`. */
    wordStart: next(Uint32Array, header.surfaces + 1),
    entry: next(Uint32Array, header.words),
    chars: next(Uint16Array, header.surfaceChars),
    context: next(Uint16Array, header.words),
    cost: next(Int16Array, header.words),
    /** The cost of a word in one context followed by one in another. */
    connection: next(Int16Array, header.contexts * header.contexts),
    /** Each reading once, ended by a 0. */
    readingChars: next(Uint16Array, header.readingChars),
    classOf: next(Uint8Array, CHARACTER_CODES),
  };
}

interface Node {
  start: number;
  context: number;
  cost: number;
  total: number;
  previous: Node | null;
  surface: string;
  /** The word's index, or for one missing from the dictionary, `~pos`. */
  word: number;
}

const isHighSurrogate = (code: number) => code >= 0xd800 && code <= 0xdbff;

/** Opens a packed dictionary. */
export function createTokenizer(buffer: ArrayBufferLike): (text: string) => Word[] {
  const dictionary = openDictionary(buffer);
  const { surfaceStart, wordStart, entry, chars, context, cost, connection, contexts, readingChars, classOf, classes } = dictionary;

  const classAt = (text: string, at: number) => {
    const code = text.charCodeAt(at);
    return isHighSurrogate(code) ? dictionary.defaultClass : classOf[code];
  };

  /** The first surface of `[low, high)` whose character at `depth` is at least `code`. */
  function bound(low: number, high: number, depth: number, code: number): number {
    while (low < high) {
      const middle = (low + high) >> 1;
      const at = surfaceStart[middle] + depth;
      if (at < surfaceStart[middle + 1] && chars[at] >= code) high = middle;
      else low = middle + 1;
    }
    return low;
  }

  function reading(word: number): string | undefined {
    let at = entry[word] >>> POS_BITS;
    let text = "";
    for (; readingChars[at]; at++) text += String.fromCharCode(readingChars[at]);
    return text || undefined;
  }

  function sentence(text: string, out: Word[]) {
    /** Where each character (a surrogate pair is one) starts. */
    const starts: number[] = [];
    for (let i = 0; i < text.length; i += isHighSurrogate(text.charCodeAt(i)) ? 2 : 1) starts.push(i);

    const endingAt: Node[][] = [[{ start: -1, context: 0, cost: 0, total: 0, previous: null, surface: "", word: 0 }]];
    const add = (start: number, length: number, surface: string, word: number, context: number, cost: number) =>
      (endingAt[start + length] ??= []).push({ start, context, cost, total: Infinity, previous: null, surface, word });

    starts.forEach((from, start) => {
      let found = false;
      let low = 0;
      let high = dictionary.surfaces;
      for (let depth = 0; from + depth < text.length; depth++) {
        const code = text.charCodeAt(from + depth);
        low = bound(low, high, depth, code);
        high = bound(low, high, depth, code + 1);
        if (low === high) break;
        // The shortest of the surfaces left sorts first: the characters so far, if they are one.
        if (surfaceStart[low + 1] - surfaceStart[low] !== depth + 1) continue;
        found = true;
        const surface = text.slice(from, from + depth + 1);
        for (let word = wordStart[low]; word < wordStart[low + 1]; word++) {
          add(start, depth + 1, surface, word, context[word], cost[word]);
        }
      }

      const kind = classAt(text, from);
      const unknown = classes[kind];
      if (found && !unknown.always) return;
      let last = start + 1;
      if (unknown.groups) while (last < starts.length && classAt(text, starts[last]) === kind) last++;
      const surface = text.slice(from, starts[last]);
      // kuromoji counts a lone character as one, a run in code units.
      const length = last === start + 1 ? 1 : surface.length;
      for (const word of unknown.words) add(start, length, surface, ~word.pos, word.context, word.cost);
    });

    for (let end = 1; end < endingAt.length; end++) {
      for (const node of endingAt[end] ?? []) {
        for (const before of endingAt[node.start] ?? []) {
          const total = before.total + connection[before.context * contexts + node.context] + node.cost;
          if (total < node.total) {
            node.total = total;
            node.previous = before;
          }
        }
      }
    }

    let best: Node | null = null;
    let least = Infinity;
    for (const node of endingAt[endingAt.length - 1]) {
      const total = node.total + connection[node.context * contexts];
      if (total < least) {
        least = total;
        best = node;
      }
    }
    const path: Word[] = [];
    for (; best && best.start >= 0; best = best.previous) {
      const known = best.word >= 0;
      const [pos, detail] = dictionary.pos[known ? entry[best.word] & ((1 << POS_BITS) - 1) : ~best.word];
      path.push({ surface: best.surface, pos, detail, reading: known ? reading(best.word) : undefined });
    }
    out.push(...path.reverse());
  }

  return (text) => {
    const words: Word[] = [];
    for (const part of text.split(/(?<=[、。])/)) if (part) sentence(part, words);
    return words;
  };
}
