import { expect, open, test } from "nsh/test";

const ok = (extra: object = {}) => ({
  body: { "subsonic-response": { status: "ok", version: "1.16.1", ...extra } },
});

const song = { id: "s1", title: "First Song", artist: "Kanso Band", artistId: "ar1", albumId: "al1", coverArt: "al1", album: "Blue Album", duration: 200, suffix: "mp3" };
const song2 = { id: "s2", title: "Second Song", artist: "Kanso Band", artistId: "ar1", albumId: "al1", album: "Blue Album", duration: 180, suffix: "mp3" };

const network = {
  "GET https://music.test/rest/ping*": ok(),
  "GET https://music.test/rest/scrobble*": ok(),
  "GET https://music.test/rest/getAlbumList2*": ok({ albumList2: { album: [] } }),
  "GET https://music.test/rest/getCoverArt*": { status: 404 },
  "GET https://music.test/rest/stream*": { body: "" },
  "GET https://music.test/rest/search3*": ok({
    searchResult3: {
      song: [song],
      album: [{ id: "al1", name: "Blue Album", artist: "Kanso Band" }],
      artist: [{ id: "ar1", name: "Kanso Band", albumCount: 1 }],
    },
  }),
  "GET https://music.test/rest/star*": ok(),
  "GET https://music.test/rest/setRating*": ok(),
  "GET https://music.test/rest/getStarred2*": ok({ starred2: { song: [], album: [], artist: [] } }),
  "GET https://music.test/rest/getUser*": ok({ user: { username: "me", adminRole: false } }),
  "GET https://music.test/rest/getPlaylists*": ok({
    playlists: { playlist: [{ id: "p1", name: "Mix", owner: "me", songCount: 1 }] },
  }),
  "GET https://music.test/rest/getPlaylist?*": ok({
    playlist: { id: "p1", name: "Mix", owner: "me", songCount: 1, entry: [song2] },
  }),
  "GET https://music.test/rest/updatePlaylist*": ok(),
  "GET https://music.test/rest/createPlaylist*": ok({ playlist: { id: "p9", name: "Covers", owner: "me" } }),
  "POST https://music.test/rest/createPlaylist*": ok({ playlist: { id: "p9", name: "Covers", owner: "me" } }),
  "GET https://music.test/rest/getSong?*": ok({ song: { ...song, contentType: "audio/mpeg", bitRate: 320, playCount: 7 } }),
  "POST https://music.test/rest/updatePlaylist*": ok(),
};

// MenuButton opens only on a desktop headless (phones show the system's menu).
async function connect(platform?: "windows", size: { width?: number; height?: number } = {}, extra: Record<string, unknown> = {}) {
  const app = await open("./App.tsx", { storage: { "kanso:welcome": '"done"' }, network: { ...network, ...extra }, platform, ...size });
  await app.waitFor("id:server-url");
  await app.type("id:server-url", "music.test");
  await app.type("id:server-username", "me");
  await app.type("id:server-password", "pw");
  await app.press("id:server-submit");
  await app.waitFor(size.width ? "id:side-search" : "id:tab-search");
  return app;
}

test("searches, plays, likes and adds a song to a playlist", async () => {
  const app = await connect("windows");
  await app.press("id:tab-search");
  await app.type("id:search-input", "first");
  await app.waitFor("id:song-s1");
  await app.waitFor("text:Kanso Band");
  await app.press("id:song-s1");
  await app.waitUntil(() => app.audio().some((call) => call.command === "open" && String(call.src).includes("id=s1")));

  // The heart shows while the pointer is over the row; the menu opens on a right click.
  await app.hover("id:track-s1");
  await app.press("id:like-s1");
  await app.waitUntil(() => app.requests().some((request) => request.url.includes("/rest/star") && request.url.includes("id=s1")));

  await app.rightClick("id:song-s1");
  await app.press("text:Add to playlist");
  await app.waitFor("id:add-to-p1");
  await app.press("id:add-to-p1");
  await app.waitUntil(() =>
    app.requests().some((request) => request.url.includes("updatePlaylist") && `${request.url}${request.body ?? ""}`.includes("s1")),
  );

  await app.rightClick("id:song-s1");
  await app.press("text:Song info");
  await app.waitFor("id:song-info >> text:320 kbps");
  expect(app.texts()).toContain("MP3 · audio/mpeg");
  await app.press("id:song-info >> text:Close");

  await app.rightClick("id:song-s1");
  await app.press("text:Rating");
  await app.press("text:4 stars");
  await app.waitUntil(() => app.requests().some((request) => request.url.includes("setRating") && request.url.includes("rating=4")));

  await app.rightClick("id:song-s1");
  await app.press("text:Share");
  await app.waitFor("id:share-create");
});

test("clearing search returns to the empty prompt", async () => {
  const app = await connect("windows");
  await app.press("id:tab-search");
  await app.type("id:search-input", "first");
  await app.waitFor("id:song-s1");
  await app.clear("id:search-input");
  await app.waitFor("text:Type something to search");
  expect(app.requests().filter(({ url }) => url.includes("/rest/search3")).length).toBe(1);
});

test("artist pictures are cornered like album covers, not round", async () => {
  const app = await connect("windows", {}, {
    "GET https://music.test/rest/getArtist?*": ok({ artist: { id: "ar1", name: "Kanso Band", album: [{ id: "al1", name: "Blue Album", artist: "Kanso Band" }] } }),
    "GET https://music.test/rest/getTopSongs?*": ok({ topSongs: { song: [song] } }),
    "GET https://music.test/rest/getAlbum?*": ok({ album: { id: "al1", name: "Blue Album", artist: "Kanso Band", song: [song] } }),
    "GET https://music.test/rest/getOpenSubsonicExtensions*": ok(),
  });
  await app.press("id:tab-search");
  await app.type("id:search-input", "first");
  await app.waitFor("id:song-s1");
  await app.press("id:search-tab-albums");
  await app.waitFor("id:album-al1-cover");
  const albumRow = app.viewStyle("id:album-al1-cover")!.cornerRadii;
  await app.press("id:search-tab-artists");
  await app.waitFor("id:artist-ar1-cover");
  const artistRow = app.viewStyle("id:artist-ar1-cover")!.cornerRadii;
  expect(artistRow).toEqual(albumRow);
  expect(artistRow![0]).toBeLessThan(app.layout("id:artist-ar1-cover")!.width / 2);

  await app.press("id:artist-ar1");
  await app.waitFor("id:artist-header-cover");
  const artistHeader = app.viewStyle("id:artist-header-cover")!.cornerRadii;
  expect(artistHeader![0]).toBeLessThan(app.layout("id:artist-header-cover")!.width / 2);
  await app.press("id:album-al1");
  await app.waitFor("id:album-header-cover");
  expect(artistHeader).toEqual(app.viewStyle("id:album-header-cover")!.cornerRadii);
});

test("the artist picture opens large like an album cover, and only when there is one", async () => {
  const artist = { id: "ar1", name: "Kanso Band", album: [{ id: "al1", name: "Blue Album", artist: "Kanso Band" }] };
  const routes = {
    "GET https://music.test/rest/getTopSongs?*": ok({ topSongs: { song: [song] } }),
    "GET https://music.test/rest/getOpenSubsonicExtensions*": ok(),
  };
  const openArtistPage = async (extra: object) => {
    const app = await connect("windows", {}, { ...routes, ...extra });
    await app.press("id:tab-search");
    await app.type("id:search-input", "first");
    await app.waitFor("id:song-s1");
    await app.press("id:search-tab-artists");
    await app.press("id:artist-ar1");
    await app.waitFor("id:artist-cover");
    return app;
  };

  const app = await openArtistPage({ "GET https://music.test/rest/getArtist?*": ok({ artist: { ...artist, coverArt: "ar-ar1" } }) });
  await app.press("id:artist-cover");
  await app.waitFor("id:cover-viewer");
  const large = app.layout("id:cover-viewer >> label:Kanso Band")!;
  expect(large.width).toBeGreaterThan(app.layout("id:artist-header-cover")!.width * 2);
  await app.keyboard.press("Escape");
  await app.waitUntil(() => !app.shows("id:cover-viewer"));

  const bare = await openArtistPage({ "GET https://music.test/rest/getArtist?*": ok({ artist }) });
  await expect(bare.press("id:artist-cover")).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
  expect(bare.shows("id:cover-viewer")).toBe(false);
});

test("All search results use two columns only when there is enough room", async () => {
  const app = await connect("windows", { width: 1280, height: 800 });
  await app.press("id:side-search");
  await app.type("id:search-input", "first");
  await app.waitFor("id:artist-ar1");

  const songs = app.layout("id:search-preview-songs")!;
  const albums = app.layout("id:search-preview-albums")!;
  const artist = app.layout("id:artist-ar1")!;
  const albumCard = app.layout("id:search-preview-albums >> id:album-al1")!;
  expect(albumCard.width).toBeLessThan(albums.width);
  expect(albums.x).toBeGreaterThanOrEqual(songs.x + songs.width);
  expect(albums.y).toBe(songs.y);
  expect(artist.y).toBeGreaterThanOrEqual(Math.max(songs.y + songs.height, albums.y + albums.height));

  await app.setViewport(850, 800);
  const stackedSongs = app.layout("id:search-preview-songs")!;
  const stackedAlbums = app.layout("id:search-preview-albums")!;
  expect(stackedAlbums.x).toBe(stackedSongs.x);
  expect(stackedAlbums.y).toBeGreaterThanOrEqual(stackedSongs.y + stackedSongs.height);

  await app.press("id:search-preview-albums >> text:See all");
  await app.waitFor("id:album-al1");
  expect(app.shows("id:search-preview-songs")).toBe(false);
});

test("library opens a playlist and settings", async () => {
  const app = await connect();
  expect(app.shows("id:window-header")).toBe(false);
  await app.press("id:tab-library");
  await app.press("id:library-playlists");
  await app.waitFor("id:playlist-p1");
  await app.press("id:playlist-p1");
  await app.waitFor("id:song-s2");
  await app.press("id:playlist-play");
  await app.waitUntil(() => app.audio().some((call) => call.command === "open" && String(call.src).includes("id=s2")));

  await app.press("id:tab-library");
  await app.press("id:library-settings");
  await app.waitFor("id:settings-menu");
  expect(app.shows("id:settings-content")).toBe(false);
  await app.press("id:settings-section-appearance");
  await app.waitFor("id:settings-content");
  expect(app.shows("id:settings-menu")).toBe(false);
  const primary = app.viewStyle("id:accent-green");
  await app.press("id:accent-green");
  expect(app.storage()["kanso:accent"]).toBe('"green"');
  expect(primary).not.toBeNull();
  await app.press("id:settings-font");
  await app.press("text:Prompt");
  await app.waitUntil(() => app.storage()["kanso:font"] === '"prompt"');
  await app.waitFor("id:settings-font >> text:Prompt");
  await app.waitUntil(() => !app.shows("id:settings-font-option-prompt"));

  await app.press("id:settings-back");
  await app.waitFor("id:settings-menu");
  await app.press("id:settings-section-lyrics");
  // Lyrics display starts on karaoke, which lights word timings as before.
  expect(app.storage()["kanso:lyricsMode"]).toBeUndefined();
  await app.waitFor("id:settings-lyrics-mode >> text:Karaoke, word by word");
  await app.press("id:settings-lyrics-mode");
  await app.press("id:settings-lyrics-mode-option-static");
  await app.waitUntil(() => app.storage()["kanso:lyricsMode"] === '"static"');
  await app.waitFor("id:settings-lyrics-mode >> text:Static");
  // The closing menu covers the rows under it until it has faded.
  await app.waitUntil(() => !app.shows("id:settings-lyrics-mode-option-static"));
  await app.press("id:settings-phonetic");
  await app.waitUntil(() => app.storage()["kanso:phoneticLyrics"] === "true");
  // Lyrics sources sit in a card of their own, both off until turned on.
  await app.waitFor("text:LYRICS SOURCES");
  expect(app.storage()["kanso:lrclibLyrics"]).toBeUndefined();
  await app.press("id:settings-lrclib-lyrics");
  await app.press("id:settings-netease-lyrics");
  await app.waitUntil(() => app.storage()["kanso:lrclibLyrics"] === "true" && app.storage()["kanso:neteaseLyrics"] === "true");
  await app.press("id:settings-close");
  await app.waitUntil(() => !app.shows("id:settings"));
  await app.waitFor("id:library-settings");
});

test("the phone Settings tab opens settings without leaving the current page", async () => {
  const app = await connect();
  await app.press("id:tab-search");
  await app.type("id:search-input", "first");
  await app.waitFor("id:song-s1");

  await app.press("id:tab-settings");
  await app.waitFor("id:settings-menu");
  await app.press("id:settings-close");
  await app.waitFor("id:song-s1");
  expect(app.value("id:search-input")).toBe("first");
  expect(app.accessibility("id:tab-search")?.selected).toBe(true);
});

test("desktop uses the sidebar when wide and tabs at phone size", async () => {
  const app = await connect("windows", { width: 1280, height: 800 });
  expect(app.shows("id:tab-home")).toBe(false);
  expect(app.shows("id:tab-settings")).toBe(false);
  await app.press("id:side-playlists");
  await app.waitFor("id:page-title >> text:Playlists");
  await app.waitFor("id:window-header >> text:Kanso");
  await app.press("id:playlist-p1");
  expect(app.shows("id:window-header >> id:nav-back")).toBe(false);
  await app.press("id:page-header >> id:nav-back");
  await app.waitFor("id:page-title >> text:Playlists");
  await app.press("id:playlist-p1");
  await app.press("id:playlist-play");
  await app.waitFor("id:window-header >> text:Second Song");
  await app.press("id:player-toggle");
  await app.waitFor("id:window-header >> text:Kanso");
  await app.press("id:player-toggle");
  await app.press("id:player-mute");
  await app.press("id:side-settings");
  await app.press("id:settings-font");
  await app.waitFor("text:Sarabun");
  const systemFont = app.layout("id:settings-font-option-system");
  const sarabun = app.layout("id:settings-font-option-sarabun");
  expect(systemFont?.width ?? 0).toBeGreaterThan(120);
  expect(systemFont?.height).toBe(sarabun?.height);
  await app.press("text:Sarabun");
  await app.waitUntil(() => app.storage()["kanso:font"] === '"sarabun"');
  await app.waitFor("text:Sarabun");
  await app.press("id:settings-close");
  await app.waitFor("label:Unmute");
  await app.press("id:side-favorites");
  await app.waitFor("text:Nothing starred yet");
  await app.press("id:side-playlists");
  await app.waitFor("id:playlist-p1");

  await app.setViewport(360, 640);
  await app.waitFor("id:tab-home");
  expect(app.shows("id:side-playlists")).toBe(false);
  await app.press("id:tab-library");
  await app.waitFor("id:library-playlists");
});

test("desktop Home returns from a child page and from another sidebar section", async () => {
  const app = await connect("windows", { width: 1280, height: 800 }, {
    "GET https://music.test/rest/getAlbumList2*": ok({
      albumList2: { album: [{ id: "al1", name: "Blue Album", artist: "Kanso Band" }] },
    }),
  });
  await app.press("id:home >> text:See all >> nth=0");
  await app.waitFor("id:page-header >> text:Recently added");
  expect(app.accessibility("id:side-home")?.selected).toBe(false);
  await app.press("id:side-home");
  await app.waitFor("id:home");
  expect(app.accessibility("id:side-home")?.selected).toBe(true);
  expect(app.shows("id:nav-back")).toBe(false);

  await app.press("id:side-playlists");
  await app.press("id:playlist-p1");
  await app.waitFor("id:playlist-title");
  expect(app.shows("id:page-header >> text:Mix")).toBe(false);
  await app.press("id:side-home");
  await app.waitFor("id:home");
  expect(app.shows("id:nav-back")).toBe(false);
});

test("desktop settings opens as a two-pane popup without changing pages", async () => {
  const app = await connect("windows", { width: 1280, height: 800 });
  await app.press("id:side-search");
  await app.type("id:search-input", "first");
  await app.press("id:side-settings");
  await app.waitFor("id:settings-font");
  const popup = app.layout("id:settings");
  const backdrop = app.layout("id:settings-backdrop");
  const menu = app.layout("id:settings-menu");
  const content = app.layout("id:settings-content");
  if (!popup || !backdrop || !menu || !content) throw new Error("Settings popup is incomplete");
  expect(Math.abs(popup.x + popup.width / 2 - backdrop.x - backdrop.width / 2)).toBeLessThan(2);
  const topGap = popup.y - backdrop.y;
  const bottomGap = backdrop.y + backdrop.height - popup.y - popup.height;
  expect(topGap).toBeGreaterThan(32);
  // The window header still drags the window while the popup is open.
  const gap = app.layout("id:title-bar-gap");
  expect(gap?.y).toBe(0);
  expect(gap?.height).toBe(backdrop.y);
  expect(Math.abs(topGap - bottomGap)).toBeLessThan(2);
  expect(menu.width).toBe(248);
  expect(content.x).toBeGreaterThan(menu.x);

  await app.press("id:settings-section-servers");
  await app.press("id:server-add");
  await app.waitFor("id:server-add-dialog >> id:server-url");
  expect(app.layout("id:server-add-dialog")?.width).toBe(560);
  await app.back();
  await app.waitUntil(() => !app.shows("id:server-url"));
  await app.waitFor("id:server-add");
  await app.press("id:settings-backdrop", { position: { x: backdrop.width / 2, y: topGap / 2 } });
  await app.waitUntil(() => !app.shows("id:settings"));
  expect(app.value("id:search-input")).toBe("first");
});

test("settings fills a smaller window below the title bar and restores the centered popup", async () => {
  const app = await connect("windows", { width: 1280, height: 800 });
  await app.press("id:side-settings");
  await app.press("id:settings-section-servers");
  await app.waitFor("id:server-add");

  await app.setViewport(800, 640);
  const settings = app.layout("id:settings");
  expect(settings?.width).toBe(800);
  expect(settings?.y).toBe(44);
  expect(settings?.height).toBe(596);
  expect(app.shows("id:settings-menu")).toBe(true);
  expect(app.shows("id:settings-backdrop")).toBe(false);
  await app.waitFor("id:server-add");

  await app.setViewport(1280, 800);
  await app.waitFor("id:settings-backdrop");
  expect(app.layout("id:settings")?.width).toBe(1060);
  await app.waitFor("id:server-add");
});

test("switches display style to Liquid Glass and shows glass controls", async () => {
  const app = await connect("windows", { width: 1280, height: 800 });
  await app.press("id:side-settings");
  await app.waitFor("id:settings-ui-style");
  expect(app.shows("id:settings-glass-brightness")).toBe(false);
  expect(app.shows("id:settings-glass-blur")).toBe(false);

  await app.press("id:settings-ui-style");
  await app.press("id:settings-ui-style-option-glass");
  await app.waitFor("id:settings-glass-brightness");
  await app.waitFor("id:settings-glass-blur");

  await app.press("id:settings-ui-style");
  await app.press("id:settings-ui-style-option-standard");
  await app.waitUntil(() => !app.shows("id:settings-glass-brightness"));
  expect(app.shows("id:settings-glass-blur")).toBe(false);
});

test("hides Liquid Glass controls and ignores saved glass style on Linux", async () => {
  const app = await open("./App.tsx", {
    platform: "linux",
    width: 1280,
    height: 800,
    network,
    storage: { "kanso:welcome": '"done"', "kanso:uiStyle": "\"glass\"" },
  });
  await app.waitFor("id:server-url");
  await app.type("id:server-url", "music.test");
  await app.type("id:server-username", "me");
  await app.type("id:server-password", "pw");
  await app.press("id:server-submit");
  await app.waitFor("id:home");

  expect(app.viewStyle("id:home")?.backgroundColor).toBeTruthy();

  await app.press("id:side-settings");
  await app.waitFor("id:settings-theme");
  expect(app.shows("id:settings-ui-style")).toBe(false);
  expect(app.shows("id:settings-glass-brightness")).toBe(false);
  expect(app.shows("id:settings-glass-blur")).toBe(false);
});

test("home title shows server name, album header shows back icon only, and Liquid Glass main area has no opaque background", async () => {
  const app = await open("./App.tsx", {
    storage: { "kanso:welcome": '"done"' },
    platform: "windows",
    width: 1280,
    height: 800,
    network: {
      ...network,
      "GET https://music.test/rest/getAlbumList2*": ok({
        albumList2: { album: [{ id: "al1", name: "Blue Album", artist: "Kanso Band" }] },
      }),
      "GET https://music.test/rest/getAlbum?*": ok({
        album: { id: "al1", name: "Blue Album", artist: "Kanso Band", song: [song] },
      }),
    },
  });
  await app.waitFor("id:server-url");
  await app.type("id:server-name", "My Navidrome");
  await app.type("id:server-url", "music.test");
  await app.type("id:server-username", "me");
  await app.type("id:server-password", "pw");
  await app.press("id:server-submit");
  await app.waitFor("id:home");

  await app.waitFor("id:page-title >> text:My Navidrome");
  expect(app.shows("id:page-title >> text:Kanso")).toBe(false);
  expect(app.shows("id:window-header >> text:Kanso")).toBe(true);
  expect(app.viewStyle("id:page-title")?.backgroundColor).toBeFalsy();

  await app.press("id:newest-album-al1");
  await app.waitFor("id:album-songs >> text:Blue Album");
  expect(app.shows("id:page-header >> id:nav-back")).toBe(true);
  expect(app.shows("id:page-header >> text:Blue Album")).toBe(false);
  expect(app.layout("id:album-glow")?.x).toBe(app.layout("id:nav")!.x);

  await app.press("id:nav-back");
  await app.waitFor("id:home");

  await app.press("id:side-settings");
  await app.waitFor("id:settings-ui-style");
  await app.press("id:settings-ui-style");
  await app.press("id:settings-ui-style-option-glass");
  await app.waitFor("id:settings-glass-brightness");
  await app.press("id:settings-close");
  await app.waitUntil(() => !app.shows("id:settings"));

  expect(app.viewStyle("id:nav")?.backgroundColor).toBeFalsy();
  expect(app.viewStyle("id:page-title")?.backgroundColor).toBeFalsy();
  expect(app.viewStyle("id:home")?.backgroundColor).toBeFalsy();

  await app.press("id:newest-album-al1");
  await app.waitFor("id:album-songs >> text:Blue Album");
  const glow = app.layout("id:album-glow")!;
  const nav = app.layout("id:nav")!;
  expect(glow.x).toBeLessThan(app.layout("id:side-home")!.x);
  expect(glow.y).toBe(nav.y);
  expect(glow.x + glow.width).toBe(nav.x + nav.width);

  await app.press("id:nav-back");
  await app.waitFor("id:home");
  expect(app.layout("id:album-glow")).toBeNull();
});

test("switches player bar between docked and floating layout", async () => {
  const app = await connect("windows", { width: 1200, height: 780 });
  await app.press("id:side-playlists");
  await app.waitFor("id:playlist-p1");
  await app.press("id:playlist-p1");
  await app.waitFor("id:playlist-play");
  await app.press("id:playlist-play");
  await app.waitFor("id:player-bar");

  const docked = app.layout("id:player-bar");
  expect(docked?.x).toBe(0);
  expect(docked?.width).toBe(1200);
  expect((docked?.y ?? 0) + (docked?.height ?? 0)).toBe(780);
  expect(app.viewStyle("id:player-bar")?.backgroundColor).toMatch(/^#[0-9a-f]{6}ff$/i);

  await app.press("id:side-settings");
  await app.waitFor("id:settings-player-layout");
  await app.press("id:settings-player-layout");
  await app.press("id:settings-player-layout-option-floating");
  await app.waitUntil(() => app.storage()["kanso:playerLayout"] === '"floating"');
  await app.press("id:settings-close");
  await app.waitUntil(() => !app.shows("id:settings"));

  await app.waitUntil(() => app.layout("id:player-bar")?.x === 12);
  const floating = app.layout("id:player-bar");
  expect(floating?.x).toBe(12);
  expect(floating?.width).toBe(1176);
  expect((floating?.y ?? 0) + (floating?.height ?? 0)).toBe(768);
  const floatingBg = app.viewStyle("id:player-bar")?.backgroundColor;
  expect(floatingBg).toMatch(/^#[0-9a-f]{8}$/i);
  expect(floatingBg).not.toMatch(/ff$/i);

  await app.press("id:side-settings");
  await app.waitFor("id:settings-player-layout");
  await app.press("id:settings-player-layout");
  await app.press("id:settings-player-layout-option-docked");
  await app.waitUntil(() => app.storage()["kanso:playerLayout"] === '"docked"');
  await app.press("id:settings-close");
  await app.waitUntil(() => !app.shows("id:settings"));

  await app.waitUntil(() => app.layout("id:player-bar")?.x === 0);
  const restored = app.layout("id:player-bar");
  expect(restored?.x).toBe(0);
  expect(restored?.width).toBe(1200);
  expect((restored?.y ?? 0) + (restored?.height ?? 0)).toBe(780);

  await app.setViewport(360, 640);
  await app.waitFor("id:tab-home");
  await app.waitUntil(() => app.layout("id:player-bar")?.x === 8);
  const compactBar = app.layout("id:player-bar");
  const tab = app.layout("id:tab-home");
  if (!compactBar || !tab) throw new Error("Compact player bar or tab is missing");
  expect(compactBar.x).toBe(8);
  expect(compactBar.width).toBe(344);
  expect(compactBar.y + compactBar.height).toBeLessThan(tab.y);

  await app.press("id:tab-library");
  // Far enough to clear the bar with every Library row above it.
  await app.scroll("id:library-settings", compactBar.height * 2);
  await app.press("id:library-settings");
  await app.waitFor("id:settings-section-appearance");
  await app.press("id:settings-section-appearance");
  await app.waitFor("id:settings-ui-style");
  expect(app.shows("id:settings-player-layout")).toBe(false);
});

test("keeps the floating player bar opaque on Linux", async () => {
  const app = await open("./App.tsx", {
    platform: "linux",
    width: 1280,
    height: 800,
    network,
    storage: { "kanso:welcome": '"done"', "kanso:playerLayout": '"floating"' },
  });
  await app.waitFor("id:server-url");
  await app.type("id:server-url", "music.test");
  await app.type("id:server-username", "me");
  await app.type("id:server-password", "pw");
  await app.press("id:server-submit");
  await app.waitFor("id:side-playlists");

  await app.press("id:side-playlists");
  await app.waitFor("id:playlist-p1");
  await app.press("id:playlist-p1");
  await app.waitFor("id:playlist-play");
  await app.press("id:playlist-play");
  await app.waitUntil(() => app.layout("id:player-bar")?.x === 12);
  expect(app.viewStyle("id:player-bar")?.backgroundColor).toMatch(/^#[0-9a-f]{6}ff$/i);

  await app.hover("id:player-bar");
  expect(app.viewStyle("id:player-bar")?.backgroundColor).toMatch(/^#[0-9a-f]{6}ff$/i);

  await app.setViewport(360, 640);
  await app.waitUntil(() => app.layout("id:player-bar")?.x === 8);
  expect(app.viewStyle("id:player-bar")?.backgroundColor).toMatch(/^#[0-9a-f]{6}ff$/i);
});

test("desktop player bar arranges 3 columns and drives transport, queue, lyrics and sleep timer", async () => {
  const app = await connect("windows", { width: 1280, height: 800 });
  await app.press("id:side-playlists");
  await app.waitFor("id:playlist-p1");
  await app.press("id:playlist-p1");
  await app.waitFor("id:playlist-play");
  await app.press("id:playlist-play");
  await app.waitFor("id:player-bar");

  const open = app.layout("id:player-open");
  const like = app.layout("id:player-like");
  const toggle = app.layout("id:player-toggle");
  const seek = app.layout("id:player-seek");
  const timer = app.layout("id:player-sleep-timer");
  const queue = app.layout("id:player-queue");
  const volume = app.layout("id:player-volume");
  if (!open || !like || !toggle || !seek || !timer || !queue || !volume) {
    throw new Error("Desktop player bar controls are incomplete");
  }
  expect(open.x + open.width).toBeLessThan(like.x);
  expect(like.x + like.width).toBeLessThan(toggle.x);
  expect(toggle.x + toggle.width).toBeLessThan(timer.x);
  expect(timer.x + timer.width).toBeLessThan(queue.x);
  expect(queue.x + queue.width).toBeLessThan(volume.x);
  expect(seek.y).toBeGreaterThan(toggle.y);
  await app.waitFor("id:player-queue-count >> text:1");

  await app.press("id:player-like");
  await app.waitUntil(() => app.requests().some((request) => request.url.includes("/rest/star") && request.url.includes("id=s2")));

  await app.press("id:player-shuffle");
  await app.press("id:player-repeat");
  await app.press("id:player-stop");
  await app.waitUntil(() => app.audio().some((call) => call.command === "pause"));

  await app.press("id:player-queue");
  await app.waitFor("id:queue-panel >> text:Second Song");
  await app.press("id:queue-panel-close");
  await app.waitUntil(() => !app.shows("id:queue-panel"));

  await app.press("id:player-sleep-timer");
  await app.waitFor("id:sleep-timer-dialog");
  const sleepDialog = app.layout("id:sleep-timer-dialog");
  const sleepBackdrop = app.layout("id:sleep-timer-backdrop");
  if (!sleepDialog || !sleepBackdrop) throw new Error("Sleep timer popup is incomplete");
  expect(app.layout("id:title-bar-gap")?.height).toBe(sleepBackdrop.y);
  expect(Math.abs(sleepDialog.x + sleepDialog.width / 2 - (sleepBackdrop.x + sleepBackdrop.width / 2))).toBeLessThan(2);
  expect(Math.abs(sleepDialog.y + sleepDialog.height / 2 - (sleepBackdrop.y + sleepBackdrop.height / 2))).toBeLessThan(2);
  await app.press("id:sleep-preset-15");
  await app.press("id:sleep-timer-set");
  await app.waitFor("id:sleep-timer-cancel");
  await app.press("id:sleep-timer-cancel");
  await app.waitUntil(() => !app.shows("id:sleep-timer-cancel"));
  await app.press("id:sleep-timer-close");
  await app.waitUntil(() => !app.shows("id:sleep-timer-dialog"));

  await app.press("id:player-lyrics");
  await app.waitFor("id:now-playing");
  await app.waitFor("id:now-playing >> text:No lyrics for this song");
});

test("draws the full screen player backdrop without a blur on Linux", async () => {
  const app = await open("./App.tsx", { storage: { "kanso:welcome": '"done"' }, platform: "linux", width: 1280, height: 800, network });
  await app.waitFor("id:server-url");
  await app.type("id:server-url", "music.test");
  await app.type("id:server-username", "me");
  await app.type("id:server-password", "pw");
  await app.press("id:server-submit");
  await app.waitFor("id:side-playlists");

  await app.press("id:side-playlists");
  await app.waitFor("id:playlist-p1");
  await app.press("id:playlist-p1");
  await app.waitFor("id:playlist-play");
  await app.press("id:playlist-play");
  await app.waitFor("id:player-open");
  await app.press("id:player-open");
  await app.waitFor("id:now-playing-backdrop");
  expect(app.shows("id:now-playing-backdrop >> role:image")).toBe(false);
});

test("adds a server from the popup at phone size", async () => {
  const app = await connect();
  await app.setViewport(360, 640);
  await app.press("id:tab-library");
  await app.press("id:library-settings");
  await app.press("id:settings-section-servers");
  expect(app.layout("id:settings")?.width).toBe(360);
  await app.press("id:server-add");
  const popup = app.layout("id:server-add-dialog");
  expect(popup?.width).toBe(360);
  expect(popup?.height).toBe(640);
  await app.press("id:server-test");
  await app.waitFor("id:server-error");

  await app.type("id:server-name", "Second server");
  await app.type("id:server-url", "music.test");
  await app.type("id:server-username", "me");
  await app.type("id:server-password", "pw");
  await app.press("id:server-test");
  await app.waitFor("id:server-test-success");
  await app.press("id:server-submit");
  await app.waitUntil(() => !app.shows("id:server-add-dialog"));
  await app.waitFor("id:settings-content >> text:Second server");
  const server = app.layout("id:settings-content >> text:Second server");
  const addCard = app.layout("id:server-add-card");
  if (!server || !addCard) throw new Error("Server list or add card is missing");
  expect(addCard.y).toBeGreaterThan(server.y + server.height);
});

test("creates a playlist with a picked cover", async () => {
  const app = await connect();
  app.onPick(() => [{ name: "cover.png", type: "image/png", data: new Uint8Array([137, 80, 78, 71]) }]);
  await app.press("id:tab-library");
  await app.press("id:library-playlists");
  await app.press("id:playlist-create");
  await app.press("id:playlist-cover");
  expect(app.picks()[0]?.kind).toBe("images");
  await app.waitFor("text:Discard image");
  await app.type("id:playlist-name", "Covers");
  await app.press("id:dialog-confirm");
  await app.waitUntil(() => app.requests().some((request) => request.url.includes("createPlaylist")));
  // The cover goes through Navidrome's own API, which logs in first.
  await app.waitUntil(() => app.requests().some((request) => request.url.includes("/auth/login")));
});

type Shown = { title: string; artist: string; cover: string | null; duration: number; playing: boolean } | null;

/** Waits until what the system's media controls show passes `check`. */
async function waitForMedia(app: Awaited<ReturnType<typeof open>>, check: (shown: Shown) => boolean) {
  for (let i = 0; i < 100; i++) {
    const shown = (await app.fake("kanso-native/media", "state")) as Shown;
    if (check(shown)) return shown!;
    await app.wait(50);
  }
  throw new Error(`media controls never matched: ${JSON.stringify(await app.fake("kanso-native/media", "state"))}`);
}

test("the system's media controls show the song and drive the player", async () => {
  const app = await connect();
  await app.press("id:tab-search");
  await app.type("id:search-input", "first");
  await app.waitFor("id:song-s1");
  await app.press("id:song-s1");
  const media = await waitForMedia(app, (shown) => shown?.title === "First Song" && shown.playing);
  expect(media.artist).toBe("Kanso Band");
  expect(media.duration).toBeGreaterThan(0);
  expect(media.cover).toContain("getCoverArt");

  await app.fake("kanso-native/media", "press", ["pause"]);
  await waitForMedia(app, (shown) => shown?.playing === false);
  expect(app.audio().some((call) => call.command === "pause")).toBe(true);

  await app.fake("kanso-native/media", "press", ["toggle"]);
  await waitForMedia(app, (shown) => shown?.playing === true);
});

test("the profile ranks what was played most", async () => {
  const albums = [
    { id: "al1", name: "Blue Album", artist: "Kanso Band", artistId: "ar1", playCount: 12 },
    { id: "al2", name: "Red Album", artist: "Other", artistId: "ar2", playCount: 3 },
  ];
  // Use the compact Windows layout so the back button is rendered by the app, not a native header.
  const app = await connect("windows", {}, {
    "GET https://music.test/rest/getAlbumList2*": ok({ albumList2: { album: albums } }),
    "GET https://music.test/rest/getAlbum?*": ok({ album: { ...albums[0], song: [{ ...song, playCount: 9 }, { ...song2, playCount: 0 }] } }),
    "GET https://music.test/rest/getArtist?*": ok({ artist: { id: "ar1", name: "Kanso Band", album: [albums[0]] } }),
    "GET https://music.test/rest/getTopSongs?*": ok({ topSongs: { song: [song] } }),
    "GET https://music.test/rest/getOpenSubsonicExtensions*": ok(),
  });
  await app.press("id:tab-library");
  await app.press("id:library-profile");
  await app.waitFor("id:top-album-al1");
  expect(app.texts()).toContain("15");
  expect(app.texts()).toContain("12 plays");
  await app.waitFor("id:song-s1");
  expect(app.shows("id:song-s2")).toBe(false);
  await app.press("id:top-artist-0");
  await app.waitFor("text:Top songs");
  expect(app.requests().some(({ url }) => url.includes("/rest/getArtist?") && url.includes("id=ar1"))).toBe(true);
  await app.press("id:nav-back");
  await app.waitFor("id:top-album-al1");
});

test("reorders a playlist by dragging and with the buttons", async () => {
  const app = await connect("windows", {}, {
    "GET https://music.test/rest/getPlaylist?*": ok({
      playlist: { id: "p1", name: "Mix", owner: "me", songCount: 2, entry: [song, song2] },
    }),
  });
  await app.press("id:tab-library");
  await app.press("id:library-playlists");
  await app.press("id:playlist-p1");
  await app.waitFor("id:song-s2");
  await app.press("id:playlist-menu");
  await app.press("text:Reorder songs");
  await app.waitFor("id:drag-s1");
  const saved = () =>
    app
      .requests()
      .filter((request) => request.url.includes("updatePlaylist"))
      .map((request) => decodeURIComponent(`${request.url}&${request.body ?? ""}`));
  await app.drag("id:drag-s1", { y: 80 });
  await app.waitUntil(() => saved().length === 1);
  const first = saved()[0];
  expect(first.indexOf("songIdToAdd=s2") < first.indexOf("songIdToAdd=s1")).toBe(true);

  await app.press("id:move-up-s1");
  await app.waitUntil(() => saved().length === 2);
  const second = saved()[1];
  expect(second.indexOf("songIdToAdd=s1") < second.indexOf("songIdToAdd=s2")).toBe(true);
  await app.press("id:reorder-done");
  await app.waitFor("id:song-s1");
});

test("playlist reorder virtualizes rows and drags past the viewport", async () => {
  const songs = [song, song, ...Array.from({ length: 78 }, (_, i) => ({ ...song2, id: `long-${i}`, title: `Long song ${i}` }))];
  const app = await connect("windows", { width: 1280, height: 800 }, {
    "GET https://music.test/rest/getPlaylist?*": ok({ playlist: { id: "p1", name: "Mix", owner: "me", songCount: songs.length, entry: songs } }),
  });
  await app.press("id:side-playlists");
  await app.press("id:playlist-p1");
  await app.press("id:playlist-menu");
  await app.press("text:Reorder songs");
  await app.waitFor("id:drag-s1");
  expect(app.shows("id:drag-long-77")).toBe(false);
  await app.touch([{ id: 1, actions: [
    { type: "down", target: "id:drag-s1" },
    { type: "move", position: { x: 15, y: 175 } },
    { type: "cancel" },
  ] }]);
  expect(app.requests().some((request) => request.url.includes("updatePlaylist"))).toBe(false);

  const handle = app.layout("id:drag-s1");
  const list = app.layout("id:playlist-reorder");
  if (!handle || !list) throw new Error("reorder layout is missing");
  await app.dragAndHold("id:drag-s1", { y: list.y + list.height - 5 - (handle.y + handle.height / 2) });
  await app.wait(750);
  await app.drop();
  const saved = () => app.requests().find((request) => request.url.includes("updatePlaylist"));
  await app.waitUntil(() => !!saved());
  const ids = [...decodeURIComponent(`${saved()!.url}&${saved()!.body ?? ""}`).matchAll(/songIdToAdd=([^&]+)/g)]
    .map((match) => match[1]);
  expect(ids.length).toBe(songs.length);
  expect(ids.filter((id) => id === song.id).length).toBe(2);
  expect(ids.lastIndexOf(song.id)).toBeGreaterThan(Math.floor(list.height / handle.height));
});

test("the queue clears from the full-screen player", async () => {
  const app = await connect();
  await app.press("id:tab-library");
  await app.press("id:library-playlists");
  await app.press("id:playlist-p1");
  await app.press("id:playlist-play");
  await app.press("id:player-open");
  await app.press("id:now-playing-queue");
  await app.waitFor("id:queue-clear");
  expect(app.texts()).toContain("Second Song");
  await app.press("id:queue-clear");
  await app.waitUntil(() => !app.shows("id:player-bar"));
});

type Presence = { details: string; state: string; start: number | null; end: number | null; paused: boolean } | null;

/** Waits until what Discord shows passes `check`. */
async function waitForDiscord(app: Awaited<ReturnType<typeof open>>, check: (shown: Presence) => boolean) {
  for (let i = 0; i < 100; i++) {
    const shown = (await app.fake("kanso-native/discord", "state")) as Presence;
    if (check(shown)) return shown!;
    await app.wait(50);
  }
  throw new Error(`Discord never matched: ${JSON.stringify(await app.fake("kanso-native/discord", "state"))}`);
}

test("Discord shows the song only once the setting is on", async () => {
  const app = await connect();
  await app.press("id:tab-search");
  await app.type("id:search-input", "first");
  await app.waitFor("id:song-s1");
  await app.press("id:song-s1");
  await app.waitUntil(() => app.audio().some((call) => call.command === "open"));
  await app.wait(400);
  expect(await app.fake("kanso-native/discord", "state")).toBeNull();

  await app.press("id:tab-library");
  await app.press("id:library-settings");
  await app.press("id:settings-section-playback");
  await app.press("id:settings-discord");
  await app.waitUntil(() => app.storage()["kanso:discordPresence"] === "true");
  const shown = await waitForDiscord(app, (p) => p?.details === "First Song");
  expect(shown.state).toContain("Kanso Band");
  expect(shown.paused).toBe(false);
  expect(shown.end! - shown.start!).toBeGreaterThan(0);

  await app.press("id:settings-discord");
  await waitForDiscord(app, (p) => p === null);
});

test("edits and deletes a saved server from settings", async () => {
  const app = await connect();
  await app.setViewport(360, 640);
  await app.press("id:tab-library");
  await app.press("id:library-settings");
  await app.press("id:settings-section-servers");

  await app.press("id:server-add");
  await app.type("id:server-name", "Second server");
  await app.type("id:server-url", "music.test");
  await app.type("id:server-username", "me");
  await app.type("id:server-password", "pw");
  await app.press("id:server-submit");
  await app.waitUntil(() => !app.shows("id:server-add-dialog"));
  await app.waitFor("id:settings-content >> text:Second server");

  await app.press("label:More options Second server");
  await app.press("text:Edit");
  await app.waitFor("id:server-add-dialog >> text:Edit server");
  expect(app.shows("id:server-add-dialog >> text:Second server")).toBe(true);
  await app.clear("id:server-name");
  await app.type("id:server-name", "Renamed server");
  await app.press("id:server-submit");
  await app.waitUntil(() => !app.shows("id:server-add-dialog"));
  await app.waitFor("id:settings-content >> text:Renamed server");
  expect(app.shows("id:settings-content >> text:Second server")).toBe(false);

  await app.press("label:More options Renamed server");
  await app.press("text:Delete");
  await app.waitFor("id:server-delete-dialog");
  await app.press("id:server-delete-confirm");
  await app.waitUntil(() => !app.shows("id:server-delete-dialog"));
  await app.waitUntil(() => !app.shows("id:settings-content >> text:Renamed server"));
  // The first server takes over, so the library stays open.
  await app.waitFor("id:settings-content >> text:Active");
});

test("the artist page shows the biography as text, its Read more link and similar artists", async () => {
  const longBio = `${"Kanso Band make quiet records. ".repeat(20)}<br/><script>alert(1)</script><b>Formed</b> in 2001 &amp; still touring.`;
  const app = await connect("windows", {}, {
    "GET https://music.test/rest/getArtist?*": ok({ artist: { id: "ar1", name: "Kanso Band", album: [{ id: "al1", name: "Blue Album", artist: "Kanso Band" }] } }),
    "GET https://music.test/rest/getTopSongs?*": ok({ topSongs: { song: [song] } }),
    "GET https://music.test/rest/getArtistInfo2?*": ok({
      artistInfo2: {
        biography: `${longBio} <a target="_blank" href="https://www.last.fm/music/Kanso+Band" rel="nofollow">Read more on Last.fm</a>`,
        similarArtist: [{ id: "ar2", name: "Quiet Friends", albumCount: 2 }, { id: "", name: "Not here" }],
      },
    }),
    "GET https://music.test/rest/getOpenSubsonicExtensions*": ok(),
  });
  await app.press("id:tab-search");
  await app.type("id:search-input", "first");
  await app.waitFor("id:song-s1");
  await app.press("id:search-tab-artists");
  await app.press("id:artist-ar1");
  await app.waitFor("id:artist-bio");

  // Asked for only after the artist itself, so the page never waits on it.
  const urls = app.requests().map(({ url }) => url);
  const artistAt = urls.findIndex((url) => url.includes("/rest/getArtist?"));
  const infoAt = urls.findIndex((url) => url.includes("/rest/getArtistInfo2?"));
  expect(artistAt).toBeGreaterThanOrEqual(0);
  expect(infoAt).toBeGreaterThan(artistAt);

  // The biography sits above the top songs.
  await app.waitFor("text:Top songs");
  const bio = app.layout("id:artist-bio")!;
  expect(bio.y + bio.height).toBeLessThanOrEqual(app.layout("text:Top songs")!.y);

  const text = app.texts().find((shown) => shown.includes("quiet records"))!;
  expect(text).toContain("Formed in 2001 & still touring.");
  expect(text).not.toContain("<");
  expect(text).not.toContain("alert");

  const collapsed = app.layout("id:artist-bio-text")!.height;
  await app.press("id:artist-bio-toggle");
  await app.waitFor("text:Show less");
  expect(app.layout("id:artist-bio-text")!.height).toBeGreaterThan(collapsed);
  await app.press("id:artist-bio-toggle");
  await app.waitFor("text:Show more");

  await app.press("id:artist-bio-link");
  expect(app.openedUrls()).toEqual(["https://www.last.fm/music/Kanso+Band"]);

  await app.waitFor("id:similar-artists");
  expect(app.shows("text:Not here")).toBe(false);
  await app.press("id:similar-artists >> id:artist-ar2");
  await app.waitUntil(() => app.requests().some(({ url }) => url.includes("/rest/getArtist?") && url.includes("id=ar2")));
});

test("the artist page hides the biography and similar artists when the server has none", async () => {
  const app = await connect("windows", {}, {
    "GET https://music.test/rest/getArtist?*": ok({ artist: { id: "ar1", name: "Kanso Band", album: [{ id: "al1", name: "Blue Album", artist: "Kanso Band" }] } }),
    "GET https://music.test/rest/getTopSongs?*": ok({ topSongs: { song: [song] } }),
    "GET https://music.test/rest/getArtistInfo2?*": ok({ artistInfo2: { biography: "", similarArtist: [] } }),
    "GET https://music.test/rest/getOpenSubsonicExtensions*": ok(),
  });
  await app.press("id:tab-search");
  await app.type("id:search-input", "first");
  await app.waitFor("id:song-s1");
  await app.press("id:search-tab-artists");
  await app.press("id:artist-ar1");
  await app.waitFor("text:Top songs");
  await app.waitUntil(() => app.requests().some(({ url }) => url.includes("/rest/getArtistInfo2?")));
  expect(app.shows("id:artist-bio")).toBe(false);
  expect(app.shows("text:About")).toBe(false);
  expect(app.shows("id:similar-artists")).toBe(false);
});

const jazz = { id: "st1", name: "Jazz FM", streamUrl: "https://jazz.example/live", homePageUrl: "https://www.jazz.example" };
const stationsList = (list: object[]) => ({
  "GET https://music.test/rest/getInternetRadioStations*": ok({ internetRadioStations: { internetRadioStation: list } }),
});

test("the phone Library opens Radio with an empty state and no admin actions", async () => {
  const app = await connect(undefined, {}, stationsList([]));
  await app.press("id:tab-library");
  await app.press("id:library-radio");
  await app.waitFor("text:No radio stations on this server");
  await app.waitFor("text:Admins can add internet radio stations here or in Navidrome.");
  expect(app.shows("id:station-add")).toBe(false);
});

test("desktop Radio plays a station live from its own stream", async () => {
  const app = await connect("windows", { width: 1280, height: 800 }, {
    ...stationsList([jazz]),
    "GET https://jazz.example/live*": { body: "" },
  });
  await app.press("id:side-radio");
  await app.waitFor("id:page-title >> text:Radio");
  await app.waitFor("id:station-st1 >> text:jazz.example");
  expect(app.shows("id:station-edit-st1")).toBe(false);
  await app.press("id:station-st1");
  await app.waitUntil(() => app.audio().some((call) => call.command === "open" && call.src === "https://jazz.example/live"));
  await app.waitFor("id:player-bar >> text:Jazz FM");
  await app.waitFor("id:station-live");
  await app.waitFor("id:window-header >> text:Jazz FM");
  // Live: no seek bar, no skipping, no song actions.
  expect(app.shows("id:player-seek")).toBe(false);
  expect(app.shows("id:player-next")).toBe(false);
  expect(app.shows("id:player-prev")).toBe(false);
  expect(app.shows("id:player-like")).toBe(false);
  expect(app.shows("id:player-lyrics")).toBe(false);
  expect(app.requests().some((request) => request.url.includes("/rest/scrobble"))).toBe(false);
  expect(app.requests().some((request) => request.url.includes("/rest/stream"))).toBe(false);
  await app.press("id:player-stop");
  await app.waitUntil(() => !app.shows("id:player-bar"));
});

test("admins add a station, and a refused delete shows its error once", async () => {
  const app = await connect("windows", { width: 1280, height: 800 }, {
    ...stationsList([jazz]),
    "GET https://music.test/rest/getUser*": ok({ user: { username: "me", adminRole: true } }),
    "GET https://music.test/rest/createInternetRadioStation*": ok(),
    "GET https://music.test/rest/deleteInternetRadioStation*": {
      body: { "subsonic-response": { status: "failed", error: { code: 50, message: "User not authorized" } } },
    },
  });
  await app.press("id:side-radio");
  await app.waitFor("id:station-add");
  await app.waitFor("id:station-edit-st1");
  await app.press("id:station-add");
  await app.waitFor("id:station-form");
  await app.type("id:station-name", "Blues");
  await app.type("id:station-stream", "not a url");
  await app.press("id:station-confirm");
  await app.waitFor("id:station-form >> text:Enter a valid http(s) URL.");
  await app.clear("id:station-stream");
  await app.type("id:station-stream", "https://blues.example/live");
  await app.press("id:station-confirm");
  await app.waitUntil(() =>
    app.requests().some((request) => request.url.includes("createInternetRadioStation") && request.url.includes("name=Blues")),
  );
  await app.waitUntil(() => !app.shows("id:station-form"));

  await app.press("id:station-delete-st1");
  await app.waitFor("id:station-delete");
  await app.press("id:station-delete >> id:station-confirm");
  await app.waitFor("id:station-delete >> text:This account is not allowed to use the API.");
  expect(app.texts().filter((text) => text === "This account is not allowed to use the API.").length).toBe(1);
});

const artistPage = {
  "GET https://music.test/rest/getArtist?*": ok({
    artist: { id: "ar1", name: "Kanso Band", userRating: 2, album: [{ id: "al1", name: "Blue Album", artist: "Kanso Band" }] },
  }),
  "GET https://music.test/rest/getTopSongs?*": ok({ topSongs: { song: [song] } }),
  "GET https://music.test/rest/unstar*": ok(),
};

async function openArtistFromSearch(app: Awaited<ReturnType<typeof connect>>) {
  await app.press("id:tab-search");
  await app.type("id:search-input", "first");
  await app.waitFor("id:song-s1");
  await app.press("id:search-tab-artists");
  await app.press("id:artist-ar1");
  await app.waitFor("id:artist-star");
}

test("an artist is favorited and rated from its page", async () => {
  const app = await connect("windows", {}, artistPage);
  await openArtistFromSearch(app);
  expect(app.accessibility("id:artist-star")?.selected).toBe(false);
  expect(app.accessibility("id:artist-rating-2")?.selected).toBe(true);

  await app.press("id:artist-star");
  await app.waitUntil(() => app.requests().some(({ url }) => url.includes("/rest/star?") && url.includes("artistId=ar1")));
  expect(app.accessibility("id:artist-star")?.selected).toBe(true);
  await app.press("id:artist-star");
  await app.waitUntil(() => app.requests().some(({ url }) => url.includes("/rest/unstar?") && url.includes("artistId=ar1")));
  expect(app.accessibility("id:artist-star")?.selected).toBe(false);

  await app.press("id:artist-rating-4");
  await app.waitUntil(() => app.requests().some(({ url }) => url.includes("setRating") && url.includes("id=ar1") && url.includes("rating=4")));
  expect(app.accessibility("id:artist-rating-4")?.selected).toBe(true);
  // Pressing the current rating clears it.
  await app.press("id:artist-rating-4");
  await app.waitUntil(() => app.requests().some(({ url }) => url.includes("setRating") && url.includes("rating=0")));
});

test("an artist's heart turns back when the server fails", async () => {
  const app = await connect("windows", {}, { ...artistPage, "GET https://music.test/rest/star*": { status: 500 } });
  await openArtistFromSearch(app);
  await app.press("id:artist-star");
  await app.waitUntil(() => app.requests().some(({ url }) => url.includes("/rest/star?") && url.includes("artistId=ar1")));
  await app.waitUntil(() => app.accessibility("id:artist-star")?.selected === false);
});

test("artist stars hide when the server refuses to rate artists", async () => {
  const app = await connect("windows", {}, {
    ...artistPage,
    "GET https://music.test/rest/setRating*": {
      body: { "subsonic-response": { status: "failed", version: "1.16.1", error: { code: 0, message: "Not supported" } } },
    },
  });
  await openArtistFromSearch(app);
  await app.press("id:artist-rating-3");
  await app.waitUntil(() => !app.shows("id:artist-rating"));
  expect(app.shows("id:artist-star")).toBe(true);
});

test("starred artists are listed in Favorites", async () => {
  const app = await connect("windows", {}, {
    "GET https://music.test/rest/getStarred2*": ok({
      starred2: { song: [], album: [], artist: [{ id: "ar1", name: "Kanso Band", albumCount: 1, starred: "2026-12-01T00:00:00Z" }] },
    }),
  });
  await app.press("id:tab-library");
  await app.press("id:library-favorites");
  await app.press("id:favorites-tab >> text:Artists");
  await app.waitFor("id:artist-ar1");
});

const artistMenuRoutes = {
  "GET https://music.test/rest/getArtist?*": ok({
    artist: {
      id: "ar1",
      name: "Kanso Band",
      userRating: 2,
      album: [
        { id: "al1", name: "Blue Album", artist: "Kanso Band", songCount: 2 },
        { id: "al2", name: "Red Album", artist: "Kanso Band", songCount: 1 },
      ],
    },
  }),
  "GET https://music.test/rest/getAlbum?*id=al1*": ok({ album: { id: "al1", name: "Blue Album", song: [song, song2] } }),
  "GET https://music.test/rest/getAlbum?*id=al2*": ok({
    album: { id: "al2", name: "Red Album", song: [{ ...song, id: "s3", title: "Third Song", albumId: "al2" }] },
  }),
  "GET https://music.test/rest/getTopSongs?*": ok({ topSongs: { song: [song] } }),
  "GET https://music.test/rest/getArtistInfo2?*": ok({ artistInfo2: { biography: "Kanso Band make quiet records." } }),
  "GET https://music.test/rest/unstar*": ok(),
};

async function searchArtists(app: Awaited<ReturnType<typeof connect>>) {
  await app.press("id:tab-search");
  await app.type("id:search-input", "first");
  await app.waitFor("id:song-s1");
  await app.press("id:search-tab-artists");
  await app.waitFor("id:artist-ar1");
}

const opened = (app: Awaited<ReturnType<typeof connect>>, id: string) =>
  app.audio().some((call) => call.command === "open" && String(call.src).includes(`id=${id}`));

test("an artist's right-click menu plays, queues, favorites and rates the artist", async () => {
  const app = await connect("windows", {}, artistMenuRoutes);
  await searchArtists(app);

  // Play loads every album of the artist and starts from the first song.
  await app.rightClick("id:artist-ar1");
  await app.press("text:Play");
  await app.waitUntil(() => opened(app, "s1"));
  expect(app.requests().some(({ url }) => url.includes("/rest/getAlbum?") && url.includes("id=al2"))).toBe(true);

  await app.rightClick("id:artist-ar1");
  expect(app.shows("text:Shuffle")).toBe(true);
  expect(app.shows("text:Play next")).toBe(true);
  await app.press("text:Add to queue");
  await app.waitUntil(() => app.requests().filter(({ url }) => url.includes("/rest/getAlbum?") && url.includes("id=al2")).length === 2);

  await app.rightClick("id:artist-ar1");
  await app.press("text:Add to favorites");
  await app.waitUntil(() => app.requests().some(({ url }) => url.includes("/rest/star?") && url.includes("artistId=ar1")));
  await app.rightClick("id:artist-ar1");
  await app.press("text:Remove from favorites");
  await app.waitUntil(() => app.requests().some(({ url }) => url.includes("/rest/unstar?") && url.includes("artistId=ar1")));

  await app.rightClick("id:artist-ar1");
  await app.press("text:Rating");
  await app.press("text:4 stars");
  await app.waitUntil(() => app.requests().some(({ url }) => url.includes("setRating") && url.includes("id=ar1") && url.includes("rating=4")));

  await app.rightClick("id:artist-ar1");
  await app.press("text:Add to playlist");
  await app.waitFor("id:add-to-p1");
  await app.press("id:add-to-p1");
  await app.waitUntil(() =>
    app.requests().some((request) => request.url.includes("updatePlaylist") && `${request.url}${request.body ?? ""}`.includes("s3")),
  );
});

test("an artist's menu shows info and shares all of the artist's albums", async () => {
  const app = await connect("windows", {}, artistMenuRoutes);
  await searchArtists(app);

  await app.rightClick("id:artist-ar1");
  await app.press("text:Artist info");
  // Two albums with three songs between them.
  await app.waitFor("id:artist-info >> text:3");
  expect(app.shows("id:artist-info >> text:2")).toBe(true);
  // The dialog leaves the biography to the artist page.
  expect(app.shows("id:artist-info-bio")).toBe(false);
  expect(app.texts()).not.toContain("Kanso Band make quiet records.");
  await app.press("id:artist-info-open");
  await app.waitFor("id:artist-star");
  expect(app.shows("id:artist-info")).toBe(false);
  await app.press("id:artist-rating-4");
  await app.waitUntil(() => app.requests().some(({ url }) => url.includes("setRating") && url.includes("rating=4")));

  // The similar-artists shelf, the page's own "more" button and every other artist card share one menu.
  await app.press("id:artist-menu");
  await app.press("text:Share");
  await app.waitFor("id:share-create");
  expect(app.shows("text:Share artist")).toBe(true);
});

test("an artist's menu heart turns back when the server fails", async () => {
  const app = await connect("windows", {}, { ...artistMenuRoutes, "GET https://music.test/rest/star*": { status: 500 } });
  await searchArtists(app);
  await app.rightClick("id:artist-ar1");
  await app.press("text:Add to favorites");
  await app.waitUntil(() => app.requests().some(({ url }) => url.includes("/rest/star?") && url.includes("artistId=ar1")));
  // The error toast shows once the heart has turned back.
  await app.waitUntil(() => app.texts().some((text) => text.includes("Something went wrong")));
  await app.rightClick("id:artist-ar1");
  await app.waitFor("text:Add to favorites");
  expect(app.shows("text:Remove from favorites")).toBe(false);
});

test("an artist's menu hides Rating once the server refuses to rate artists", async () => {
  const app = await connect("windows", {}, {
    ...artistMenuRoutes,
    "GET https://music.test/rest/setRating*": {
      body: { "subsonic-response": { status: "failed", version: "1.16.1", error: { code: 0, message: "Not supported" } } },
    },
  });
  await searchArtists(app);
  await app.rightClick("id:artist-ar1");
  await app.press("text:Rating");
  await app.press("text:3 stars");
  await app.waitUntil(() => app.requests().some(({ url }) => url.includes("setRating") && url.includes("rating=3")));
  await app.rightClick("id:artist-ar1");
  await app.waitFor("text:Add to favorites");
  expect(app.shows("text:Rating")).toBe(false);
});

test("the artist page plays the artist and opens the same menu from its more button", async () => {
  const app = await connect("windows", {}, artistMenuRoutes);
  await searchArtists(app);
  await app.press("id:artist-ar1");
  await app.waitFor("id:artist-play");
  await app.press("id:artist-play");
  await app.waitUntil(() => opened(app, "s1"));
  expect(app.requests().some(({ url }) => url.includes("/rest/getAlbum?") && url.includes("id=al2"))).toBe(true);

  await app.press("id:artist-menu");
  await app.press("text:Add to favorites");
  await app.waitUntil(() => app.requests().some(({ url }) => url.includes("/rest/star?") && url.includes("artistId=ar1")));
  // The page's own heart follows the menu.
  await app.waitUntil(() => app.accessibility("id:artist-star")?.selected === true);
});

const albumMenuRoutes = {
  "GET https://music.test/rest/getAlbum?*": ok({
    album: {
      id: "al1",
      name: "Blue Album",
      artist: "Kanso Band",
      artistId: "ar1",
      year: 2021,
      genre: "Ambient",
      songCount: 2,
      duration: 380,
      playCount: 12,
      song: [song, song2],
    },
  }),
  "GET https://music.test/rest/unstar*": ok(),
};

async function searchAlbums(app: Awaited<ReturnType<typeof connect>>) {
  await app.press("id:tab-search");
  await app.type("id:search-input", "first");
  await app.waitFor("id:song-s1");
  await app.press("id:search-tab-albums");
  await app.waitFor("id:album-al1");
}

const albumRequest = (app: Awaited<ReturnType<typeof connect>>, ...parts: string[]) =>
  app.requests().some(({ url }) => parts.every((part) => url.includes(part)));

test("an album's right-click menu plays, queues, favorites, rates and adds the album to a playlist", async () => {
  const app = await connect("windows", {}, albumMenuRoutes);
  await searchAlbums(app);

  await app.rightClick("id:album-al1");
  await app.press("text:Play");
  await app.waitUntil(() => opened(app, "s1"));
  expect(albumRequest(app, "/rest/getAlbum?", "id=al1")).toBe(true);

  await app.rightClick("id:album-al1");
  expect(app.shows("text:Shuffle")).toBe(true);
  expect(app.shows("text:Play next")).toBe(true);
  expect(app.shows("text:Go to artist")).toBe(false);
  await app.press("text:Add to queue");
  await app.waitUntil(() => app.requests().filter(({ url }) => url.includes("/rest/getAlbum?")).length === 2);

  await app.rightClick("id:album-al1");
  await app.press("text:Add to favorites");
  await app.waitUntil(() => albumRequest(app, "/rest/star?", "albumId=al1"));
  await app.rightClick("id:album-al1");
  await app.press("text:Remove from favorites");
  await app.waitUntil(() => albumRequest(app, "/rest/unstar?", "albumId=al1"));

  await app.rightClick("id:album-al1");
  await app.press("text:Rating");
  await app.press("text:4 stars");
  await app.waitUntil(() => albumRequest(app, "setRating", "id=al1", "rating=4"));

  await app.rightClick("id:album-al1");
  await app.press("text:Add to playlist");
  await app.waitFor("id:add-to-p1");
  await app.press("id:add-to-p1");
  await app.waitUntil(() =>
    app.requests().some((request) => request.url.includes("updatePlaylist") && `${request.url}${request.body ?? ""}`.includes("s2")),
  );
});

test("an album's menu shows its details and shares it", async () => {
  const app = await connect("windows", {}, albumMenuRoutes);
  await searchAlbums(app);

  await app.rightClick("id:album-al1");
  await app.press("text:Album info");
  await app.waitFor("id:album-info >> text:Ambient");
  for (const text of ["Kanso Band", "2021", "6:20", "12"]) expect(app.texts()).toContain(text);
  // The dialog only shows information: no heart or stars of its own.
  expect(app.shows("id:album-info-star")).toBe(false);
  expect(app.shows("id:album-info-rating-5")).toBe(false);
  await app.press("id:album-info-open");
  await app.waitFor("id:album-star");
  expect(app.shows("id:album-info")).toBe(false);

  await app.press("id:page-header >> id:nav-back");
  await app.waitFor("id:album-al1");
  await app.rightClick("id:album-al1");
  expect(app.shows("text:Add to favorites")).toBe(true);
  await app.press("text:Share");
  await app.waitFor("id:share-create");
  expect(app.shows("text:Share album")).toBe(true);
});

test("an album's menu heart turns back when the server fails", async () => {
  const app = await connect("windows", {}, { ...albumMenuRoutes, "GET https://music.test/rest/star*": { status: 500 } });
  await searchAlbums(app);
  await app.rightClick("id:album-al1");
  await app.press("text:Add to favorites");
  await app.waitUntil(() => albumRequest(app, "/rest/star?", "albumId=al1"));
  await app.waitUntil(() => app.texts().some((text) => text.includes("Something went wrong")));
  await app.rightClick("id:album-al1");
  await app.waitFor("text:Add to favorites");
  expect(app.shows("text:Remove from favorites")).toBe(false);
});

test("album tiles on the home page open the same menu", async () => {
  const blue = { id: "al1", name: "Blue Album", artist: "Kanso Band", artistId: "ar1" };
  const app = await connect("windows", {}, {
    ...albumMenuRoutes,
    "GET https://music.test/rest/getAlbumList2*": ok({ albumList2: { album: [blue] } }),
    "GET https://music.test/rest/getArtist?*": ok({ artist: { id: "ar1", name: "Kanso Band", album: [blue] } }),
    "GET https://music.test/rest/getTopSongs?*": ok({ topSongs: { song: [song] } }),
  });
  await app.press("id:tab-home");
  await app.waitFor("id:newest-album-al1");
  await app.rightClick("id:newest-album-al1");
  await app.press("text:Play next");
  await app.waitUntil(() => albumRequest(app, "/rest/getAlbum?", "id=al1"));

  await app.rightClick("id:newest-album-al1");
  await app.press("text:Go to artist");
  await app.waitFor("id:artist-header-cover");
});
