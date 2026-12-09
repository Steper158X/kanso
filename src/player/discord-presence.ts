import { effect, untracked } from "nsh";
import { DiscordPresence } from "kanso-native";
import { t } from "../i18n";
import { discordPresence } from "../state/settings";
import type { Player } from "./store";

/**
 * The song playing on the user's Discord profile (`DiscordPresence` of
 * `ext/kanso-native`), while the "Discord Rich Presence" setting is on.
 * StepUnder did this in its player store.
 *
 * Discord draws the progress bar from the start and end times, so the
 * presence is sent again only when the song, playing/paused or the duration
 * changes, or the position jumps (a seek). No cover goes with it: a Subsonic
 * cover URL carries the user's login token.
 */
export function connectDiscordPresence(player: Player) {
  if (!DiscordPresence.supported()) return;
  let shown = false;
  let lastPosition = 0;
  let lastAt = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;

  function push() {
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
    void DiscordPresence.update({
      // Paused: "Paused" on the first line, the song on the second.
      details: playing ? song.title || app : t("player.paused"),
      state: playing ? byline || app : [song.title, song.artist].filter(Boolean).join(" • ") || app,
      start,
      end: start === undefined ? undefined : start + Math.round(duration * 1000),
      paused: !playing,
    });
  }

  /** Several changes come at once (a new song: queue, index, duration): send once. */
  function schedule() {
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => {
      timer = undefined;
      push();
    }, 250);
  }

  effect(() => {
    void [discordPresence(), player.current()?.id, player.playing(), player.duration()];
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
