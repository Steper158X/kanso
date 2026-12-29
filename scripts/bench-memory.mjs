// Memory of the real Windows app over a listening session, against a fake
// Subsonic server on this machine: `node scripts/bench-memory.mjs [runs] [label]`.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { deflateSync, crc32 } from "node:zlib";

const runs = Number(process.argv[2] ?? 1);
const label = process.argv[3] ?? "run";
const HOST = "nsh-app-kanso-native-windows-host";
const TEST = "MemoryBench.test.tsx";
const ALBUMS = 400;

function chunk(type, data) {
  const body = Buffer.concat([Buffer.from(type), data]);
  const out = Buffer.alloc(body.length + 8);
  out.writeUInt32BE(data.length, 0);
  body.copy(out, 4);
  out.writeUInt32BE(crc32(body), body.length + 4);
  return out;
}

/** A cover no other id has: a gradient with enough noise to weigh as much as a photo. */
function cover(id, size) {
  let seed = [...id].reduce((hash, char) => (hash * 31 + char.charCodeAt(0)) >>> 0, 7);
  const [r, g, b] = [seed & 127, (seed >> 7) & 127, (seed >> 14) & 127];
  const raw = Buffer.alloc((size * 3 + 1) * size);
  for (let y = 0, at = 0; y < size; y++) {
    at++;
    for (let x = 0; x < size; x++) {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      const noise = seed >>> 30;
      raw[at++] = r + ((x * 120) / size) + noise;
      raw[at++] = g + ((y * 120) / size) + noise;
      raw[at++] = b + noise;
    }
  }
  const header = Buffer.alloc(13);
  header.writeUInt32BE(size, 0);
  header.writeUInt32BE(size, 4);
  header.set([8, 2, 0, 0, 0], 8);
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk("IHDR", header),
    chunk("IDAT", deflateSync(raw, { level: 1 })),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

/** Ten minutes of silence. */
function silence() {
  const rate = 8000;
  const wav = Buffer.alloc(44 + rate * 600, 128);
  wav.write("RIFF", 0);
  wav.writeUInt32LE(wav.length - 8, 4);
  wav.write("WAVEfmt ", 8);
  wav.writeUInt32LE(16, 16);
  wav.writeUInt16LE(1, 20);
  wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(rate, 24);
  wav.writeUInt32LE(rate, 28);
  wav.writeUInt16LE(1, 32);
  wav.writeUInt16LE(8, 34);
  wav.write("data", 36);
  wav.writeUInt32LE(wav.length - 44, 40);
  return wav;
}

const album = (i) => ({ id: `a${i}`, name: `Album ${i}`, artist: `Artist ${i % 40}`, coverArt: `a${i}`, songCount: 12 });
const songs = (id) =>
  Array.from({ length: 12 }, (_, i) => ({
    id: `${id}-s${i}`, title: `Song ${i}`, album: id, artist: "Artist", albumId: id, coverArt: id, duration: 600, track: i + 1, suffix: "wav",
  }));
const LYRICS = ["音楽が好き", "私は知った", "夜の街を歩く", "君の声が聞こえる", "空へ飛んでいく"];
const served = { covers: 0, streams: 0 };
const wav = silence();

const server = createServer((request, response) => {
  const url = new URL(request.url, "http://localhost");
  const method = url.pathname.replace("/rest/", "").replace(".view", "");
  const query = url.searchParams;
  const json = (extra = {}) => {
    response.setHeader("content-type", "application/json");
    response.end(JSON.stringify({ "subsonic-response": { status: "ok", version: "1.16.1", ...extra } }));
  };
  switch (method) {
    case "getAlbumList2": {
      const size = Number(query.get("size") ?? 20);
      const shelf = { recent: 100, starred: 200, random: 300 }[query.get("type")] ?? 0;
      const from = shelf + Number(query.get("offset") ?? 0);
      const length = Math.max(0, Math.min(size, ALBUMS - from));
      return json({ albumList2: { album: Array.from({ length }, (_, i) => album(from + i)) } });
    }
    case "getAlbum":
      return json({ album: { ...album(Number(query.get("id").slice(1))), song: songs(query.get("id")) } });
    case "getCoverArt":
      served.covers++;
      response.setHeader("content-type", "image/png");
      return response.end(cover(query.get("id"), Math.min(1000, Number(query.get("size") ?? 300))));
    case "stream": {
      served.streams++;
      const [, from] = /bytes=(\d+)/.exec(request.headers.range ?? "") ?? [];
      const start = Number(from ?? 0);
      response.writeHead(from ? 206 : 200, {
        "content-type": "audio/wav",
        "accept-ranges": "bytes",
        "content-length": wav.length - start,
        ...(from && { "content-range": `bytes ${start}-${wav.length - 1}/${wav.length}` }),
      });
      return response.end(wav.subarray(start));
    }
    case "getLyricsBySongId":
      return json({ lyricsList: { structuredLyrics: [{ lang: "ja", synced: true, line: Array.from({ length: 60 }, (_, i) => ({ start: i * 4000, value: LYRICS[i % 5] })) }] } });
    default:
      return json();
  }
});

const PHASES = ["home", "grid", "albums", "playing", "lyrics", "idle20s", "idle150s"];
const test = (port) => `
import { expect, open, test } from "nsh/test";
const mark = (name: string) => console.log("@@" + name);
test("memory session", async () => {
  const app = await open("./App.tsx", {
    network: "live", width: 1280, height: 800, locale: "en-US",
    storage: { "kanso:welcome": '"done"', "kanso:phoneticLyrics": "true", "kanso:font": '"sarabun"', "kanso:nowPlayingStyle": '"tilt"', "kanso:autoUpdate": "false" },
  });
  const slow = { timeout: 60000 };
  await app.waitFor("id:server-url", slow);
  await app.type("id:server-url", "http://127.0.0.1:${port}");
  await app.type("id:server-username", "me");
  await app.type("id:server-password", "pw");
  await app.press("id:server-submit");
  await app.waitFor("id:newest-album-a0", slow);
  await app.wait(5000);
  mark("home");
  await app.press("text:See all >> nth=0");
  await app.waitFor("id:albums", slow);
  for (let i = 0; i < 60 && !app.shows("id:album-a${ALBUMS - 1}"); i++) {
    await app.scroll("id:albums", 600);
    await app.wait(300);
  }
  expect(app.shows("id:album-a${ALBUMS - 1}")).toBe(true);
  await app.wait(2000);
  mark("grid");
  for (let i = 0; i < 6; i++) {
    await app.press("id:side-home");
    await app.waitFor("id:newest-album-a" + i, slow);
    await app.press("id:newest-album-a" + i);
    await app.waitFor("id:song-a" + i + "-s0", slow);
    await app.wait(700);
  }
  mark("albums");
  await app.press("id:song-a5-s0");
  await app.waitFor("id:player-bar", slow);
  await app.press("id:player-open");
  await app.waitFor("id:now-playing", slow);
  await app.wait(3000);
  mark("playing");
  if (!app.shows("text:音楽が好き")) await app.press("id:now-playing-lyrics");
  await app.waitFor("text:ongaku ga suki", slow);
  await app.wait(1000);
  mark("lyrics");
  await app.press("id:now-playing-close");
  await app.press("id:side-home");
  await app.wait(20000);
  mark("idle20s");
  await app.wait(130000);
  mark("idle150s");
}, 600000);
`;

/** Prints the app's committed and resident private memory, in KiB, four times a second. */
const SAMPLER = `
while ($true) {
  $p = Get-Process ${HOST} -ErrorAction SilentlyContinue | Sort-Object StartTime | Select-Object -Last 1
  if ($p) { [Console]::Out.WriteLine(("{0} {1} {2}" -f ($p.PrivateMemorySize64 / 1KB), ($p.WorkingSet64 / 1KB), $p.Id)) }
  Start-Sleep -Milliseconds 250
}`;

function session() {
  return new Promise((resolve, reject) => {
    let last = null;
    let peak = 0;
    const phases = {};
    const sampler = spawn("powershell", ["-NoProfile", "-Command", SAMPLER]);
    sampler.stdout.on("data", (data) => {
      const [commit, resident] = data.toString().trim().split("\n").at(-1).split(" ").map(Number);
      last = { commit: Math.round(commit / 1024), resident: Math.round(resident / 1024) };
      peak = Math.max(peak, last.commit);
    });
    const app = spawn("nsh", ["test", TEST, "--target", "windows", "--release", "-v", ...(process.env.BENCH_FPS ? ["--fps"] : [])], { shell: true });
    let output = "";
    const read = (data) => {
      const text = data.toString();
      output += text;
      if (process.env.BENCH_VERBOSE) process.stderr.write(text);
      for (const [, name] of text.matchAll(/@@(\w+)/g)) phases[name] = last;
    };
    app.stdout.on("data", read);
    app.stderr.on("data", read);
    app.on("close", (code) => {
      sampler.kill();
      if (code !== 0 || PHASES.some((phase) => !phases[phase])) return reject(new Error(output.slice(-4000)));
      resolve({ ...phases, peak: { commit: peak } });
    });
  });
}

server.listen(0, "127.0.0.1", async () => {
  writeFileSync(TEST, test(server.address().port));
  try {
    const all = [];
    for (let run = 0; run < runs; run++) {
      served.covers = served.streams = 0;
      const result = await session();
      assert(served.covers > ALBUMS && served.streams > 0, JSON.stringify(served));
      all.push(result);
      console.log(JSON.stringify({ label, run, served, ...result }));
    }
    for (const phase of [...PHASES, "peak"]) {
      const values = all.map((result) => result[phase].commit).sort((a, b) => a - b);
      console.log(`${label} ${phase}: median ${values[values.length >> 1]} MiB, range ${values[0]} to ${values.at(-1)}`);
    }
  } finally {
    rmSync(TEST, { force: true });
    server.close();
  }
});
