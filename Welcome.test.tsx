import { expect, open, test } from "nsh/test";

const ok = (extra: object = {}) => ({
  body: { "subsonic-response": { status: "ok", version: "1.16.1", ...extra } },
});
const network = {
  "GET https://music.test/rest/getAlbumList2*": ok({ albumList2: { album: [] } }),
  "GET https://music.test/rest/*": ok(),
};

type App = Awaited<ReturnType<typeof open>>;
type Options = { width?: number; height?: number; platform?: "windows" | "linux" | "android"; storage?: Record<string, string> };

async function login(app: App) {
  await app.waitFor("id:server-url");
  await app.type("id:server-url", "music.test");
  await app.type("id:server-username", "me");
  await app.type("id:server-password", "pw");
  await app.press("id:server-submit");
  await app.waitFor("id:home");
}

async function connect(options: Options = {}) {
  const app = await open("./App.tsx", { network, platform: "windows", width: 1280, height: 800, ...options });
  await login(app);
  return app;
}

test("the first server opens the display settings, which apply at once and are asked only once", async () => {
  const app = await connect();
  await app.waitFor("id:welcome");
  expect(app.storage()["kanso:welcome"]).toBe('"pending"');

  await app.press("id:welcome-theme-light");
  await app.press("id:accent-green");
  await app.waitFor("text:1 / 4");
  await app.press("id:welcome-next");
  await app.press("id:welcome-layout-panels");
  await app.waitFor("id:rail");
  await app.press("id:welcome-next");
  await app.press("id:welcome-style-glass");
  await app.waitUntil(() => app.storage()["kanso:uiStyle"] === '"glass"');
  expect(app.storage()["kanso:theme"]).toBe('"light"');
  expect(app.storage()["kanso:accent"]).toBe('"green"');
  expect(app.storage()["kanso:appLayout"]).toBe('"panels"');

  await app.press("id:welcome-next");
  await app.press("id:welcome-font-prompt");
  await app.waitUntil(() => app.storage()["kanso:font"] === '"prompt"');

  await app.press("id:welcome-done");
  await app.waitUntil(() => !app.shows("id:welcome"));
  expect(app.storage()["kanso:welcome"]).toBe('"done"');
});

test("Back returns to the step before, and the buttons stay where they are", async () => {
  const app = await connect();
  await app.waitFor("id:welcome");
  const y = app.layout("id:welcome-next")!.y;
  await app.press("id:welcome-next");
  await app.waitFor("id:welcome-layout-classic");
  expect(app.shows("id:welcome-theme-dark")).toBe(false);
  expect(app.layout("id:welcome-next")!.y).toBe(y);
  await app.press("id:welcome-next");
  expect(app.layout("id:welcome-next")!.y).toBe(y);
  await app.press("id:welcome-next");
  expect(app.layout("id:welcome-done")!.y).toBe(y);
  await app.press("id:welcome-back");
  await app.waitFor("id:welcome-style-glass");
  await app.press("id:welcome-back");
  await app.press("id:welcome-back");
  await app.waitFor("id:welcome-theme-dark");
  await app.press("id:welcome-skip");
  await app.waitUntil(() => !app.shows("id:welcome"));
  expect(app.storage()["kanso:welcome"]).toBe('"done"');
});

test("Escape keeps the defaults and does not ask again", async () => {
  const app = await connect();
  await app.waitFor("id:welcome");
  await app.keyboard.press("escape");
  await app.waitUntil(() => !app.shows("id:welcome"));
  expect(app.storage()["kanso:welcome"]).toBe('"done"');
  expect(app.storage()["kanso:theme"]).toBeUndefined();
});

test("a popup left open comes back, and saved servers or an answered popup do not open it", async () => {
  const saved = { id: "a", name: "Old", url: "https://old.test", username: "me", savePassword: false, createdAt: 1 };
  const servers = { "kanso:servers": JSON.stringify([saved]) };
  const pending = await connect({ storage: { ...servers, "kanso:welcome": '"pending"' } });
  await pending.waitFor("id:welcome");

  const answered = await connect({ storage: { "kanso:welcome": '"done"' } });
  await answered.waitFor("text:Connected to music.test");
  expect(answered.shows("id:welcome")).toBe(false);

  const existing = await connect({ storage: servers });
  await existing.waitFor("text:Connected to music.test");
  expect(existing.shows("id:welcome")).toBe(false);
  // Saved, so removing that server and adding it again does not ask either.
  expect(existing.storage()["kanso:welcome"]).toBe('"done"');
});

test("phones and Linux get only the settings they have, with the button in reach", async () => {
  const phone = await connect({ platform: "android", width: 360, height: 640 });
  await phone.waitFor("id:welcome");
  await phone.waitFor("text:1 / 3");
  for (const id of ["welcome-style-glass", "welcome-font-prompt"]) {
    const button = phone.layout("id:welcome-next")!;
    expect(button.y + button.height <= 640).toBe(true);
    await phone.press("id:welcome-next");
    await phone.waitFor(`id:${id}`);
  }
  await phone.waitFor("id:welcome-done");

  const linux = await connect({ platform: "linux" });
  await linux.waitFor("text:1 / 3");
  await linux.press("id:welcome-next");
  await linux.waitFor("id:welcome-layout-panels");
  await linux.press("id:welcome-next");
  await linux.waitFor("id:welcome-font-system");
});
