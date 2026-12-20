import { createNavStack, type NavStackState } from "nsh/base";
import type { AlbumListType } from "./lib/types";

/** The library's pages: what StepUnder's router URLs were. */
export type Route =
  | { name: "home" }
  | { name: "album"; id: string; title: string }
  | { name: "artist"; id: string; title: string }
  | { name: "albums"; type: AlbumListType; title: string }
  | { name: "artists" }
  | { name: "library" }
  | { name: "playlists" }
  | { name: "playlist"; id: string; title: string }
  | { name: "search" }
  | { name: "favorites" }
  | { name: "genres" }
  | { name: "genre"; genre: string }
  | { name: "radio" }
  | { name: "profile" }
  | { name: "downloads" };

let stack: NavStackState<Route> | undefined;

/** The app's one navigation stack, so any component can open a page. */
export function useNav(): NavStackState<Route> {
  stack ??= createNavStack<Route>([{ name: "home" }]);
  return stack;
}

/** Forgets the stack (tests, and a server switch going back to home). */
export function resetNav() {
  stack = undefined;
}

export const openAlbum = (id: string, title = "") => useNav().push({ name: "album", id, title });
export const openArtist = (id: string, title = "") => useNav().push({ name: "artist", id, title });
export const openPlaylist = (id: string, title = "") => useNav().push({ name: "playlist", id, title });
