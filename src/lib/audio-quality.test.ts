import { expect, test } from "nsh/test";
import { audioQuality } from "./audio-quality";

const flac = { suffix: "flac", bitDepth: 24, samplingRate: 96000, bitRate: 2900 };
const stream = (query = "") => `http://music.test/rest/stream.view?id=1&u=a${query}`;

test("original stream, local file and download are the stored file", () => {
  for (const url of [stream(), "file:///C:/music/1.flac", "/storage/1.flac", null]) {
    expect(audioQuality(flac, url)).toEqual({ original: true, label: "FLAC · 24-bit · 96 kHz" });
  }
});

test("conversions name the format, bit rate and the encoder's sample rate", () => {
  expect(audioQuality(flac, stream("&maxBitRate=320&format=mp3"))).toEqual({ original: false, label: "MP3 · 320 kbps · 48 kHz" });
  expect(audioQuality(flac, stream("&format=opus"))).toEqual({ original: false, label: "OPUS · 48 kHz" });
  expect(audioQuality({ ...flac, samplingRate: 44100 }, stream("&maxBitRate=256&format=aac"))).toEqual({ original: false, label: "AAC · 256 kbps · 44.1 kHz" });
  expect(audioQuality(flac, stream("&maxBitRate=192"))).toEqual({ original: false, label: "MP3 · 192 kbps · 48 kHz" });
});

test("the server sends the file untouched when it already fits", () => {
  const mp3 = { suffix: "mp3", samplingRate: 44100, bitRate: 192 };
  expect(audioQuality(mp3, stream("&maxBitRate=320"))?.original).toBe(true);
  expect(audioQuality(mp3, stream("&format=mp3"))?.original).toBe(true);
  expect(audioQuality(mp3, stream("&maxBitRate=128"))?.original).toBe(false);
});

test("DSD converted to FLAC leaves out the MHz rate", () => {
  const dsd = { suffix: "dsf", bitDepth: 1, samplingRate: 2822400 };
  expect(audioQuality(dsd, stream("&format=flac"))).toEqual({ original: false, label: "FLAC" });
});

test("no metadata at all shows no badge", () => {
  expect(audioQuality({}, stream())).toBeNull();
});
