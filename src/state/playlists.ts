import { signal, type Accessor } from "nsh";
import { openPlaylist, useNav } from "../navigation";
import { t, type MessageKey } from "../i18n";
import { subsonicErrorKey, type SubsonicClient } from "../lib/subsonic";
import type { Playlist, Song } from "../lib/types";
import { useServers, type ServersStore } from "./servers";
import { toast } from "./toasts";

/** A picked playlist cover, ready to upload. */
export interface CoverImage {
  blob: Blob;
  filename: string;
}

export interface PlaylistFormValues {
  name: string;
  comment: string;
  isPublic: boolean;
  /** `undefined` keeps the current cover, `null` removes the custom one. */
  image: CoverImage | null | undefined;
}

/** What the app shows besides toasts; the UI wires it to its `NavStack`. */
export interface PlaylistsNavigation {
  openPlaylist(id: string): void;
  /** A playlist page showing `id` was deleted: go back to the list. */
  closePlaylist(id: string): void;
}

/** Which playlist dialog is open, for the Phase 4 dialogs to render. */
export type PlaylistDialog =
  | { kind: "none" }
  | { kind: "form"; playlist: Playlist | null; songs: Song[] }
  | { kind: "add"; songs: Song[] }
  | { kind: "delete"; playlist: Playlist };

export interface PlaylistsStore {
  playlists: Accessor<Playlist[]>;
  loading: Accessor<boolean>;
  error: Accessor<unknown>;
  reload: () => Promise<void>;
  /** Playlists the signed-in user may change: their own, or all for admins. */
  editable: Accessor<Playlist[]>;
  canEdit: (playlist: Playlist | undefined | null) => boolean;
  /** Increments whenever a playlist changes, so open pages can refetch. */
  revision: Accessor<number>;
  coverKey: (id: string) => number;
  dialog: Accessor<PlaylistDialog>;
  closeDialog: () => void;
  openCreate: (songs?: Song[]) => void;
  openEdit: (playlist: Playlist) => void;
  openDelete: (playlist: Playlist) => void;
  openAddTo: (songs: Song[]) => void;
  /** The form dialog's submit: creates or updates; throws a message to show. */
  submitForm: (values: PlaylistFormValues) => Promise<void>;
  addTo: (playlist: Playlist) => Promise<void>;
  confirmDelete: () => Promise<void>;
}

function errorMessage(error: unknown) {
  return t(subsonicErrorKey(error) as MessageKey);
}

/**
 * The user's playlists and the actions on them. StepUnder's provider also
 * rendered the dialogs and called the router; here those are the UI's
 * (`dialog()`, `navigation`), and `reload()` replaces `createResource`: call
 * it when `servers.client()` changes.
 */
export function createPlaylistsStore(
  servers: ServersStore = useServers(),
  navigation: PlaylistsNavigation = { openPlaylist() {}, closePlaylist() {} },
): PlaylistsStore {
  const list = signal<Playlist[]>([]);
  const loading = signal(false);
  const error = signal<unknown>(undefined);
  const admin = signal(false);
  const revision = signal(0);
  const coverKeys = signal<Record<string, number>>({});
  const dialog = signal<PlaylistDialog>({ kind: "none" });
  let loadedFor: SubsonicClient | null = null;
  let request = 0;

  async function reload() {
    const client = servers.client();
    const id = (request += 1);
    if (!client) {
      list.set([]);
      admin.set(false);
      loadedFor = null;
      return;
    }
    loading.set(true);
    try {
      const [playlists, isAdmin] = await Promise.all([
        client.getPlaylists(),
        loadedFor === client ? Promise.resolve(admin()) : client.isAdmin(),
      ]);
      if (id !== request) return;
      list.set(playlists);
      admin.set(isAdmin);
      error.set(undefined);
      loadedFor = client;
    } catch (failure) {
      if (id === request) error.set(failure);
    } finally {
      if (id === request) loading.set(false);
    }
  }

  function canEdit(playlist: Playlist | undefined | null) {
    const client = servers.client();
    if (!playlist || !client) return false;
    if (admin()) return true;
    // Servers that omit the owner only list the user's own playlists.
    return !playlist.owner || playlist.owner === client.username;
  }

  function changed() {
    revision.update((value) => value + 1);
    void reload();
  }

  function bumpCover(id: string) {
    coverKeys.update((keys) => ({ ...keys, [id]: (keys[id] ?? 0) + 1 }));
  }

  /** Uploads or removes the cover; reports failures without undoing the rest. */
  async function applyImage(id: string, image: CoverImage | null | undefined) {
    const client = servers.client();
    if (!client || image === undefined) return true;
    try {
      if (image) await client.uploadPlaylistImage(id, image.blob, image.filename);
      else await client.removePlaylistImage(id);
      bumpCover(id);
      return true;
    } catch (failure) {
      const key = subsonicErrorKey(failure);
      toast(
        t("playlist.toast.imageFailed"),
        key === "error.unsupported" ? t("playlist.toast.imageUnsupported") : errorMessage(failure),
        "error",
      );
      return false;
    }
  }

  async function submitForm(values: PlaylistFormValues) {
    const client = servers.client();
    const current = dialog();
    if (!client) throw new Error(t("empty.noServer"));
    const existing = current.kind === "form" ? current.playlist : null;
    const songs = current.kind === "form" ? current.songs : [];

    try {
      if (existing) {
        await client.updatePlaylist(existing.id, {
          name: values.name,
          comment: values.comment,
          public: values.isPublic,
        });
        await applyImage(existing.id, values.image);
        toast(t("toast.saved"), undefined, "success");
        changed();
        return;
      }

      const created = await client.createPlaylist(values.name, songs.map((song) => song.id));
      // createPlaylist only takes a name and songs; the rest needs an update.
      if (values.comment || values.isPublic) {
        await client.updatePlaylist(created.id, {
          comment: values.comment || undefined,
          public: values.isPublic,
        });
      }
      await applyImage(created.id, values.image);
      toast(
        t("playlist.toast.created", { name: values.name }),
        songs.length ? t("playlist.songCount", { count: songs.length }) : undefined,
        "success",
      );
      changed();
      if (!songs.length) navigation.openPlaylist(created.id);
    } catch (failure) {
      throw new Error(errorMessage(failure));
    }
  }

  async function addTo(playlist: Playlist) {
    const client = servers.client();
    const current = dialog();
    const songs = current.kind === "add" ? current.songs : [];
    if (!client || !songs.length) return;
    try {
      await client.updatePlaylist(playlist.id, { songIdsToAdd: songs.map((song) => song.id) });
      toast(
        t("playlist.toast.added", { name: playlist.name }),
        t("playlist.songCount", { count: songs.length }),
        "success",
      );
      changed();
    } catch (failure) {
      toast(errorMessage(failure), undefined, "error");
      throw failure;
    }
  }

  async function confirmDelete() {
    const client = servers.client();
    const current = dialog();
    if (!client || current.kind !== "delete") return;
    const target = current.playlist;
    try {
      await client.deletePlaylist(target.id);
      toast(t("playlist.toast.deleted", { name: target.name }), undefined, "success");
      navigation.closePlaylist(target.id);
      changed();
    } catch (failure) {
      toast(errorMessage(failure), undefined, "error");
      throw failure;
    }
  }

  return {
    playlists: () => list(),
    loading: () => loading(),
    error: () => error(),
    reload,
    editable: () => list().filter(canEdit),
    canEdit,
    revision: () => revision(),
    coverKey: (id) => coverKeys()[id] ?? 0,
    dialog: () => dialog(),
    closeDialog: () => dialog.set({ kind: "none" }),
    openCreate: (songs = []) => dialog.set({ kind: "form", playlist: null, songs }),
    openEdit: (playlist) => dialog.set({ kind: "form", playlist, songs: [] }),
    openDelete: (playlist) => dialog.set({ kind: "delete", playlist }),
    openAddTo(songs) {
      if (!songs.length) return;
      dialog.set({ kind: "add", songs });
      void reload();
    },
    submitForm,
    addTo,
    confirmDelete,
  };
}

let shared: PlaylistsStore | undefined;

/** The app's playlists store, wired to the navigation stack. */
export function usePlaylists(): PlaylistsStore {
  shared ??= createPlaylistsStore(useServers(), {
    openPlaylist: (id) => openPlaylist(id),
    closePlaylist(id) {
      const nav = useNav();
      const page = nav.routes().find((route) => route.name === "playlist" && route.id === id);
      if (page) nav.remove(page);
    },
  });
  return shared;
}
