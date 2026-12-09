import { expect, test } from "nsh/test";
import { addPhonetics } from "./phonetic";
import { installRomanizers, romanizeChinese, romanizeJapanese } from "./romanizers";

test("pinyin for Chinese", async () => {
  expect(await romanizeChinese(["你好，世界"])).toEqual(["nǐ hǎo, shì jiè"]);
});

test("romaji for Japanese, with particles and endings", async () => {
  const [line] = await romanizeJapanese(["私は知った"]);
  expect(line).toBe("watashi wa shitta");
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
