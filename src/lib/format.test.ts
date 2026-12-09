import { expect, test } from "nsh/test";
import { formatBytes, formatDate, formatTime, formatYear, initials } from "./format";

test("formats durations", () => {
  expect(formatTime(245)).toBe("4:05");
  expect(formatTime(3725)).toBe("1:02:05");
  expect(formatTime(undefined)).toBe("0:00");
  expect(formatTime(-3)).toBe("0:00");
  expect(formatTime(Infinity)).toBe("0:00");
});

test("formats years, dates, initials and sizes", () => {
  expect(formatYear("2024-05-01T10:00:00Z")).toBe("2024");
  expect(formatYear(1999)).toBe("1999");
  expect(formatYear("n/a")).toBe("");
  expect(formatDate("not a date")).toBe("");
  expect(formatDate("2024-05-01T10:00:00Z", "en-US")).toContain("2024");
  expect(initials("blue  bird song")).toBe("BB");
  expect(initials("  ")).toBe("?");
  expect(formatBytes(undefined)).toBe("");
  expect(formatBytes(2048)).toBe("2 KB");
  expect(formatBytes(5 * 1024 * 1024)).toBe("5.0 MB");
  expect(formatBytes(3 * 1024 ** 3)).toBe("3.00 GB");
});
