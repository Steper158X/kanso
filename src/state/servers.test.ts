import { afterEach, expect, test } from "nsh/test";
import { getSecret, secretAccount } from "../lib/secrets";
import { readSetting } from "../lib/storage";
import { createServersStore } from "./servers";

const realFetch = globalThis.fetch;
let answer: "ok" | "auth" = "ok";
globalThis.fetch = (async () => new Response(JSON.stringify({
  "subsonic-response": answer === "ok"
    ? { status: "ok" }
    : { status: "failed", error: { code: 40, message: "Wrong password" } },
}))) as typeof fetch;
afterEach(() => {
  answer = "ok";
});

const input = { name: "", url: "music.test", username: " me ", password: "pw", savePassword: true };

test("adds, persists, reloads and removes a server", async () => {
  const store = createServersStore();
  await store.init();
  expect(store.ready()).toBe(true);
  const server = await store.addServer(input);
  expect(server.name).toBe("music.test");
  expect(server.username).toBe("me");
  expect(store.activeServer()?.id).toBe(server.id);
  expect(store.client()?.baseUrl).toBe("https://music.test");
  expect(await getSecret(secretAccount(server.id))).toBe("pw");

  // A fresh launch reconnects to the saved server with its saved password.
  const next = createServersStore();
  await next.init();
  expect(next.servers().length).toBe(1);
  expect(next.activeId()).toBe(server.id);
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(next.client()).not.toBeNull();

  await next.removeServer(server.id);
  expect(next.client()).toBeNull();
  expect(await readSetting("servers", [1])).toEqual([]);
  expect(await getSecret(secretAccount(server.id))).toBeNull();
});

test("a wrong password keeps nothing and reports the error key", async () => {
  const store = createServersStore();
  await store.init();
  const server = await store.addServer({ ...input, savePassword: false });
  expect(await getSecret(secretAccount(server.id))).toBeNull();
  await store.disconnect();
  expect(await store.connect(server.id)).toBe("connected");

  answer = "auth";
  await expect(store.connectWithPassword(server.id, "bad", true)).rejects.toThrow();
  expect(store.startupError()).toBe("error.authFailed");
  expect(store.connectingId()).toBeNull();
  await store.removeServer(server.id);
  globalThis.fetch = realFetch;
});
