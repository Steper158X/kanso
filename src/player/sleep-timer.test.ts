import { expect, test } from "nsh/test";
import { nextSleepTime } from "./sleep-timer";

// StepUnder's DST cases ran under TZ=America/New_York; nsh tests cannot set
// the time zone, so only the zone-independent cases are kept here.
const january = (day: number, hour: number, minute = 0, second = 0) =>
  +new Date(2026, 0, day, hour, minute, second);
const next = (hour: string, minute: string, period: "AM" | "PM", now: number) =>
  nextSleepTime({ hour, minute, period }, now);

test("chooses the next local occurrence, not a time in the past or present", () => {
  expect(next("8", "5", "PM", january(10, 19))).toEqual({
    status: "ready", day: "today", deadline: january(10, 20, 5),
  });
  for (const now of [january(10, 20, 5), january(10, 20, 5, 30)]) {
    expect(next("8", "05", "PM", now)).toEqual({
      status: "ready", day: "tomorrow", deadline: january(11, 20, 5),
    });
  }
});

test("maps 12 AM to midnight, 12 PM to noon, and rolls across the month", () => {
  expect(next("12", "00", "AM", january(31, 23))).toEqual({
    status: "ready", day: "tomorrow", deadline: +new Date(2026, 1, 1, 0),
  });
  expect(next("12", "00", "PM", january(31, 11))).toEqual({
    status: "ready", day: "today", deadline: january(31, 12),
  });
});

test("rejects missing, out-of-range or malformed hours and minutes", () => {
  for (const hour of ["", "0", "13", "1.5", "-1", "1e1", "12junk", " 1"]) {
    expect(next(hour, "00", "AM", january(10, 0))).toEqual({ status: "invalid" });
  }
  for (const minute of ["", "60", "01.5", "-1", "1e1", "001", "30junk"]) {
    expect(next("7", minute, "AM", january(10, 0))).toEqual({ status: "invalid" });
  }
});
