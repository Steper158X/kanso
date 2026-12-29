import { expect, open, test } from "nsh/test";

const ok = (extra: object = {}) => ({
  body: { "subsonic-response": { status: "ok", version: "1.16.1", ...extra } },
});
const song = (n: number) => ({ id: `s${n}`, title: `Song ${n}`, artist: "Kanso Band", duration: 200, suffix: "mp3" });

type App = Awaited<ReturnType<typeof open>>;
type Options = { count?: number; width?: number; height?: number; platform?: "windows" | "android"; layout?: string; entry?: object[] };

/** The app with `count` songs playing from the first, and the queue open. */
async function openQueue(options: Options = {}) {
  const { count = 5, platform = "windows", width = 1280, height = 800, layout = "panels" } = options;
  const entry = options.entry ?? Array.from({ length: count }, (_, i) => song(i));
  const app = await open("./App.tsx", {
    platform,
    width,
    height,
    storage: { "kanso:welcome": '"done"', "kanso:appLayout": JSON.stringify(layout) },
    network: {
      "GET https://music.test/rest/ping*": ok(),
      "GET https://music.test/rest/scrobble*": ok(),
      "GET https://music.test/rest/getAlbumList2*": ok({ albumList2: { album: [] } }),
      "GET https://music.test/rest/getCoverArt*": { status: 404 },
      "GET https://music.test/rest/stream*": { body: "" },
      "GET https://music.test/rest/getUser*": ok({ user: { username: "me", adminRole: false } }),
      "GET https://music.test/rest/getStarred2*": ok({ starred2: { song: [], album: [], artist: [] } }),
      "GET https://music.test/rest/getPlaylists*": ok({ playlists: { playlist: [{ id: "p1", name: "Mix", owner: "me", songCount: entry.length }] } }),
      "GET https://music.test/rest/getPlaylist?*": ok({ playlist: { id: "p1", name: "Mix", owner: "me", songCount: entry.length, entry } }),
    },
  });
  await app.waitFor("id:server-url");
  await app.type("id:server-url", "music.test");
  await app.type("id:server-username", "me");
  await app.type("id:server-password", "pw");
  await app.press("id:server-submit");
  if (width >= 840) {
    await app.waitFor("id:side-playlists");
    await app.press("id:side-playlists");
  } else {
    await app.waitFor("id:tab-library");
    await app.press("id:tab-library");
    await app.press("id:library-playlists");
  }
  await app.press("id:playlist-p1");
  await app.press("id:playlist-play");
  await app.waitFor("id:player-bar");
  if (width < 840) {
    await app.press("id:player-open");
    await app.press("id:now-playing-queue");
  } else if (!app.layout("id:queue")) {
    await app.press("id:player-queue");
  }
  await app.waitFor("id:queue-row-s0");
  return app;
}

const top = (app: App, id: string) => app.layout(`id:queue-row-${id}`)?.y ?? Infinity;
/** The songs as the queue shows them, top to bottom. */
const order = (app: App, count = 5) =>
  Array.from({ length: count }, (_, i) => `s${i}`)
    .sort((a, b) => top(app, a) - top(app, b))
    .join(" ");
const opens = (app: App) => app.audio().filter((call) => call.command === "open").length;
const shows = (app: App, expected: string) => app.waitUntil(() => order(app) === expected);

test("the mouse drags a queue row at once or after a hold, and the song goes on playing", async () => {
  const app = await openQueue();
  await app.waitUntil(() => opens(app) === 1);
  await app.drag("id:queue-row-main-s1", { y: 112 });
  await shows(app, "s0 s2 s3 s1 s4");
  await app.drag("id:queue-row-main-s4", { y: -112 }, { hold: 700 });
  await shows(app, "s0 s2 s4 s3 s1");
  // Across the current song, and the current song itself.
  await app.drag("id:queue-row-main-s2", { y: -60 });
  await shows(app, "s2 s0 s4 s3 s1");
  await app.drag("id:queue-row-main-s0", { y: 112 });
  await shows(app, "s2 s4 s3 s0 s1");
  expect(opens(app)).toBe(1);
});

test("a click plays, letting go of a held row does nothing, a cancelled drag puts it back", async () => {
  const app = await openQueue();
  await app.waitUntil(() => opens(app) === 1);
  await app.longPress("id:queue-row-main-s2");
  await app.wait(100);
  expect(opens(app)).toBe(1);
  expect(order(app)).toBe("s0 s1 s2 s3 s4");

  await app.press("id:queue-row-main-s2");
  await app.waitUntil(() => opens(app) === 2);

  // An unsteady click: too far for the eye to call it still, too short to be a move.
  await app.drag("id:queue-row-main-s3", { y: 6 });
  await app.waitUntil(() => opens(app) === 3);
  await app.wait(100);
  expect(opens(app)).toBe(3);

  // Out and back to its own place is a drag that changed its mind.
  await app.dragAndHold("id:queue-row-main-s1", { y: 25 });
  await app.drop();
  await app.wait(100);
  expect(opens(app)).toBe(3);
  expect(order(app)).toBe("s0 s1 s2 s3 s4");
});

test("a finger holds to drag; a quick swipe scrolls", async () => {
  const app = await openQueue({ platform: "android", width: 390, height: 700, count: 30 });
  const start = top(app, "s1");
  await app.drag("id:queue-row-main-s3", { y: -100 });
  await app.waitUntil(() => top(app, "s1") < start);
  expect(order(app)).toBe("s0 s1 s2 s3 s4");
  await app.drag("id:queue-row-main-s4", { y: 120 }, { hold: 700 });
  await app.waitUntil(() => top(app, "s4") > top(app, "s6"));
  expect(opens(app)).toBe(1);
  // Only the menu fits a phone's row.
  expect(app.layout("id:queue-remove-4")).toBeFalsy();
  expect(app.layout("id:queue-menu-4")).toBeTruthy();
});

test("a long queue scrolls while a row is held at its edge", async () => {
  const app = await openQueue({ count: 100, layout: "classic" });
  const list = app.layout("id:queue")!;
  const row = app.layout("id:queue-row-main-s1")!;
  await app.dragAndHold("id:queue-row-main-s1", { y: list.y + list.height - 5 - (row.y + row.height / 2) });
  await app.wait(750);
  await app.drop();
  await app.waitFor("id:queue-row-s1");
  expect(app.shows("id:queue-row-s0")).toBe(false);
  expect(opens(app)).toBe(1);
});

test("the row menu moves and removes songs", async () => {
  const app = await openQueue();
  const choose = async (index: number, text: string) => {
    await app.press(`id:queue-menu-${index}`);
    await app.press(`text:${text}`);
  };
  await choose(3, "Play next");
  await shows(app, "s0 s3 s1 s2 s4");
  await choose(4, "Move up");
  await shows(app, "s0 s3 s1 s4 s2");
  await choose(0, "Move down");
  await shows(app, "s3 s0 s1 s4 s2");
  await choose(0, "Play next");
  await shows(app, "s0 s3 s1 s4 s2");
  await choose(1, "Remove");
  await app.waitUntil(() => !app.shows("id:queue-row-s3"));
  await app.press("id:queue-remove-1");
  await app.waitUntil(() => !app.shows("id:queue-row-s1"));
  expect(opens(app)).toBe(1);

  // What would change nothing is not offered.
  await app.press("id:queue-menu-0");
  await app.waitFor("text:Move down");
  expect(app.shows("text:Move up")).toBe(false);
  expect(app.shows("text:Play next")).toBe(false);
});

test("the full-screen queue drags its larger rows, the same song twice included", async () => {
  const app = await openQueue({ entry: [song(0), song(1), song(1), song(2), song(3), song(4)] });
  await app.press("id:player-open");
  await app.waitFor("id:now-playing-queue");
  await app.press("id:now-playing-queue");
  const tall = () => (app.layout("id:queue-row-s0")?.height ?? 0) >= 60;
  await app.waitUntil(tall);
  await app.drag("id:queue-row-main-s1", { y: 68 * 4 });
  await shows(app, "s0 s2 s3 s4 s1");
});

test("a list that changes during a drag still drops the row where it is shown", async () => {
  const app = await open("./src/components/reorder-list.fixture.tsx", { platform: "windows", width: 600, height: 700 });
  const ids = () => app.texts().find((text) => text.includes("i20 "))!.split(" ");
  const dragDuring = async (change: string) => {
    await app.press(`id:${change}`);
    await app.dragAndHold("id:row-main-i5", { y: 112 });
    await app.wait(1500);
    await app.drop();
  };
  await dragDuring("append");
  await app.waitUntil(() => ids().slice(4, 9).join(" ") === "i4 i6 i7 i5 i8");
  expect(ids().at(-1)).toBe("added");

  // Songs already played go from the start: the row stays between the same two.
  await app.drag("id:row-main-i5", { y: -112 });
  await app.waitUntil(() => ids().slice(4, 9).join(" ") === "i4 i5 i6 i7 i8");
  await dragDuring("trim");
  await app.waitUntil(() => ids().slice(0, 7).join(" ") === "i3 i4 i6 i7 i5 i8 i9");

  // The dragged row itself goes: nothing is left to drop.
  await dragDuring("trim-dragged");
  await app.wait(100);
  expect(ids().slice(0, 3).join(" ")).toBe("i11 i12 i13");
  expect(ids()).toHaveLength(32);
});
