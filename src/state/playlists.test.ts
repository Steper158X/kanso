import { expect, test } from "nsh/test";
import type { Song } from "../lib/types";
import { createPlaylistsStore } from "./playlists";
import { createServersStore } from "./servers";
import { toasts } from "./toasts";

type Call = { endpoint: string; params: URLSearchParams };
const calls: Call[] = [];
const replies: Record<string, object> = {
  ping: {},
  getUser: { user: { adminRole: false } },
  getPlaylists: {
    playlists: {
      playlist: [
        { id: "p1", name: "Mine", owner: "me" },
        { id: "p2", name: "Theirs", owner: "someone" },
      ],
    },
  },
  createPlaylist: { playlist: { id: "p3", name: "New" } },
  updatePlaylist: {},
  deletePlaylist: {},
};
globalThis.fetch = (async (input: any, init?: RequestInit) => {
  const url = new URL(String(input));
  const endpoint = url.pathname.split("/").pop()!;
  const params = new URLSearchParams(init?.body ? String(init.body) : url.search);
  calls.push({ endpoint, params });
  return new Response(JSON.stringify({
    "subsonic-response": { status: "ok", ...(replies[endpoint] ?? {}) },
  }));
}) as typeof fetch;

const song = (id: string) => ({ id, title: id }) as Song;

async function setup() {
  const servers = createServersStore();
  await servers.init();
  await servers.addServer({ name: "", url: "music.test", username: "me", password: "pw", savePassword: false });
  const opened: string[] = [];
  const closed: string[] = [];
  const store = createPlaylistsStore(servers, {
    openPlaylist: (id) => opened.push(id),
    closePlaylist: (id) => closed.push(id),
  });
  await store.reload();
  return { store, opened, closed };
}

test("loads playlists and limits editing to the owner", async () => {
  const { store } = await setup();
  expect(store.playlists().map((p) => p.id)).toEqual(["p1", "p2"]);
  expect(store.editable().map((p) => p.id)).toEqual(["p1"]);
  expect(store.canEdit({ id: "x", name: "no owner" })).toBe(true);
});

test("creates from the form, adds songs and deletes", async () => {
  const { store, opened, closed } = await setup();

  store.openCreate();
  await store.submitForm({ name: "New", comment: "hi", isPublic: false, image: undefined });
  expect(opened).toEqual(["p3"]);
  const update = calls.filter((c) => c.endpoint === "updatePlaylist").pop()!;
  expect(update.params.get("comment")).toBe("hi");
  expect(store.revision()).toBe(1);

  store.openAddTo([song("s1"), song("s2")]);
  expect(store.dialog().kind).toBe("add");
  await store.addTo(store.playlists()[0]);
  const add = calls.filter((c) => c.endpoint === "updatePlaylist").pop()!;
  expect(add.params.getAll("songIdToAdd")).toEqual(["s1", "s2"]);

  store.openDelete(store.playlists()[0]);
  await store.confirmDelete();
  expect(closed).toEqual(["p1"]);
  expect(toasts().length).toBeGreaterThan(0);
});
