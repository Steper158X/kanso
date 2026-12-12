import { expect, test } from "nsh/test";
import { CoverColors } from "kanso-native";
import { coverBytes, coverColor } from "../lib/cover-color";
import { createCoverCache } from "./cover-cache";
import { createServersStore } from "./servers";
import { coverCacheEnabled, coverCacheMaxDays, coverCacheMaxMb } from "./settings";

globalThis.fetch = (async () =>
  new Response(JSON.stringify({ "subsonic-response": { status: "ok" } }))) as typeof fetch;

const MB = 1024 * 1024;

const redPng = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGM4oaEBAALUARkFUI+kAAAAAElFTkSuQmCC";
const bluePng = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGPQ0DgBAAGUARn8OyyYAAAAAElFTkSuQmCC";
const png = (encoded: string) => Uint8Array.from(atob(encoded), (byte) => byte.charCodeAt(0));
const RED = { r: 200, g: 40, b: 40 };
const BLUE = { r: 40, g: 40, b: 200 };

async function setup(
  body: number | ((url: string) => Uint8Array | Promise<Uint8Array>) = 3,
  beforeWrite?: () => Promise<void>,
) {
  const servers = createServersStore();
  await servers.init();
  await servers.addServer({ name: "", url: "music.test", username: "me", password: "pw", savePassword: false });
  const files = new Map<string, Uint8Array>();
  const requested: string[] = [];
  let clock = 1_000_000;
  async function readFile(path: string): Promise<Uint8Array>;
  async function readFile(path: string, encoding: "utf8" | { encoding: "utf8" }): Promise<string>;
  async function readFile(path: string, encoding?: "utf8" | { encoding: "utf8" }) {
    const bytes = files.get(path);
    if (!bytes) throw new Error("missing file");
    return encoding ? new TextDecoder().decode(bytes) : bytes;
  }
  const cache = createCoverCache({
    servers,
    root: "C:/data/covers",
    now: () => clock,
    fs: {
      mkdir: async () => undefined,
      readFile,
      writeFile: async (path, data) => {
        if (beforeWrite) await beforeWrite();
        files.set(path, typeof data === "string" ? new TextEncoder().encode(data) : data);
      },
      unlink: async (path: string) => void files.delete(path),
    },
    fetch: async (input) => {
      requested.push(String(input));
      return new Response(typeof body === "number" ? new Uint8Array(body) : await body(String(input)));
    },
  });
  await cache.clear();
  return { cache, servers, files, requested, advance: (ms: number) => (clock += ms) };
}

const settle = async () => {
  for (let i = 0; i < 20; i++) await new Promise((resolve) => setTimeout(resolve, 0));
};

test("a miss shows the server's cover and keeps a copy for next time", async () => {
  const { cache, files, requested } = await setup();
  expect(cache.lookup("al1", 300)).toBeNull();
  await settle();
  expect(requested.length).toBe(1);
  expect(requested[0]).toContain("getCoverArt");
  expect(files.size).toBe(1);
  const hit = cache.lookup("al1", 300);
  expect(hit).toMatch(/^file:\/\/\/C:\/data\/covers\/[0-9a-f]{32}\.img$/);
  expect(cache.stats()).toEqual({ files: 1, bytes: 3 });
  // Another size is another copy.
  expect(cache.lookup("al1", 96)).toBeNull();
  await settle();
  expect(cache.stats().files).toBe(2);
});

test("a page of covers caches in batches without delaying reads for the current cover", async () => {
  let release!: () => void;
  const blocked = new Promise<void>((resolve) => { release = resolve; });
  const { cache, files, requested } = await setup(async (url) => {
    if (!new URL(url).searchParams.get("id")?.startsWith("priority")) await blocked;
    return png(redPng);
  });
  const count = 17;
  try {
    for (let i = 0; i < count; i++) {
      expect(cache.lookup(`cover-${i}`, 300)).toBeNull();
      expect(cache.lookup(`cover-${i}`, 300)).toBeNull();
    }
    expect(cache.lookup("priority-current", 300)).toBeNull();
    await settle();
    expect(requested.length).toBe(4);

    const current = cache.request("priority-current", 300)!;
    const [a, b] = await Promise.all([cache.readBytes(current), cache.readBytes(current)]);
    expect(a).toEqual(png(redPng));
    expect(b).toEqual(a);
    expect(requested.length).toBe(5);
  } finally {
    release();
  }
  await settle();
  expect(requested.length).toBe(count + 1);
  expect(files.size).toBe(count + 1);
  expect(cache.lookup("cover-16", 300)).not.toBeNull();
});

test("slow disk writes keep more background bodies from loading; clearing drops queued work", async () => {
  let release!: () => void;
  const blocked = new Promise<void>((resolve) => { release = resolve; });
  const { cache, requested } = await setup(3, () => blocked);
  try {
    for (let i = 0; i < 9; i++) cache.lookup(`cover-${i}`, 300);
    await settle();
    expect(requested.length).toBe(4);
    await cache.clear();
  } finally {
    release();
  }
  await settle();
  expect(requested.length).toBe(4);
  expect(cache.lookup("cover-8", 300)).toBeNull();
  await settle();
  expect(requested.length).toBe(5);
  expect(cache.lookup("cover-8", 300)).not.toBeNull();
});

test("the cached files agree with a set of requested covers across repeated and interleaved lookups", async () => {
  const { cache, files, requested } = await setup((url) => {
    const params = new URL(url).searchParams;
    return Uint8Array.of(Number(params.get("id")), Number(params.get("size")) % 256);
  });
  const model = new Map<string, Uint8Array>();
  for (let seed = 1; seed <= 5; seed++) {
    let value = seed;
    for (let step = 0; step < 40; step++) {
      value = (value * 73 + 41) % 997;
      const id = String(value % 11);
      const size = value % 2 === 0 ? 96 : 300;
      const { key } = cache.request(id, size)!;
      model.set(`C:/data/covers/${key}.img`, Uint8Array.of(Number(id), size % 256));
      cache.lookup(id, size);
    }
    await settle();
    expect(cache.stats()).toEqual({ files: model.size, bytes: model.size * 2 });
    expect(requested.length).toBe(model.size);
    for (const [path, bytes] of model) expect(files.get(path)).toEqual(bytes);
  }
});

test("a failed background fetch frees its slot and can be retried", async () => {
  let fail = true;
  const { cache, requested } = await setup((url) => {
    if (fail && new URL(url).searchParams.get("id") === "broken") throw new Error("offline");
    return png(redPng);
  });
  cache.lookup("broken", 300);
  for (let i = 0; i < 6; i++) cache.lookup(`cover-${i}`, 300);
  await settle();
  expect(cache.stats().files).toBe(6);
  fail = false;
  expect(cache.lookup("broken", 300)).toBeNull();
  await settle();
  expect(cache.stats().files).toBe(7);
  expect(requested.length).toBe(8);
});

test("old copies are fetched again, never when refreshing is off", async () => {
  const { cache, requested, advance } = await setup();
  cache.lookup("al1", 300);
  await settle();
  advance(15 * 24 * 60 * 60 * 1000);
  // Still shown while the new copy downloads.
  expect(cache.lookup("al1", 300)).not.toBeNull();
  await settle();
  expect(requested.length).toBe(2);
  coverCacheMaxDays.set(0, false);
  try {
    advance(400 * 24 * 60 * 60 * 1000);
    cache.lookup("al1", 300);
    await settle();
    expect(requested.length).toBe(2);
  } finally {
    coverCacheMaxDays.set(14, false);
  }
});

test("past the size limit the least recently shown go; clear and off", async () => {
  const { cache, files, advance } = await setup(60 * MB);
  coverCacheMaxMb.set(128, false);
  try {
    cache.lookup("a", 300);
    await settle();
    advance(1000);
    cache.lookup("b", 300);
    await settle();
    advance(1000);
    // "a" is shown again, so "b" is now the least recently used.
    expect(cache.lookup("a", 300)).not.toBeNull();
    advance(1000);
    cache.lookup("c", 300);
    await settle();
    expect(cache.stats().files).toBe(2);
    expect(cache.lookup("b", 300)).toBeNull();
    expect(cache.lookup("a", 300)).not.toBeNull();
    await settle();

    await cache.clear();
    expect(cache.stats()).toEqual({ files: 0, bytes: 0 });
    expect(files.size).toBe(0);

    coverCacheEnabled.set(false, false);
    expect(cache.lookup("a", 300)).toBeNull();
    await settle();
    expect(files.size).toBe(0);
  } finally {
    coverCacheEnabled.set(true, false);
    coverCacheMaxMb.set(512, false);
  }
});

test("color extraction shares the cold cover download and reads the saved image on a later visit", async () => {
  const { cache, files, requested } = await setup(() => png(redPng));
  const artwork = cache.request("palette-cover", 64)!;
  expect(cache.lookup("palette-cover", 64)).toBeNull();
  const cold = await cache.readBytes(artwork);
  expect(await CoverColors.dominant(cold!)).toEqual(RED);
  await settle();
  expect(files.size).toBe(1);

  const warm = await cache.readBytes(artwork);
  expect(await CoverColors.dominant(warm!)).toEqual(RED);
  expect(requested.length).toBe(1);
});

test("different servers can cache different artwork under the same cover id", async () => {
  const { cache, files, requested, servers } = await setup((url) =>
    png(new URL(url).hostname === "music.test" ? redPng : bluePng),
  );
  const load = () => {
    const artwork = cache.request("shared-cover-id", 64)!;
    return coverColor(artwork.key, () => cache.readBytes(artwork));
  };
  expect(await load()).toEqual(RED);
  await servers.addServer({ name: "Second", url: "other.test", username: "me", password: "pw", savePassword: false });
  expect(await load()).toEqual(BLUE);
  await settle();
  expect(requested.length).toBe(2);
  expect(files.size).toBe(2);
});

test("the color comes from a downloaded song's saved cover on disk, without the server", async () => {
  const { cache, requested } = await setup(() => png(redPng));
  const saved = new Map([["C:/data/downloads/s1/covers/downloaded-cover.img", png(bluePng)]]);
  const read = async (path: string) => {
    const bytes = saved.get(path);
    if (!bytes) throw new Error("missing file");
    return bytes;
  };
  const artwork = cache.request("downloaded-cover", 64)!;
  const rgb = await coverColor(artwork.key, () =>
    coverBytes(artwork, "C:/data/downloads/s1/covers/downloaded-cover.img", cache, read)
  );
  expect(rgb).toEqual(BLUE);
  expect(requested.length).toBe(0);

  // A saved cover that is gone falls back to the server.
  const missing = cache.request("missing-downloaded-cover", 64)!;
  const fallback = await coverColor(missing.key, () =>
    coverBytes(missing, "C:/data/downloads/s1/covers/missing.img", cache, read)
  );
  expect(fallback).toEqual(RED);
  expect(requested.length).toBe(1);
});

test("a copy that fails to load is dropped", async () => {
  const { cache } = await setup();
  cache.lookup("al1", 300);
  await settle();
  const hit = cache.lookup("al1", 300)!;
  cache.forget(hit);
  expect(cache.stats().files).toBe(0);
});
