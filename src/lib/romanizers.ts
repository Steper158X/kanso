import { gunzipSync } from "zlib";
import dictionaryUrl from "../../assets/japanese/dictionary.bin.gz?url";
import { createTokenizer } from "./japanese-tokenizer";
import { setRomanizer } from "./phonetic";

/**
 * Japanese (`japanese-tokenizer.ts` + wanakana) and Chinese (pinyin-pro)
 * readings for `phonetic.ts`, from the packages in `vendor/`. Each loads on the first song
 * that needs it. Call `installRomanizers()` once at startup.
 */

// ----------------------------------------------------------------- Chinese

const FULL_WIDTH_PUNCTUATION: Record<string, string> = {
  "，": ",",
  "。": ".",
  "！": "!",
  "？": "?",
  "：": ":",
  "；": ";",
  "、": ",",
};

export async function romanizeChinese(lines: string[]): Promise<string[]> {
  const { pinyin } = await import("../../vendor/pinyin-pro/index.mjs");
  return lines.map((line) =>
    pinyin(line, { nonZh: "consecutive", toneType: "symbol" })
      .replace(/[，。！？：；、]/g, (mark) => FULL_WIDTH_PUNCTUATION[mark])
      .replace(/\s+([,.!?:;])/g, "$1"),
  );
}

// ---------------------------------------------------------------- Japanese

type Tokenizer = ReturnType<typeof createTokenizer>;

let tokenizerPromise: Promise<Tokenizer> | undefined;
let tokenizerIdleTimer: ReturnType<typeof setTimeout> | undefined;

/**
 * The unpacked dictionary takes 14 MB of JS heap, so it is dropped once
 * no song has needed it for a while; the next Japanese song loads it again.
 */
const TOKENIZER_IDLE_MS = 2 * 60 * 1000;

function scheduleTokenizerRelease() {
  clearTimeout(tokenizerIdleTimer);
  tokenizerIdleTimer = setTimeout(() => {
    tokenizerPromise = undefined;
    tokenizerIdleTimer = undefined;
  }, TOKENIZER_IDLE_MS);
}

/** Reads the dictionary, unpacking it (nsh has no DecompressionStream). */
async function loadDictionary(): Promise<ArrayBufferLike> {
  const response = await fetch(dictionaryUrl);
  if (!response.ok) throw new Error(`Failed to load the Japanese dictionary: ${response.status}`);
  const data = new Uint8Array(await response.arrayBuffer());
  if (data[0] !== 0x1f || data[1] !== 0x8b) return data.buffer;
  const unpacked = gunzipSync(data);
  // Hand over the unpacked buffer itself when the view covers all of it, instead of a second copy.
  if (unpacked.byteOffset === 0 && unpacked.byteLength === unpacked.buffer.byteLength) return unpacked.buffer;
  return unpacked.buffer.slice(unpacked.byteOffset, unpacked.byteOffset + unpacked.byteLength);
}

function loadTokenizer(): Promise<Tokenizer> {
  tokenizerPromise ??= loadDictionary()
    .then(createTokenizer)
    .catch((error) => {
      tokenizerPromise = undefined;
      throw error;
    });
  return tokenizerPromise;
}

/** Particles that are written one way and said another. */
const PARTICLE_READINGS: Record<string, string> = {
  は: "ワ",
  へ: "エ",
  を: "オ",
};

export async function romanizeJapanese(lines: string[]): Promise<string[]> {
  const [tokenize, { toRomaji }] = await Promise.all([
    loadTokenizer(),
    import("../../vendor/wanakana/index.js"),
  ]);
  scheduleTokenizerRelease();
  return lines.map((line) => {
    // Words are kept in kana until the end so a trailing っ still doubles
    // the consonant of an ending that follows (知っ + た → shitta).
    const words: string[] = [];
    for (const { surface, pos, detail, reading } of tokenize(line)) {
      if (!surface.trim()) continue;
      const particle = pos === "助詞" ? PARTICLE_READINGS[surface] : undefined;
      const kana = particle ?? reading ?? surface;
      // Endings and helpers read as part of the word before them.
      const attach =
        words.length > 0 &&
        (pos === "助動詞" ||
          detail === "接尾" ||
          detail === "非自立" ||
          (detail === "接続助詞" && /^[てで]$/.test(surface)) ||
          pos === "記号");
      if (attach) words[words.length - 1] += kana;
      else words.push(kana);
    }
    return words.map((word) => toRomaji(word)).join(" ");
  });
}

/** Plugs both converters into `addPhonetics`. */
export function installRomanizers() {
  setRomanizer("ja", romanizeJapanese);
  setRomanizer("zh", romanizeChinese);
}
