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
  const app = await open("./App.tsx", { storage: { "kanso:welcome": '"done"' }, network });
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

test("plain lyrics show, then optional Japanese readings join them", async () => {
  const app = await open("./App.tsx", {
    network,
    storage: { "kanso:welcome": '"done"', "kanso:phoneticLyrics": "true" },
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
  await app.waitFor("text:ongaku ga suki", { timeout: 8000 });
  expect(app.shows("text:音楽が好き")).toBe(true);
}, 30000);

test("Windows setup uses the integrated title bar", async () => {
  const app = await open("./App.tsx", { storage: { "kanso:welcome": '"done"' }, platform: "windows", width: 360, height: 640 });
  await app.waitFor("id:server-url");
  await app.waitFor("id:window-header >> text:Kanso");
  const header = app.layout("id:window-header");
  expect(header?.y).toBe(0);
  expect(header?.height).toBe(44);
});

test("shows the error for a wrong password", async () => {
  const app = await open("./App.tsx", {
    storage: { "kanso:welcome": '"done"' },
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
  const app = await open("./App.tsx", { storage: { "kanso:welcome": '"done"' }, locale: "th-TH", width: 1280, height: 800 });
  await app.waitFor("text:Connect your music server");

  // On a wide window the form is centered beside the cover.
  const cover = app.layout("id:setup-cover")!;
  const card = app.layout("id:setup-card")!;
  const right = cover.x + cover.width;
  expect(card.x).toBeGreaterThanOrEqual(right);
  expect(Math.abs(card.x + card.width / 2 - (right + 1280) / 2)).toBeLessThan(2);

  await app.press("id:setup-language");
  await app.press("id:setup-language-option-th");
  await app.waitFor("text:เชื่อมต่อเซิร์ฟเวอร์เพลงของคุณ");
  await app.waitUntil(() => app.storage()["kanso:locale"] === '"th"');
});

test("a phone shows only the form, across its width", async () => {
  const app = await open("./App.tsx", { storage: { "kanso:welcome": '"done"' }, platform: "android", width: 390, height: 844 });
  await app.waitFor("id:setup-card");
  const card = app.layout("id:setup-card");
  expect(card?.x).toBe(20);
  expect(card?.width).toBe(350);
  expect(app.shows("id:setup-cover")).toBe(false);
});

test("the login page fits every window without scrolling, in every language and with an error", async () => {
  for (const locale of ["en", "th", "zh", "es", "pt", "de", "fr"]) {
    const app = await open("./App.tsx", { platform: "windows", width: 1200, height: 780, storage: { "kanso:locale": JSON.stringify(locale) } });
    await app.waitFor("id:server-submit");
    await app.press("id:server-submit");
    await app.waitFor("id:server-error");
    for (const [width, height] of [[1200, 780], [840, 640], [839, 640], [360, 640]]) {
      await app.setViewport(width, height);
      const button = app.layout("id:server-submit")!;
      expect(`${locale} ${width}: ${button.y + button.height <= height}`).toBe(`${locale} ${width}: true`);
      const card = app.layout("id:setup-card")!;
      expect(`${locale} ${width}: ${card.y + card.height <= height}`).toBe(`${locale} ${width}: true`);
      // Nothing to scroll: a wheel leaves the form where it is.
      await app.wheel("id:setup-scroll", { y: 200 });
      expect(app.layout("id:setup-card")!.y).toBe(card.y);
    }
  }
});

test("online lyrics light up word by word as the song plays", async () => {
  const lyricsfile = [
    "lines:",
    "- text: Hello world",
    "  start_ms: 0",
    "  words:",
    "  - text: 'Hello '",
    "    start_ms: 0",
    "  - text: world",
    "    start_ms: 30000",
  ].join("\n");
  const app = await open("./App.tsx", {
    network: {
      ...network,
      "GET https://music.test/rest/getAlbum?*": ok({
        album: { id: "al1", name: "Blue Album", song: [{ id: "s1", title: "First Song", artist: "Kanso Band", duration: 200 }] },
      }),
      "GET https://music.test/rest/getLyricsBySongId*": ok(),
      "GET https://music.test/rest/getLyrics?*": ok(),
      "GET https://lrclib.net/api/get?*": { body: { hasWordSync: true, lyricsfile, syncedLyrics: "[00:00.00]Hello world" } },
    },
    storage: { "kanso:welcome": '"done"', "kanso:lrclibLyrics": "true" },
    clock: {},
  });
  await app.waitFor("id:server-url");
  await app.type("id:server-url", "music.test");
  await app.type("id:server-username", "me");
  await app.type("id:server-password", "pw");
  await app.press("id:server-submit");
  await app.press("id:newest-album-al1");
  await app.press("id:song-s1");
  await app.press("id:player-open");
  await app.press("id:now-playing-lyrics");
  await app.waitFor("text:Hello world");
  const color = (text: string) => app.spanStyle(`id:now-playing >> text:${text}`).color;
  expect(color("world")).not.toBe(color("Hello "));
  await app.waitUntil(() => color("world") === color("Hello "), { timeout: 40000 });
}, 30000);

test("NetEase lyrics light up word by word when only it is turned on", async () => {
  const app = await open("./App.tsx", {
    network: {
      ...network,
      "GET https://music.test/rest/getAlbum?*": ok({
        album: { id: "al1", name: "Blue Album", song: [{ id: "s1", title: "First Song", artist: "Kanso Band", duration: 200 }] },
      }),
      "GET https://music.test/rest/getLyricsBySongId*": ok(),
      "GET https://music.test/rest/getLyrics?*": ok(),
      "GET https://music.163.com/api/search/get?*": {
        body: { result: { songs: [{ id: 7, name: "First Song", duration: 200000, artists: [{ name: "Kanso Band" }] }] } },
      },
      "GET https://music.163.com/api/song/lyric/v1?*": {
        body: { yrc: { lyric: "[0,40000](0,1000,0)Hello (30000,1000,0)world" } },
      },
    },
    storage: { "kanso:welcome": '"done"', "kanso:neteaseLyrics": "true" },
    clock: {},
  });
  await app.waitFor("id:server-url");
  await app.type("id:server-url", "music.test");
  await app.type("id:server-username", "me");
  await app.type("id:server-password", "pw");
  await app.press("id:server-submit");
  await app.press("id:newest-album-al1");
  await app.press("id:song-s1");
  await app.press("id:player-open");
  await app.press("id:now-playing-lyrics");
  await app.waitFor("text:Hello world");
  const color = (text: string) => app.spanStyle(`id:now-playing >> text:${text}`).color;
  expect(color("world")).not.toBe(color("Hello "));
}, 30000);

test("static lyrics show every line plainly, also for a saved Off", async () => {
  const synced = (storage: Record<string, string>) =>
    open("./App.tsx", {
      network: {
        ...network,
        "GET https://music.test/rest/getAlbum?*": ok({
          album: { id: "al1", name: "Blue Album", song: [{ id: "s1", title: "First Song", artist: "Kanso Band", duration: 200 }] },
        }),
        "GET https://music.test/rest/getLyricsBySongId*": ok({
          lyricsList: {
            structuredLyrics: [
              { lang: "en", synced: true, line: [{ start: 0, value: "First line" }, { start: 60000, value: "Second line" }] },
            ],
          },
        }),
      },
      storage: { "kanso:welcome": '"done"', ...storage },
      clock: {},
    });
  const play = async (app: Awaited<ReturnType<typeof synced>>) => {
    await app.waitFor("id:server-url");
    await app.type("id:server-url", "music.test");
    await app.type("id:server-username", "me");
    await app.type("id:server-password", "pw");
    await app.press("id:server-submit");
    await app.press("id:newest-album-al1");
    await app.press("id:song-s1");
    await app.press("id:player-open");
    await app.press("id:now-playing-lyrics");
    await app.waitFor("text:Second line");
  };

  // Karaoke dims the line not sung yet.
  const karaoke = await synced({});
  await play(karaoke);
  await karaoke.waitUntil(() => (karaoke.viewStyle("id:lyrics-line-1")?.opacity ?? 1) < 0.9);

  // Off, as 0.0.4 betas saved it, is the static mode: the button stays and no line is dimmed.
  const still = await synced({ "kanso:lyricsMode": '"off"' });
  await play(still);
  expect(still.viewStyle("id:lyrics-line-1")?.opacity ?? 1).toBe(1);
  expect(still.viewStyle("id:lyrics-line-0")?.opacity ?? 1).toBe(1);
}, 40000);

/** A long line: guessed word timings would take many seconds to light it. */
const FIRST = "alpha bravo charlie delta echo foxtrot golf hotel india juliett kilo lima mike november oscar papa quebec romeo sierra tango uniform victor whiskey xray yankee zed";

test("each lyrics mode shows only the timing the lyrics have", async () => {
  const lyricsWith = (storage: Record<string, string>, synced: boolean) =>
    open("./App.tsx", {
      network: {
        ...network,
        "GET https://music.test/rest/getAlbum?*": ok({
          album: { id: "al1", name: "Blue Album", song: [{ id: "s1", title: "First Song", artist: "Kanso Band", duration: 200 }] },
        }),
        "GET https://music.test/rest/getLyricsBySongId*": ok({
          lyricsList: {
            structuredLyrics: [
              synced
                ? { lang: "en", synced: true, line: [{ start: 0, value: FIRST }, { start: 60000, value: "Second line" }] }
                : { lang: "en", synced: false, line: [{ value: FIRST }, { value: "Second line" }] },
            ],
          },
        }),
      },
      storage: { "kanso:welcome": '"done"', ...storage },
      clock: {},
    });
  const play = async (app: Awaited<ReturnType<typeof lyricsWith>>) => {
    await app.waitFor("id:server-url");
    await app.type("id:server-url", "music.test");
    await app.type("id:server-username", "me");
    await app.type("id:server-password", "pw");
    await app.press("id:server-submit");
    await app.press("id:newest-album-al1");
    await app.press("id:song-s1");
    await app.press("id:player-open");
    await app.press("id:now-playing-lyrics");
    await app.waitFor("text:Second line");
  };

  // Karaoke with line timestamps only lights the sung line as a whole: no word timing is guessed.
  const lineOnly = await lyricsWith({}, true);
  await play(lineOnly);
  await lineOnly.waitUntil(() => (lineOnly.viewStyle("id:lyrics-line-1")?.opacity ?? 1) < 0.9);
  // The whole line lit together, where guessed timings would still be lighting it a word at a time.
  const color = (text: string) => lineOnly.spanStyle(`id:lyrics-line-0 >> text:${text}`).color;
  expect(color("zed")).toBe(color("alpha "));

  // Karaoke and line with unsynced lyrics show them static, no line dimmed, and keep the chosen mode.
  for (const mode of ["karaoke", "line"]) {
    const plain = await lyricsWith({ "kanso:lyricsMode": `"${mode}"` }, false);
    await play(plain);
    expect(plain.viewStyle("id:lyrics-line-1")?.opacity ?? 1).toBe(1);
    expect(plain.storage()["kanso:lyricsMode"]).toBe(`"${mode}"`);
  }
}, 60000);

test("big cover style fills the left side beside the lyrics, and centers the artwork without them", async () => {
  const app = await open("./App.tsx", {
    network,
    width: 1280,
    height: 800,
    storage: { "kanso:welcome": '"done"', "kanso:nowPlayingStyle": "\"cover\"" },
  });
  await app.waitFor("id:server-url");
  await app.type("id:server-url", "music.test");
  await app.type("id:server-username", "me");
  await app.type("id:server-password", "pw");
  await app.press("id:server-submit");
  await app.waitFor("id:newest-album-al1");
  await app.press("id:newest-album-al1");
  await app.press("id:song-s1");
  await app.press("id:player-open");
  await app.waitFor("id:now-playing-big-cover");
  const aside = () => app.viewStyle("id:now-playing-cover-aside")?.opacity;
  expect(aside()).toBe(0);

  await app.press("id:now-playing-lyrics");
  await app.waitFor("text:音楽が好き");
  expect(aside()).toBe(1);

  await app.press("id:now-playing-lyrics");
  await app.waitUntil(() => aside() === 0);
  expect(app.shows("id:now-playing-big-cover")).toBe(true);
  expect(app.shows("id:now-playing-big-title")).toBe(false);
});

test("big cover style shows the song info when it is turned on", async () => {
  const app = await open("./App.tsx", {
    network,
    width: 1280,
    height: 800,
    storage: { "kanso:welcome": '"done"', "kanso:nowPlayingStyle": "\"cover\"", "kanso:bigCoverTitle": "true" },
  });
  await app.waitFor("id:server-url");
  await app.type("id:server-url", "music.test");
  await app.type("id:server-username", "me");
  await app.type("id:server-password", "pw");
  await app.press("id:server-submit");
  await app.waitFor("id:newest-album-al1");
  await app.press("id:newest-album-al1");
  await app.press("id:song-s1");
  await app.press("id:player-open");
  await app.waitFor("id:now-playing-big-title");
});

test("the tilt style lights the full-screen cover under the pointer, and classic stays still", async () => {
  const start = async (style: string) => {
    const app = await open("./App.tsx", {
      network,
      platform: "windows",
      width: 1280,
      height: 800,
      storage: { "kanso:welcome": '"done"', "kanso:nowPlayingStyle": JSON.stringify(style) },
    });
    await app.waitFor("id:server-url");
    await app.type("id:server-url", "music.test");
    await app.type("id:server-username", "me");
    await app.type("id:server-password", "pw");
    await app.press("id:server-submit");
    await app.waitFor("id:newest-album-al1");
    await app.press("id:newest-album-al1");
    await app.press("id:song-s1");
    await app.press("id:player-open");
    await app.waitFor("id:now-playing");
    return app;
  };

  const app = await start("tilt");
  await app.waitFor("id:now-playing-tilt");
  const light = () => app.viewStyle("id:now-playing-tilt-light")?.opacity;
  expect(light()).toBe(0);
  await app.hover("id:now-playing-tilt");
  expect(light()).toBe(1);
  await app.hover("id:now-playing-close");
  expect(light()).toBe(0);

  const classic = await start("classic");
  expect(classic.shows("id:now-playing-tilt")).toBe(false);
});
