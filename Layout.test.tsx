import { expect, open, test } from "nsh/test";

const ok = (extra: object = {}) => ({
  body: { "subsonic-response": { status: "ok", version: "1.16.1", ...extra } },
});
const song = { id: "s1", title: "First Song", artist: "Kanso Band", artistId: "ar1", albumId: "al1", album: "Blue Album", duration: 200, suffix: "mp3" };
const network = {
  "GET https://music.test/rest/ping*": ok(),
  "GET https://music.test/rest/scrobble*": ok(),
  "GET https://music.test/rest/getAlbumList2*": ok({ albumList2: { album: [] } }),
  "GET https://music.test/rest/getCoverArt*": { status: 404 },
  "GET https://music.test/rest/stream*": { body: "" },
  "GET https://music.test/rest/getUser*": ok({ user: { username: "me", adminRole: false } }),
  "GET https://music.test/rest/getStarred2*": ok({ starred2: { song: [], album: [], artist: [] } }),
  "GET https://music.test/rest/getPlaylists*": ok({ playlists: { playlist: [{ id: "p1", name: "Mix", owner: "me", songCount: 1 }] } }),
  "GET https://music.test/rest/getPlaylist?*": ok({ playlist: { id: "p1", name: "Mix", owner: "me", songCount: 1, entry: [song] } }),
  "GET https://music.test/rest/getInternetRadioStations*": ok({
    internetRadioStations: { internetRadioStation: [{ id: "r1", name: "Night Radio", streamUrl: "https://radio.test/live" }] },
  }),
};

type App = Awaited<ReturnType<typeof open>>;

async function connect(options: { storage?: Record<string, string>; width?: number; height?: number; platform?: "windows" | "linux" } = {}) {
  const { storage = { "kanso:appLayout": '"panels"' }, width = 1280, height = 800, platform = "windows" } = options;
  const app = await open("./App.tsx", { network, platform, width, height, storage: { "kanso:welcome": '"done"', ...storage } });
  await app.waitFor("id:server-url");
  await app.type("id:server-url", "music.test");
  await app.type("id:server-username", "me");
  await app.type("id:server-password", "pw");
  await app.press("id:server-submit");
  await app.waitFor("id:side-search");
  return app;
}

async function playMix(app: App) {
  await app.press("id:side-playlists");
  await app.press("id:playlist-p1");
  await app.press("id:playlist-play");
  await app.waitFor("id:player-bar");
}

const box = (app: App, selector: string) => {
  const found = app.layout(selector);
  if (!found) throw new Error(`${selector} is not laid out`);
  return { ...found, right: found.x + found.width, bottom: found.y + found.height };
};

/** The bar sits inside the middle panel, 12 from its left, right and bottom edges. */
async function barInCenter(app: App) {
  await app.waitUntil(() => {
    const bar = box(app, "id:player-bar");
    const center = box(app, "id:center-panel");
    return bar.x === center.x + 12 && bar.right === center.right - 12 && bar.bottom === center.bottom - 12;
  });
}

test("Settings switches between the classic and panels layouts at once, keeping the page and the bar's own choice", async () => {
  const app = await connect({ storage: { "kanso:playerLayout": '"docked"' } });
  await playMix(app);
  expect(app.shows("id:rail")).toBe(false);
  expect(box(app, "id:player-bar").width).toBe(1280);

  await app.press("id:side-settings");
  await app.press("id:settings-app-layout");
  await app.press("id:settings-app-layout-option-panels");
  await app.waitUntil(() => app.storage()["kanso:appLayout"] === '"panels"');
  await app.waitUntil(() => !app.shows("id:settings-player-layout"));
  await app.press("id:settings-close");
  await app.waitFor("id:rail");
  expect(app.shows("id:playlist-play")).toBe(true);
  expect(app.viewStyle("id:center-panel")?.cornerRadii).toEqual([20, 20, 20, 20]);
  await barInCenter(app);

  await app.press("id:side-settings");
  await app.press("id:settings-app-layout");
  await app.press("id:settings-app-layout-option-classic");
  await app.waitFor("id:settings-player-layout");
  await app.press("id:settings-close");
  await app.waitUntil(() => !app.shows("id:rail"));
  expect(app.storage()["kanso:playerLayout"]).toBe('"docked"');
  await app.waitUntil(() => box(app, "id:player-bar").width === 1280);
  expect(app.viewStyle("id:center-panel")?.cornerRadii).toBeFalsy();
  expect(app.shows("id:playlist-play")).toBe(true);
});

test("the rail lists every section with its name, fits the smallest window, and expands", async () => {
  const app = await connect({ width: 1280, height: 1000 });
  const sections = ["home", "search", "favorites", "playlists", "artists", "genres", "radio", "profile", "settings"];
  const fits = () => {
    const rail = box(app, "id:rail");
    let previous = box(app, "id:rail-toggle");
    for (const name of sections) {
      const entry = box(app, `id:side-${name}`);
      expect(entry.y >= previous.bottom).toBe(true);
      expect(entry.bottom <= rail.bottom).toBe(true);
      previous = entry;
    }
    // Room for Downloads too, which headless runs do not have.
    const free = box(app, "id:side-settings").y - box(app, "id:side-profile").bottom;
    expect(free >= box(app, "id:side-profile").height).toBe(true);
  };
  fits();
  for (const label of ["Expand", "Home", "Favorites", "Radio", "Profile", "Settings"]) {
    expect(app.shows(`id:rail >> text:${label}`)).toBe(true);
  }
  // The show/hide button is shaped as the entries under it are.
  expect(box(app, "id:rail-toggle").height).toBe(box(app, "id:side-home").height);
  expect(box(app, "id:rail-toggle").width).toBe(box(app, "id:side-home").width);
  await app.setViewport(840, 640);
  fits();

  await app.setViewport(1280, 800);
  await app.press("id:rail-toggle");
  await app.waitUntil(() => app.storage()["kanso:railExpanded"] === "true");
  await app.waitUntil(() => box(app, "id:rail").width === 208);
  expect(app.shows("id:rail >> text:Collapse")).toBe(true);
  expect(box(app, "id:center-panel").x).toBe(208);
  await app.press("id:side-favorites");
  await app.waitFor("text:Nothing starred yet");
  await app.press("id:rail-toggle");
  await app.waitUntil(() => box(app, "id:rail").width === 88);
});

test("the panels layout's bar follows the queue, gives up controls as it narrows, and spans the full-screen player", async () => {
  const app = await connect({ width: 1600, height: 1000 });
  await playMix(app);
  await barInCenter(app);
  expect(app.shows("id:player-stop")).toBe(true);
  expect(app.shows("id:player-volume")).toBe(true);

  await app.press("id:player-queue");
  await app.waitFor("id:queue-panel >> text:First Song");
  await app.waitUntil(() => box(app, "id:queue-panel").right === 1592);
  await barInCenter(app);
  expect(box(app, "id:queue-panel").x).toBe(box(app, "id:center-panel").right + 8);
  expect(box(app, "id:queue-panel").bottom).toBe(box(app, "id:center-panel").bottom);

  for (const [width, height] of [[1200, 780], [900, 640], [840, 640]]) {
    await app.setViewport(width, height);
    await barInCenter(app);
    const bar = box(app, "id:player-bar");
    for (const id of ["player-open", "player-prev", "player-toggle", "player-next", "player-seek", "player-queue"]) {
      const control = box(app, `id:${id}`);
      expect(control.x >= bar.x && control.right <= bar.right).toBe(true);
    }
    expect(box(app, "id:player-seek").width > 60).toBe(true);
    expect(box(app, "id:player-seek").right <= box(app, "id:player-queue").x).toBe(true);
  }
  expect(app.shows("id:player-shuffle")).toBe(false);

  await app.press("id:player-open");
  await app.waitFor("id:now-playing");
  await app.waitUntil(() => box(app, "id:player-bar").width === 840 - 24);
  expect(app.shows("id:player-shuffle")).toBe(true);
  await app.press("id:now-playing-close");
  await barInCenter(app);

  // Phone sizes keep the phone layout.
  await app.setViewport(360, 640);
  await app.waitFor("id:tab-home");
  expect(app.shows("id:rail")).toBe(false);
  await app.waitUntil(() => box(app, "id:player-bar").x === 8);
});

test("the panels layout shows lyrics beside the queue and a station's bar in the middle panel", async () => {
  const app = await connect({ storage: { "kanso:appLayout": '"panels"', "kanso:sideLyrics": "true" } });
  await playMix(app);
  await app.waitFor("id:side-lyrics");
  await app.press("id:player-queue");
  await app.waitFor("id:queue-panel >> id:queue");
  expect(app.shows("id:side-lyrics")).toBe(true);
  await barInCenter(app);

  await app.press("id:side-radio");
  await app.press("text:Night Radio");
  await app.waitFor("id:station-title");
  await barInCenter(app);
});

test("the panels layout works in Liquid Glass, and its bar is opaque on Linux", async () => {
  const glass = await connect({ storage: { "kanso:appLayout": '"panels"', "kanso:uiStyle": '"glass"' } });
  await playMix(glass);
  await barInCenter(glass);
  expect(glass.viewStyle("id:center-panel")?.backgroundColor).not.toMatch(/ff$/i);

  const linux = await connect({ platform: "linux" });
  await playMix(linux);
  await barInCenter(linux);
  expect(linux.viewStyle("id:player-bar")?.backgroundColor).toMatch(/^#[0-9a-f]{6}ff$/i);
});
