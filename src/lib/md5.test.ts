import { expect, test } from "nsh/test";
import { md5 } from "./md5";

test("md5 matches known digests", () => {
  expect(md5("")).toBe("d41d8cd98f00b204e9800998ecf8427e");
  expect(md5("The quick brown fox jumps over the lazy dog")).toBe(
    "9e107d9d372bb6826bd81d3542a419d6",
  );
  // Crosses a 64-byte block boundary.
  expect(md5("a".repeat(100))).toBe("36a92cc94a9e0fa21f625f8bfb007adf");
});

test("md5 hashes UTF-8 bytes", () => {
  expect(md5("ก้าวsalt")).toBe("33160241bdf9377e4eb726fa2c0577d7");
});
