import { expect, test } from "nsh/test";
import {
  addPhonetics,
  isLatinText,
  needsReading,
  romanizeKorean,
  setRomanizer,
} from "./phonetic";

test("detects scripts", () => {
  expect(needsReading("こんにちは")).toBe(true);
  expect(needsReading("음악")).toBe(true);
  expect(needsReading("音乐")).toBe(true);
  expect(needsReading("hello")).toBe(false);
  expect(isLatinText("konnichiwa")).toBe(true);
  expect(isLatinText("Café olé")).toBe(true);
  expect(isLatinText("สวัสดี")).toBe(false);
  expect(isLatinText("123 !")).toBe(false);
});

test("romanizes Korean with liaison", () => {
  expect(romanizeKorean("음악")).toBe("eumak");
  expect(romanizeKorean("설날")).toBe("seollal");
  expect(romanizeKorean("사랑해 Hi")).toBe("saranghae Hi");
});

test("adds readings with installed romanizers only", async () => {
  const lyrics = {
    synced: false,
    lines: [{ value: "사랑" }, { value: "音乐" }, { value: "hello" }],
  };
  const without = await addPhonetics(lyrics);
  expect(without.lines[0].phonetic).toBe("sarang");
  expect(without.lines[1].phonetic).toBe(undefined);

  setRomanizer("zh", async (lines) => lines.map(() => "yīn yuè"));
  try {
    const withZh = await addPhonetics(lyrics);
    expect(withZh.lines[1].phonetic).toBe("yīn yuè");
    expect(withZh.lines[2].phonetic).toBe(undefined);
  } finally {
    setRomanizer("zh", undefined);
  }
});
