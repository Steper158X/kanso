import { afterEach, expect, test } from "nsh/test";
import { md5 } from "./md5";
import {
  CLIENT_NAME,
  normalizeServerUrl,
  SubsonicClient,
  SubsonicError,
  subsonicErrorKey,
} from "./subsonic";

const realFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = realFetch;
});

/** Answers every request with `body` and records what was asked. */
function stubFetch(body: unknown, status = 200) {
  const calls: { url: string; init?: RequestInit }[] = [];
  globalThis.fetch = (async (input: any, init?: RequestInit) => {
    calls.push({ url: String(input), init });
    return new Response(JSON.stringify(body), { status });
  }) as typeof fetch;
  return calls;
}

const client = () =>
  new SubsonicClient({ url: "music.example.com/nd/", username: "me", password: "pw" });

test("normalizes server URLs", () => {
  expect(normalizeServerUrl(" music.example.com ")).toBe("https://music.example.com");
  expect(normalizeServerUrl("http://host:4533/nd/?x=1#y")).toBe("http://host:4533/nd");
  expect(() => normalizeServerUrl("")).toThrow();
  expect(() => normalizeServerUrl("ftp://host")).toThrow();
});

test("signs URLs with a salted token", () => {
  const url = new URL(client().streamUrl("song1", { maxBitRate: 320, format: "raw" }));
  expect(url.origin + url.pathname).toBe("https://music.example.com/nd/rest/stream");
  const salt = url.searchParams.get("s") ?? "";
  expect(url.searchParams.get("t")).toBe(md5("pw" + salt));
  expect(url.searchParams.get("u")).toBe("me");
  expect(url.searchParams.get("c")).toBe(CLIENT_NAME);
  // Saved queues show it as `changedBy`, so it names the platform.
  expect(CLIENT_NAME.startsWith("Kanso (")).toBe(true);
  expect(url.searchParams.get("maxBitRate")).toBe("320");
  expect(url.searchParams.get("format")).toBe(null);
});

test("cover URLs are stable per client", () => {
  const c = client();
  expect(c.coverUrl("al-1")).toBe(c.coverUrl("al-1"));
});

test("parses a Subsonic response", async () => {
  const calls = stubFetch({
    "subsonic-response": {
      status: "ok",
      albumList2: { album: [{ id: "a1", name: "One" }] },
    },
  });
  const albums = await client().getAlbumList2("newest", 10);
  expect(albums.length).toBe(1);
  expect(albums[0].name).toBe("One");
  const url = new URL(calls[0].url);
  expect(url.pathname).toBe("/nd/rest/getAlbumList2");
  expect(url.searchParams.get("type")).toBe("newest");
  expect(url.searchParams.get("f")).toBe("json");
});

test("posts long id lists as a form body", async () => {
  const calls = stubFetch({
    "subsonic-response": { status: "ok", playlist: { id: "p1", name: "Mix" } },
  });
  await client().createPlaylist("Mix", ["s1", "s2"]);
  expect(calls[0].init?.method).toBe("POST");
  expect(String(calls[0].init?.body)).toContain("songId=s1&songId=s2");
  expect(calls[0].url).not.toContain("?");
});

test("maps API and HTTP errors", async () => {
  stubFetch({
    "subsonic-response": {
      status: "failed",
      error: { code: 40, message: "Wrong username or password" },
    },
  });
  let error: unknown;
  try {
    await client().ping();
  } catch (e) {
    error = e;
  }
  expect(error instanceof SubsonicError).toBe(true);
  expect(subsonicErrorKey(error)).toBe("error.authFailed");

  stubFetch({}, 500);
  try {
    await client().ping();
  } catch (e) {
    error = e;
  }
  expect((error as SubsonicError).code).toBe(500);
});

test("synced lyrics apply the server's offset", async () => {
  stubFetch({
    "subsonic-response": {
      status: "ok",
      lyricsList: {
        structuredLyrics: [
          { lang: "en", synced: true, offset: 500, line: [{ start: 200, value: "a" }, { start: 4000, value: "b" }] },
        ],
      },
    },
  });
  const lyrics = await client().getLyricsBySongId("s1");
  expect(lyrics?.lines.map((line) => line.start)).toEqual([0, 3.5]);
});

test("word stamps a server leaves in synced lines become word timings", async () => {
  stubFetch({
    "subsonic-response": {
      status: "ok",
      lyricsList: {
        structuredLyrics: [
          { lang: "en", synced: true, offset: 500, line: [{ start: 2000, value: "<00:02.00>Hello <00:03.00>world" }] },
        ],
      },
    },
  });
  const lyrics = await client().getLyricsBySongId("s1");
  expect(lyrics?.lines[0]).toEqual({
    start: 1.5,
    value: "Hello world",
    words: [{ start: 1.5, text: "Hello " }, { start: 2.5, text: "world" }],
  });
});

test("lists internet radio stations and sends station changes", async () => {
  const calls = stubFetch({
    "subsonic-response": {
      status: "ok",
      internetRadioStations: {
        internetRadioStation: [
          { id: "1", name: "Jazz FM", streamUrl: "https://jazz.example/live", homePageUrl: "https://jazz.example" },
          { id: 2, name: "", streamUrl: "http://plain.example/stream" },
          { id: "3", name: "No stream" },
        ],
      },
    },
  });
  const c = client();
  const stations = await c.getInternetRadioStations();
  expect(stations).toEqual([
    { id: "1", name: "Jazz FM", streamUrl: "https://jazz.example/live", homePageUrl: "https://jazz.example" },
    { id: "2", name: "http://plain.example/stream", streamUrl: "http://plain.example/stream" },
  ]);

  await c.createInternetRadioStation({ name: "New", streamUrl: "https://new.example/s", homePageUrl: "https://new.example" });
  await c.updateInternetRadioStation("1", { name: "Jazz", streamUrl: "https://jazz.example/hq" });
  await c.deleteInternetRadioStation("2");
  const [create, update, remove] = calls.slice(1).map((call) => new URL(call.url));
  expect(create.pathname).toBe("/nd/rest/createInternetRadioStation");
  expect(create.searchParams.get("streamUrl")).toBe("https://new.example/s");
  expect(create.searchParams.get("homepageUrl")).toBe("https://new.example");
  expect(update.pathname).toBe("/nd/rest/updateInternetRadioStation");
  expect(update.searchParams.get("id")).toBe("1");
  expect(update.searchParams.get("homepageUrl")).toBe(null);
  expect(remove.searchParams.get("id")).toBe("2");
});
