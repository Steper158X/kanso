import { expect, test } from "nsh/test";
import { md5 } from "../lib/md5";
import { SubsonicClient } from "../lib/subsonic";
import { planStream } from "./stream-policy";

const preferred = { format: "mp3", maxBitRate: 192 };
const flac = { format: "flac" };

test("DSD streams ask the server for FLAC", () => {
  const client = new SubsonicClient({ url: "https://music.test", username: "listener", password: "secret" });
  const url = new URL(client.streamUrl("1", planStream({ suffix: "dsf" }, "web", {}, null).primary));
  expect(url.searchParams.get("format")).toBe("flac");
  expect(url.searchParams.has("maxBitRate")).toBe(false);
  expect(url.searchParams.get("t")).toBe(md5(`secret${url.searchParams.get("s")}`));
});

test("web and android engines fall back from DSD", () => {
  for (const engine of ["web", "android"] as const) {
    for (const source of [{ suffix: " .DSF " }, { suffix: "DFF" }, { suffix: "dsd" },
      { contentType: "Audio/X-DSDIFF; charset=binary" }]) {
      const plan = planStream(source, engine, preferred, "track.dsf");
      expect(plan.useLocal).toBe(false);
      expect(plan.primary).toEqual(flac);
      expect(plan.compatibility).toBeUndefined();
    }
    expect(planStream({}, engine, preferred, "C:\\Music\\only-local.DFF").primary).toEqual(flac);
    expect(planStream({ suffix: "dsf" }, engine, preferred, "download.flac").useLocal).toBe(true);
    expect(planStream({ suffix: "flac" }, engine, preferred, null).primary).toEqual(preferred);
    expect(planStream({}, engine, { ...flac, maxBitRate: 192 }, null).compatibility).toEqual(flac);
    expect(planStream({}, engine, flac, null).compatibility).toBeUndefined();
  }
});

test("FLAC sources fall back to MP3, since FLAC would be the same file", () => {
  const mp3 = { format: "mp3", maxBitRate: 320 };
  for (const source of [{ suffix: "flac" }, { suffix: " .FLAC " }, { contentType: "audio/x-flac" }]) {
    expect(planStream(source, "web", {}, null).compatibility).toEqual(mp3);
    expect(planStream(source, "web", { format: "raw" }, null).compatibility).toEqual(mp3);
    expect(planStream(source, "android", flac, null).compatibility).toEqual(mp3);
    expect(planStream(source, "web", {}, "C:\\Music\\song.flac").compatibility).toEqual(mp3);
  }
  // A conversion the device could not play still falls back to the original.
  expect(planStream({ suffix: "flac" }, "web", preferred, null).compatibility).toEqual(flac);
  expect(planStream({ suffix: "flac" }, "web", { maxBitRate: 256 }, null).compatibility).toEqual(flac);
  expect(planStream({ suffix: "mp3" }, "web", {}, null).compatibility).toEqual(flac);
});

test("mpv plays everything as preferred", () => {
  expect(planStream({ suffix: "DSF" }, "mpv", preferred, "track.dsf")).toEqual({ useLocal: true, primary: preferred });
  expect(planStream({ suffix: "DSF" }, "mpv", preferred, null)).toEqual({ useLocal: false, primary: preferred });
});
