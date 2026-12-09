import { expect, test } from "nsh/test";
import { createCoverCache } from "./cover-cache";
import { createServersStore } from "./servers";
import { coverCacheEnabled, coverCacheMaxDays, coverCacheMaxMb } from "./settings";

globalThis.fetch = (async () =>
  new Response(JSON.stringify({ "subsonic-response": { status: "ok" } }))) as typeof fetch;

const MB = 1024 * 1024;

async function setup(bytes = 3) {
  const servers = createServersStore();
  await servers.init();
  await servers.addServer({ name: "", url: "music.test", username: "me", password: "pw", savePassword: false });
  const files = new Map<string, number>();
  const requested: string[] = [];
  let clock = 1_000_000;
  const cache = createCoverCache({
    servers,
    root: "C:/data/covers",
    now: () => clock,
    fs: {
      mkdir: async () => undefined,
      writeFile: async (path: any, data: any) => void files.set(String(path), (data as Uint8Array).length),
      unlink: async (path: any) => void files.delete(String(path)),
    } as any,
    fetch: (async (input: any) => {
      requested.push(String(input));
      return new Response(new Uint8Array(bytes));
    }) as typeof fetch,
  });
  await cache.clear();
  return { cache, files, requested, advance: (ms: number) => (clock += ms) };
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

test("a copy that fails to load is dropped", async () => {
  const { cache } = await setup();
  cache.lookup("al1", 300);
  await settle();
  const hit = cache.lookup("al1", 300)!;
  cache.forget(hit);
  expect(cache.stats().files).toBe(0);
});
