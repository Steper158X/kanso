import { effect, untracked } from "nsh";
import { DiscordPresence } from "kanso-native";
import { t } from "../i18n";
import { findPublicCover } from "../lib/public-cover";
import type { Song } from "../lib/types";
import { useServers } from "../state/servers";
import { discordCover, discordPresence } from "../state/settings";
import type { Player } from "./store";

/**
 * The song playing on the user's Discord profile (`DiscordPresence` of
 * `ext/kanso-native`), while the "Discord Rich Presence" setting is on.
 * StepUnder did this in its player store.
 *
 * Discord draws the progress bar from the start and end times, so the
 * presence is sent again only when the song, playing/paused or the duration
 * changes, or the position jumps (a seek). The server's cover never goes
 * with it (a Subsonic cover URL carries the user's login token): with the
 * "Album cover" setting on, a public one is looked up by album instead.
 */
export function connectDiscordPresence(player: Player) {
  if (!DiscordPresence.supported()) return;
  const servers = useServers();
  let shown = false;
  let lastPosition = 0;
  let lastAt = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  /** Each push's number: a cover lookup that ends after a newer push is dropped. */
  let pushes = 0;
  /** Album → its public cover (null: none), so each album is looked up once. */
  const covers = new Map<string, Promise<string | null>>();

  function coverFor(song: Song): Promise<string | null> {
    if (!song.album || !song.artist) return Promise.resolve(null);
    const key = song.albumId ?? `${song.artist}\u0000${song.album}`;
    let cover = covers.get(key);
    if (!cover) {
      cover = (async () => {
        const client = untracked(() => servers.client());
        const album = song.albumId && client ? await client.getAlbum(song.albumId).catch(() => null) : null;
        const mbid = (album?.album as { musicBrainzId?: unknown } | undefined)?.musicBrainzId;
        return findPublicCover({
          artist: song.artist,
          album: song.album,
          musicBrainzId: typeof mbid === "string" && mbid ? mbid : undefined,
        });
      })();
      covers.set(key, cover);
    }
    return cover;
  }

  async function push() {
    const push = ++pushes;
    const song = untracked(() => player.current());
    if (!untracked(discordPresence) || !song) {
      if (shown) void DiscordPresence.clear();
      shown = false;
      return;
    }
    const playing = untracked(() => player.playing());
    const duration = untracked(() => player.duration()) || song.duration || 0;
    const position = Math.min(Math.max(untracked(() => player.position()), 0), duration || Infinity);
    const app = t("app.name");
    const byline = [song.artist, song.album].filter(Boolean).join(" • ");
    const start = playing && duration > 0 ? Date.now() - Math.round(position * 1000) : undefined;
    shown = true;
    lastPosition = position;
    lastAt = Date.now();
    const image = untracked(discordCover) ? await coverFor(song) : null;
    // A newer push (another song, a setting turned off) went out meanwhile.
    if (push !== pushes) return;
    void DiscordPresence.update({
      // Paused: "Paused" on the first line, the song on the second.
      details: playing ? song.title || app : t("player.paused"),
      state: playing ? byline || app : [song.title, song.artist].filter(Boolean).join(" • ") || app,
      start,
      end: start === undefined ? undefined : start + Math.round(duration * 1000),
      paused: !playing,
      image,
      album: image ? song.album : undefined,
    });
  }

  /** Several changes come at once (a new song: queue, index, duration): send once. */
  function schedule() {
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => {
      timer = undefined;
      void push();
    }, 250);
  }

  effect(() => {
    void [discordPresence(), discordCover(), player.current()?.id, player.playing(), player.duration()];
    schedule();
  });

  // A jump in the position: Discord's progress bar follows.
  effect(() => {
    const position = player.position();
    if (!shown) return;
    const playing = untracked(() => player.playing());
    const expected = lastPosition + (playing ? (Date.now() - lastAt) / 1000 : 0);
    if (Math.abs(position - expected) > 3) schedule();
  });
}
