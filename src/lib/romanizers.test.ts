import { expect, test } from "nsh/test";
import { addPhonetics } from "./phonetic";
import { installRomanizers, romanizeChinese, romanizeJapanese } from "./romanizers";

test("pinyin for Chinese", async () => {
  expect(await romanizeChinese(["你好，世界"])).toEqual(["nǐ hǎo, shì jiè"]);
});

// What kuromoji gave before its dictionary was packed (`scripts/build-japanese-dictionary.mjs` compares far more).
test("romaji for Japanese, with particles, endings and characters outside the dictionary", async () => {
  const readings = {
    "私は知った": "watashi wa shitta",
    "東京へ行って、君を待っていた。": "toukyou e itte, kimi o matteita.",
    "𠮷野家で👍🏽を食べたい♪": "𠮷 noya de👍🏽 beta i ♪",
    "ＡＢＣ love 123 愛してる": "ＡＢＣ love 123 itoshiteru",
    "夢じゃない…きっと": "yume janai… kitto",
  };
  expect(await romanizeJapanese(Object.keys(readings))).toEqual(Object.values(readings));
}, 60000);

test("installed romanizers fill readings", async () => {
  installRomanizers();
  const lyrics = await addPhonetics({
    synced: false,
    lines: [{ value: "音乐" }, { value: "사랑" }],
  });
  expect(lyrics.lines[0].phonetic).toBe("yīn yuè");
  expect(lyrics.lines[1].phonetic).toBe("sarang");
});
