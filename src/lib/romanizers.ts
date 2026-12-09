import { gunzipSync } from "zlib";
import base from "../../assets/kuromoji-dict/base.dat.gz?url";
import cc from "../../assets/kuromoji-dict/cc.dat.gz?url";
import check from "../../assets/kuromoji-dict/check.dat.gz?url";
import tid from "../../assets/kuromoji-dict/tid.dat.gz?url";
import tidMap from "../../assets/kuromoji-dict/tid_map.dat.gz?url";
import tidPos from "../../assets/kuromoji-dict/tid_pos.dat.gz?url";
import unk from "../../assets/kuromoji-dict/unk.dat.gz?url";
import unkChar from "../../assets/kuromoji-dict/unk_char.dat.gz?url";
import unkCompat from "../../assets/kuromoji-dict/unk_compat.dat.gz?url";
import unkInvoke from "../../assets/kuromoji-dict/unk_invoke.dat.gz?url";
import unkMap from "../../assets/kuromoji-dict/unk_map.dat.gz?url";
import unkPos from "../../assets/kuromoji-dict/unk_pos.dat.gz?url";
import type { TokenizerBuilder } from "../../vendor/kuromoji/index.mjs";
import { setRomanizer } from "./phonetic";

/**
 * Japanese (kuromoji + wanakana) and Chinese (pinyin-pro) readings for
 * `phonetic.ts`, from the packages in `vendor/`. Each loads on the first song
 * that needs it. Call `installRomanizers()` once at startup.
 */

const HAN = /[㐀-䶿一-鿿豈-﫿]/;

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

type Tokenizer = Awaited<ReturnType<TokenizerBuilder["build"]>>;

/** Dictionary files kuromoji asks for, shipped with the app. */
const DICT_URLS: Record<string, string> = {
  "base.dat.gz": base,
  "cc.dat.gz": cc,
  "check.dat.gz": check,
  "tid.dat.gz": tid,
  "tid_map.dat.gz": tidMap,
  "tid_pos.dat.gz": tidPos,
  "unk.dat.gz": unk,
  "unk_char.dat.gz": unkChar,
  "unk_compat.dat.gz": unkCompat,
  "unk_invoke.dat.gz": unkInvoke,
  "unk_map.dat.gz": unkMap,
  "unk_pos.dat.gz": unkPos,
};

let tokenizerPromise: Promise<Tokenizer> | undefined;
let tokenizerIdleTimer: ReturnType<typeof setTimeout> | undefined;

/**
 * The unpacked dictionary takes tens of MB of JS heap, so it is dropped once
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

/** Reads a dictionary file, unpacking it (nsh has no DecompressionStream). */
async function loadDictFile(name: string): Promise<ArrayBufferLike> {
  const file = name.split("/").pop() ?? name;
  const url = DICT_URLS[file];
  if (!url) throw new Error(`Unknown kuromoji dictionary file ${name}`);
  const response = await fetch(url);
  if (!response.ok) throw new Error(`Failed to load ${file}: ${response.status}`);
  const data = new Uint8Array(await response.arrayBuffer());
  if (data[0] !== 0x1f || data[1] !== 0x8b) return data.buffer;
  const unpacked = gunzipSync(data);
  // Hand over the unpacked buffer itself when the view covers all of it,
  // instead of a second copy of a dictionary that is several MB.
  if (unpacked.byteOffset === 0 && unpacked.byteLength === unpacked.buffer.byteLength) {
    return unpacked.buffer;
  }
  return unpacked.buffer.slice(unpacked.byteOffset, unpacked.byteOffset + unpacked.byteLength);
}

function loadTokenizer(): Promise<Tokenizer> {
  tokenizerPromise ??= import("../../vendor/kuromoji/index.mjs")
    .then(({ TokenizerBuilder }) =>
      new TokenizerBuilder({ loader: { loadArrayBuffer: loadDictFile } }).build(),
    )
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
  const [tokenizer, { toRomaji }] = await Promise.all([
    loadTokenizer(),
    import("../../vendor/wanakana/index.js"),
  ]);
  scheduleTokenizerRelease();
  return lines.map((line) => {
    // Words are kept in kana until the end so a trailing っ still doubles
    // the consonant of an ending that follows (知っ + た → shitta).
    const words: string[] = [];
    for (const token of tokenizer.tokenize(line)) {
      const surface = token.surface_form;
      if (!surface.trim()) continue;
      let kana = surface;
      if (token.pos === "助詞" && PARTICLE_READINGS[surface]) {
        kana = PARTICLE_READINGS[surface];
      } else if (token.reading && token.reading !== "*" && HAN.test(surface)) {
        kana = token.reading;
      }
      // Endings and helpers read as part of the word before them.
      const attach =
        words.length > 0 &&
        (token.pos === "助動詞" ||
          token.pos_detail_1 === "接尾" ||
          token.pos_detail_1 === "非自立" ||
          (token.pos_detail_1 === "接続助詞" && /^[てで]$/.test(surface)) ||
          token.pos === "記号");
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
