import { expect, open, test } from "nsh/test";

const ok = (extra: object = {}) => ({
  body: { "subsonic-response": { status: "ok", version: "1.16.1", ...extra } },
});

const network = {
  "GET https://music.test/rest/ping*": ok(),
  "GET https://music.test/rest/scrobble*": ok(),
  "GET https://music.test/rest/getAlbumList2*": ok({
    albumList2: { album: [{ id: "al1", name: "Blue Album", artist: "Kanso Band", coverArt: "al1" }] },
  }),
  "GET https://music.test/rest/getAlbum?*": ok({
    album: {
      id: "al1",
      name: "Blue Album",
      artist: "Kanso Band",
      song: [
        { id: "s1", title: "First Song", duration: 200, track: 1, suffix: "mp3" },
        { id: "s2", title: "Second Song", duration: 180, track: 2, suffix: "mp3" },
      ],
    },
  }),
  "GET https://music.test/rest/getCoverArt*": { status: 404 },
  "GET https://music.test/rest/getLyricsBySongId*": ok({
    lyricsList: {
      structuredLyrics: [
        { lang: "ja", synced: true, line: [{ start: 0, value: "音楽が好き" }, { start: 5000, value: "Second line" }] },
      ],
    },
  }),
  "GET https://music.test/rest/stream*": { body: "" },
};

test("connects to a server, opens an album and plays a song", async () => {
  const app = await open("./App.tsx", { network });
  await app.waitFor("id:server-url");
  await app.type("id:server-url", "music.test");
  await app.type("id:server-username", "me");
  await app.type("id:server-password", "pw");
  await app.press("id:server-submit");

  await app.waitFor("text:Blue Album");
  await app.press("id:newest-album-al1");
  await app.waitFor("text:Second Song");
  await app.press("id:song-s1");

  await app.waitFor("id:player-bar");
  const opens = () => app.audio().filter((call) => call.command === "open").map((call) => call.src);
  expect(opens()[0]).toContain("/rest/stream");
  expect(opens()[0]).toContain("id=s1");

  // The song ends: the next one in the album plays.
  await app.endAudio();
  await app.waitUntil(() => opens().length === 2);
  expect(opens()[1]).toContain("id=s2");
  await app.waitFor("id:player-bar >> text:Second Song");

  await app.press("id:player-toggle");
  expect(app.audio().some((call) => call.command === "pause")).toBe(true);

  // Space plays and pauses, even right after a click on the toggle.
  const count = (command: string) => app.audio().filter((call) => call.command === command).length;
  const resumes = count("resume");
  await app.keyboard.press("space");
  await app.waitUntil(() => count("resume") === resumes + 1);
  const pauses = count("pause");
  await app.keyboard.press("space");
  await app.waitUntil(() => count("pause") === pauses + 1);

  // Full screen player: lyrics, then the queue.
  await app.press("id:player-open");
  await app.waitFor("id:now-playing");
  await app.press("id:now-playing-lyrics");
  await app.waitFor("text:音楽が好き");
  await app.press("id:now-playing-queue");
  await app.waitFor("id:queue >> text:First Song");
  await app.press("id:queue >> text:First Song");
  await app.waitUntil(() => opens().length === 3);
  expect(opens()[2]).toContain("id=s1");
});

test("plain lyrics appear before optional Japanese readings", async () => {
  const app = await open("./App.tsx", {
    network,
    storage: { "kanso:phoneticLyrics": "true" },
    clock: {},
  });
  await app.waitFor("id:server-url");
  await app.type("id:server-url", "music.test");
  await app.type("id:server-username", "me");
  await app.type("id:server-password", "pw");
  await app.press("id:server-submit");
  await app.waitFor("id:newest-album-al1");
  await app.press("id:newest-album-al1");
  await app.waitFor("id:song-s1");
  await app.press("id:song-s1");
  await app.press("id:player-open");
  await app.press("id:now-playing-lyrics");
  await app.waitFor("text:音楽が好き");
  expect(app.shows("text:ongaku ga suki")).toBe(false);
  await app.waitFor("text:ongaku ga suki", { timeout: 8000 });
  expect(app.shows("text:音楽が好き")).toBe(true);
}, 30000);

test("Windows setup uses the integrated title bar", async () => {
  const app = await open("./App.tsx", { platform: "windows", width: 360, height: 640 });
  await app.waitFor("id:server-url");
  await app.waitFor("id:window-header >> text:Kanso");
  const header = app.layout("id:window-header");
  expect(header?.y).toBe(0);
  expect(header?.height).toBe(44);
});

test("shows the error for a wrong password", async () => {
  const app = await open("./App.tsx", {
    network: {
      "GET https://music.test/rest/ping*": {
        body: { "subsonic-response": { status: "failed", error: { code: 40, message: "Wrong" } } },
      },
    },
  });
  await app.waitFor("id:server-url");
  await app.type("id:server-url", "music.test");
  await app.type("id:server-username", "me");
  await app.type("id:server-password", "bad");
  await app.press("id:server-submit");
  await app.waitFor("id:server-error");
  expect(app.texts().some((text) => text.toLowerCase().includes("password"))).toBe(true);
});

test("a fresh install starts in English and the setup page can switch language", async () => {
  const app = await open("./App.tsx", { locale: "th-TH", width: 1280, height: 800 });
  await app.waitFor("text:Connect your music server");

  // On a wide window the card floats in the middle of the backdrop.
  const card = app.layout("id:setup-card");
  expect(card).not.toBeNull();
  expect(card!.width).toBeLessThan(1280);
  expect(Math.abs(card!.x + card!.width / 2 - 640)).toBeLessThan(2);
  expect(Math.abs(card!.y + card!.height / 2 - 400)).toBeLessThan(40);

  await app.press("id:setup-language");
  await app.press("id:setup-language-option-th");
  await app.waitFor("text:เพิ่มเซิร์ฟเวอร์แรกเพื่อเริ่มฟังเพลง");
  await app.waitUntil(() => app.storage()["kanso:locale"] === '"th"');
});

test("the setup card fills a phone screen", async () => {
  const app = await open("./App.tsx", { platform: "android", width: 390, height: 844 });
  await app.waitFor("id:setup-card");
  const card = app.layout("id:setup-card");
  expect(card?.x).toBe(0);
  expect(card?.width).toBe(390);
  expect(card!.height).toBeGreaterThanOrEqual(844 - 1);
});
