import { afterEach, expect, test } from "nsh/test";
import { createSearchPagination, type SearchScope } from "./search-pagination";
import { SubsonicClient } from "./subsonic";

type Pending = { url: URL; reply(result?: object, status?: number): void };
const requests: Pending[] = [];
const realFetch = globalThis.fetch;
globalThis.fetch = ((input: any) => new Promise<Response>((resolve) => {
  requests.push({
    url: new URL(String(input)),
    reply(result = {}, status = 200) {
      resolve(new Response(JSON.stringify({
        "subsonic-response": { status: "ok", searchResult3: result },
      }), { status }));
    },
  });
})) as typeof fetch;

let active: ReturnType<typeof createSearchPagination>[] = [];
afterEach(() => {
  for (const search of active) search.dispose();
  active = [];
  const extra = requests.length;
  requests.length = 0;
  expect(extra).toBe(0);
});

const client = (host = "music.test") =>
  new SubsonicClient({ url: `https://${host}`, username: "listener", password: "secret" });
const flush = () => new Promise((resolve) => setTimeout(resolve, 0));
const items = (start: number, count: number) =>
  Array.from({ length: count }, (_, i) => ({ id: String(start + i) }));
const next = () => {
  expect(requests.length).toBeGreaterThan(0);
  return requests.shift()!;
};
const params = ({ url }: Pending, expected: Record<string, unknown>) => {
  expect(url.pathname).toBe("/rest/search3");
  for (const [key, value] of Object.entries(expected)) {
    expect(url.searchParams.get(key)).toBe(value == null ? null : String(value));
  }
};
const start = () => {
  const search = createSearchPagination({ client: client(), term: "blue" });
  active.push(search);
  return search;
};
const pages = (search: ReturnType<typeof start>) => {
  const state = search.state();
  if (state?.status !== "ready") throw new Error(`not ready: ${state?.status}`);
  return state.pages;
};

test("loads beyond 25, advances by raw count and leaves other categories alone", async () => {
  const search = start();
  const initial = next();
  params(initial, { query: "blue", songCount: 25, albumCount: 25, artistCount: 25, songOffset: null });
  initial.reply({ song: items(1, 25), album: items(100, 1) });
  await flush();
  expect(pages(search).artists.items.length).toBe(0);
  expect(pages(search).artists.status).toBe("done");
  await search.loadMore("artists");
  expect(requests.length).toBe(0);

  const loading = search.loadMore("songs");
  expect(pages(search).songs.items.length).toBe(25);
  expect(pages(search).songs.status).toBe("loading");
  await search.loadMore("songs");
  const second = next();
  params(second, { query: "blue", songOffset: 25, songCount: 25, albumCount: 0, artistCount: 0, albumOffset: null });
  expect(requests.length).toBe(0);
  second.reply({ song: items(25, 8), album: items(999, 1) });
  await loading;
  expect(pages(search).songs.items).toEqual(items(1, 32));
  expect(pages(search).albums.items).toEqual(items(100, 1));

  const last = search.loadMore("songs");
  const third = next();
  params(third, { songOffset: 33 });
  third.reply();
  await last;
  expect(pages(search).songs.status).toBe("done");
  expect(pages(search).songs.items.length).toBe(32);
  await search.loadMore("songs");
});

test("keeps probing short capped pages and stops if the server ignores offsets", async () => {
  const search = start();
  next().reply({ artist: items(1, 4) });
  await flush();
  const more = search.loadMore("artists");
  const second = next();
  params(second, { artistOffset: 4, artistCount: 25, albumCount: 0, songCount: 0 });
  second.reply({ artist: items(5, 4) });
  await more;
  const repeat = search.loadMore("artists");
  const third = next();
  params(third, { artistOffset: 8 });
  third.reply({ artist: items(1, 4).reverse() });
  await repeat;
  expect(pages(search).artists.items).toEqual(items(1, 8));
  expect(pages(search).artists.status).toBe("done");
  await search.loadMore("artists");
});

test("retries a failed page at the same offset and merges independent requests", async () => {
  const search = start();
  next().reply({ album: items(1, 2), song: items(3, 2) });
  await flush();
  const albums = search.loadMore("albums");
  const albumRequest = next();
  params(albumRequest, { albumOffset: 2, albumCount: 25, songCount: 0, artistCount: 0 });
  const songs = search.loadMore("songs");
  next().reply({ song: items(5, 2) });
  await songs;
  albumRequest.reply({}, 500);
  await albums;
  expect(pages(search).albums.status).toBe("error");
  expect(pages(search).albums.items).toEqual(items(1, 2));

  const retry = search.loadMore("albums");
  const retryRequest = next();
  params(retryRequest, { albumOffset: 2 });
  retryRequest.reply({ album: items(3, 1) });
  await retry;
  expect(pages(search).albums.items).toEqual(items(1, 3));
  expect(pages(search).songs.items).toEqual(items(3, 4));
});

test("ignores old initial and pagination responses when the query or client changes", async () => {
  const search = start();
  const oldInitial = next();
  search.setScope({ ...search.scope()!, term: "new" });
  next().reply({ song: items(20, 1) });
  await flush();
  oldInitial.reply({ song: items(1, 10) });
  await flush();
  expect(pages(search).songs.items).toEqual(items(20, 1));

  const pending = search.loadMore("songs");
  const oldPage = next();
  search.setScope({ ...search.scope()!, client: client("second.test") } as SearchScope);
  const newInitial = next();
  expect(newInitial.url.hostname).toBe("second.test");
  expect(search.state()?.status).toBe("loading");
  newInitial.reply();
  await flush();
  oldPage.reply({ song: items(21, 1) });
  await pending;
  expect(pages(search).songs.items).toEqual([]);
  expect(pages(search).songs.status).toBe("done");
});

test("retries an initial failure and clears pending results when the query is emptied", async () => {
  const search = start();
  next().reply({}, 500);
  await flush();
  expect(search.state()?.status).toBe("error");
  const retry = search.retry();
  const pending = next();
  expect(search.state()?.status).toBe("loading");
  search.setScope(undefined);
  pending.reply({ song: items(1, 1) });
  await retry;
  expect(search.state()).toBeUndefined();
  globalThis.fetch = realFetch;
});
