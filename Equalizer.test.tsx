import { expect, open, test } from "nsh/test";

const ok = (extra: object = {}) => ({
  body: { "subsonic-response": { status: "ok", version: "1.16.1", ...extra } },
});
const songs = [1, 2].map((n) => ({ id: `s${n}`, title: `Song ${n}`, artist: "Band", album: "Album", duration: 200, suffix: "mp3" }));
const network = {
  "GET https://music.test/rest/getCoverArt*": { status: 404 },
  "GET https://music.test/rest/stream*": { body: "" },
  "GET https://music.test/rest/search3*": ok({ searchResult3: { song: songs, album: [], artist: [] } }),
  "GET https://music.test/rest/getAlbumList2*": ok({ albumList2: { album: [] } }),
  "GET https://music.test/rest/*": ok(),
};

type App = Awaited<ReturnType<typeof open>>;
type State = { enabled: boolean; gains: number[]; attached: number };

async function connect(size: { width?: number; height?: number } = {}) {
  const app = await open("./App.tsx", { network, ...size });
  await app.waitFor("id:server-url");
  await app.type("id:server-url", "music.test");
  await app.type("id:server-username", "me");
  await app.type("id:server-password", "pw");
  await app.press("id:server-submit");
  await app.waitFor(size.width ? "id:side-search" : "id:tab-search");
  return app;
}

async function playFirst(app: App, wide = false) {
  await app.press(wide ? "id:side-search" : "id:tab-search");
  await app.type("id:search-input", "song");
  await app.waitFor("id:song-s1");
  await app.press("id:song-s1");
  await app.waitUntil(() => app.audio().some((call) => call.command === "open"));
}

const state = async (app: App) => (await app.fake("kanso-native/equalizer", "state")) as State;

async function waitForState(app: App, check: (state: State) => boolean) {
  for (let i = 0; i < 100; i++) {
    const now = await state(app);
    if (check(now)) return now;
    await app.wait(20);
  }
  throw new Error(`the equalizer never matched: ${JSON.stringify(await state(app))}`);
}

test("the settings shape what plays without touching the player", async () => {
  const app = await connect();
  await playFirst(app);
  await waitForState(app, (now) => !now.enabled && now.attached > 0);
  const before = app.audio().length;

  await app.press("id:tab-library");
  await app.press("id:library-settings");
  await app.press("id:settings-section-playback");
  await app.scroll("id:settings-content", 2000);
  await app.waitFor("id:equalizer-toggle");
  expect(app.shows("id:equalizer-band-0")).toBe(false);
  await app.press("id:equalizer-toggle");
  await app.waitFor("id:equalizer-band-9");
  expect((await waitForState(app, (now) => now.enabled)).gains).toEqual([0, 0, 0, 0, 0, 0, 0, 0, 0, 0]);

  await app.scroll("id:settings-content", 2000);
  await app.press("id:equalizer-preset-bass");
  await waitForState(app, (now) => now.gains[0] === 6 && now.gains[9] === 0);
  await app.waitFor("id:equalizer-gain-0 >> text:+6 dB");
  expect(app.storage()["kanso:equalizerPreset"]).toBe('"bass"');
  await app.press("id:equalizer-reset");
  await waitForState(app, (now) => now.gains.every((gain) => gain === 0));
  await app.drag("id:equalizer-band-1", { x: 60 });
  const moved = await waitForState(app, (now) => now.gains[1] !== 0);
  expect(moved.gains.filter((gain) => gain !== 0).length).toBe(1);
  await app.waitUntil(() => app.storage()["kanso:equalizerPreset"] === '"custom"');
  await app.press("id:equalizer-toggle");
  await waitForState(app, (now) => !now.enabled);
  // No restart, pause or seek: the same player all along.
  expect(app.audio().slice(before).filter((call) => call.command !== "set")).toEqual([]);
});

test("the full-screen player opens the equalizer on phones and wider windows", async () => {
  for (const size of [{ width: 360, height: 640 }, { width: 1200, height: 800 }]) {
    const wide = size.width > 800;
    const app = await connect(wide ? size : {});
    if (!wide) await app.setViewport(size.width, size.height);
    await playFirst(app, wide);
    await app.press("id:player-open");
    await app.waitFor("id:player-equalizer");
    await app.press("id:player-equalizer");
    await app.waitFor("id:equalizer-dialog");
    await app.press("id:equalizer-toggle");
    await app.waitFor("id:equalizer-band-0");
    await app.wait(300);
    const dialog = app.layout("id:equalizer-dialog")!;
    expect(dialog.x >= 0 && dialog.y >= 0).toBe(true);
    expect(dialog.x + dialog.width <= size.width && dialog.y + dialog.height <= size.height).toBe(true);
    const slider = app.layout("id:equalizer-band-0")!;
    expect(slider.width > 100).toBe(true);
    await app.press("id:equalizer-close");
    await app.waitUntil(() => !app.shows("id:equalizer-dialog"));
  }
});
