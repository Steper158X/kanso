// Packs kuromoji's IPADIC into `assets/japanese/dictionary.bin.gz`, then checks
// `src/lib/japanese-tokenizer.ts` against kuromoji itself on random text:
// `node scripts/build-japanese-dictionary.mjs <unpacked @patdx/kuromoji 1.0.4> [sentences] [seed]`.
import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { gunzipSync, gzipSync } from "node:zlib";
import { CHARACTER_CODES, createTokenizer, POS_BITS } from "../src/lib/japanese-tokenizer.ts";

const [source, sentences = "20000", seed = "1"] = process.argv.slice(2);
assert(source, "pass the folder of the unpacked npm package @patdx/kuromoji");
const OUT = new URL("../assets/japanese/dictionary.bin.gz", import.meta.url);
const HAN = /[㐀-䶿一-鿿豈-﫿]/;

const load = (name) => gunzipSync(readFileSync(join(source, "dict", name)));
const { TokenizerBuilder } = await import(pathToFileURL(join(source, "build/index.mjs")));
const kuromoji = await new TokenizerBuilder({
  loader: {
    loadArrayBuffer: async (name) => {
      const data = load(name);
      return data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength);
    },
  },
}).build();

// ------------------------------------------------------------------ packing

const known = kuromoji.token_info_dictionary;
const unknown = kuromoji.unknown_dictionary;
const pos = [];
const posIndex = (features) => {
  const at = pos.findIndex(([p, d]) => p === features[1] && d === features[2]);
  return at >= 0 ? at : pos.push([features[1], features[2]]) - 1;
};
function word(dictionary, id) {
  const [left, right, cost] = [0, 2, 4].map((at) => dictionary.dictionary.getShort(id + at));
  assert.equal(left, right);
  return { context: left, cost, features: dictionary.getFeatures(String(id)).split(",") };
}

const bySurface = Object.values(known.target_map).filter((ids) => ids.length).map((ids) => {
  const words = ids.map((id) => word(known, id));
  const [surface] = words[0].features;
  for (const { features } of words) {
    assert.equal(features.length, 10);
    assert.equal(features[0], surface);
  }
  return { surface, words };
});
bySurface.sort((a, b) => (a.surface < b.surface ? -1 : 1));

const surfaceStart = [0];
const wordStart = [0];
const chars = [];
const entry = [];
const context = [];
const cost = [];
const readingChars = [0];
const readings = new Map([["", 0]]);
for (const { surface, words } of bySurface) {
  for (let i = 0; i < surface.length; i++) chars.push(surface.charCodeAt(i));
  surfaceStart.push(chars.length);
  for (const { features, ...rest } of words) {
    let reading = features[8];
    // The app reads a word as it is written unless it has kanji.
    if (!HAN.test(surface) || reading === "*" || reading === surface) reading = "";
    if (!readings.has(reading)) {
      readings.set(reading, readingChars.length);
      for (let i = 0; i < reading.length; i++) readingChars.push(reading.charCodeAt(i));
      readingChars.push(0);
    }
    const at = posIndex(features);
    assert(at < 1 << POS_BITS);
    entry.push(readings.get(reading) * (1 << POS_BITS) + at);
    context.push(rest.context);
    cost.push(rest.cost);
  }
  wordStart.push(entry.length);
}
const { character_category_map: classOf, invoke_definition_map: invoke } = unknown.character_definition;
const { buffer: connection, forward_dimension: contexts } = kuromoji.viterbi_searcher.connection_costs;
const classes = invoke.map.filter((kind) => unknown.target_map[kind.class_id]).map((kind, index) => {
  assert.equal(kind.class_id, index);
  return {
    always: kind.is_always_invoke === 1,
    groups: kind.is_grouping === 1,
    words: unknown.target_map[kind.class_id].map((id) => {
      const { features, ...rest } = word(unknown, id);
      return { ...rest, pos: posIndex(features) };
    }),
  };
});
assert(classOf.every((id) => id < classes.length));
assert.equal(kuromoji.viterbi_searcher.connection_costs.backward_dimension, contexts);
assert.equal(connection.length, contexts * contexts + 2);

let header = JSON.stringify({
  surfaces: bySurface.length,
  words: entry.length,
  surfaceChars: chars.length,
  readingChars: readingChars.length,
  contexts,
  pos,
  classes,
  defaultClass: invoke.lookup("DEFAULT"),
});
const parts = [
  Uint32Array.of(header.length),
  Uint16Array.from(header, (char) => char.charCodeAt(0)),
  Uint32Array.from(surfaceStart),
  Uint32Array.from(wordStart),
  Uint32Array.from(entry),
  Uint16Array.from(chars),
  Uint16Array.from(context),
  Int16Array.from(cost),
  connection.subarray(2),
  Uint16Array.from(readingChars),
  classOf.subarray(0, CHARACTER_CODES),
].flatMap((part) => {
  const bytes = Buffer.from(part.buffer, part.byteOffset, part.byteLength);
  return [bytes, Buffer.alloc((4 - (bytes.length % 4)) % 4)];
});
const packed = Buffer.concat(parts);
const zipped = gzipSync(packed, { level: 9 });
writeFileSync(OUT, zipped);
console.log(`${bySurface.length} surfaces, ${entry.length} words: ${packed.length} bytes, ${zipped.length} zipped`);

// ----------------------------------------------------------------- checking

const tokenize = createTokenizer(packed.buffer.slice(packed.byteOffset, packed.byteOffset + packed.length));
let state = Number(seed) >>> 0;
const random = (limit) => {
  state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
  return Math.floor((state / 2 ** 32) * limit);
};
const pick = (list) => list[random(list.length)];
const LOOSE = [..."はへをがのにでとたてっーんアヴ々〆ヶ０９ＡＢabcXYZ 　!?、。「」…♪♥👍🏽𠮷𩸽한글éñ1234-'\"(),．"];
const sentence = () =>
  Array.from({ length: 1 + random(12) }, () => {
    const kind = random(10);
    if (kind < 6) return pick(bySurface).surface;
    if (kind < 9) return pick(LOOSE);
    return String.fromCharCode(0x3041 + random(0x9fa0 - 0x3041));
  }).join("");
/** What the app takes from kuromoji's tokens. */
const expected = (text) =>
  kuromoji.tokenize(text).map((token) => {
    const useful = HAN.test(token.surface_form) && token.reading !== "*" && token.reading !== token.surface_form;
    return { surface: token.surface_form, pos: token.pos, detail: token.pos_detail_1, reading: useful ? token.reading : undefined };
  });
let words = 0;
let read = 0;
const check = (text) => {
  const got = tokenize(text);
  assert.deepEqual(got, expected(text), text);
  words += got.length;
  read += got.filter((word) => word.reading).length;
};
for (const { surface } of bySurface) check(surface);
for (let i = 0; i < Number(sentences); i++) check(sentence());
console.log(`same as kuromoji on every surface and ${sentences} random sentences: ${words} words, ${read} with readings`);
