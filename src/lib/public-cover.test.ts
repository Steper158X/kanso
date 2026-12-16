import { expect, test } from "nsh/test";
import { findPublicCover, normalizeName, type CoverFetch } from "./public-cover";

const MBID = "1f9e1b25-0a4b-4d3d-9b55-6bd5bb3c9a01";
const reply = (status: number, body: unknown = null) => ({ ok: status === 200, status, json: async () => body });

function fake(routes: Record<string, ReturnType<typeof reply>>) {
  const urls: string[] = [];
  const get: CoverFetch = async (url) => {
    urls.push(url);
    const route = Object.keys(routes).find((prefix) => url.startsWith(prefix));
    return route ? routes[route] : reply(404);
  };
  return { get, urls };
}

const itunesAlbum = {
  results: [
    { artistName: "Someone Else", collectionName: "Idol", artworkUrl100: "https://is1.example/a/100x100bb.jpg" },
    { artistName: "YOASOBI", collectionName: "Idol - Single", artworkUrl100: "https://is1.example/b/100x100bb.jpg" },
  ],
};

test("takes the Cover Art Archive's front cover by MusicBrainz ID", async () => {
  const net = fake({ "https://coverartarchive.org/release/": reply(200, { images: [{ front: true }] }) });
  const cover = await findPublicCover({ artist: "YOASOBI", album: "Idol", musicBrainzId: MBID }, net.get);
  expect(cover).toBe(`https://coverartarchive.org/release/${MBID}/front-500`);
  expect(net.urls).toEqual([`https://coverartarchive.org/release/${MBID}`]);
});

test("falls back to iTunes, matching artist and album", async () => {
  const net = fake({
    "https://coverartarchive.org/release/": reply(200, { images: [{ front: false }] }),
    "https://itunes.apple.com/search?": reply(200, itunesAlbum),
  });
  const cover = await findPublicCover({ artist: "YOASOBI", album: "Idol", musicBrainzId: MBID }, net.get);
  expect(cover).toBe("https://is1.example/b/600x600bb.jpg");
  expect(net.urls[1]).toContain("entity=album");
});

test("goes straight to iTunes without a MusicBrainz ID", async () => {
  const net = fake({ "https://itunes.apple.com/search?": reply(200, itunesAlbum) });
  expect(await findPublicCover({ artist: "YOASOBI", album: "Idol" }, net.get)).toBe("https://is1.example/b/600x600bb.jpg");
  expect(net.urls).toHaveLength(1);
});

test("no cover when nothing matches or the network fails", async () => {
  const none = fake({ "https://itunes.apple.com/search?": reply(200, { results: [itunesAlbum.results[0]] }) });
  expect(await findPublicCover({ artist: "YOASOBI", album: "Other" }, none.get)).toBe(null);
  const broken: CoverFetch = async () => {
    throw new Error("offline");
  };
  expect(await findPublicCover({ artist: "YOASOBI", album: "Idol", musicBrainzId: MBID }, broken)).toBe(null);
  expect(await findPublicCover({ artist: "YOASOBI" }, none.get)).toBe(null);
});

test("names compare without case, punctuation or an edition note", () => {
  expect(normalizeName("The Book (Deluxe Edition)")).toBe(normalizeName("the book"));
  expect(normalizeName("Idol - Single")).toBe("idol");
  expect(normalizeName("アイドル")).toBe("アイドル");
});
