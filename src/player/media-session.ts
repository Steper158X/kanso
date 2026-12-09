import { effect, untracked } from "nsh";
import { MediaControls } from "kanso-native";
import { useServers } from "../state/servers";
import type { Player } from "./store";

/**
 * The system's media controls (`MediaControls` of `ext/kanso-native`): the
 * lock screen, the notification shade, Windows' media flyout, MPRIS on Linux,
 * and media keys. StepUnder did this with `navigator.mediaSession`.
 *
 * What plays goes to the system when the song, playing/paused, the duration
 * changes, or the position jumps (a seek); the commands the user gives there
 * come back one at a time and go to the player.
 */
export function connectMediaControls(player: Player) {
  const servers = useServers();
  let shown = false;
  let lastPosition = 0;
  let lastAt = 0;

  function push(position: number) {
    const state = untracked(() => player.state());
    const song = untracked(() => player.current());
    if (!song) {
      if (shown) void MediaControls.clear();
      shown = false;
      return;
    }
    const client = untracked(() => servers.client());
    const duration = state.duration || song.duration || 0;
    shown = true;
    lastPosition = position;
    lastAt = Date.now();
    void MediaControls.update({
      title: song.title,
      artist: song.artist || undefined,
      album: song.album || undefined,
      cover: song.coverArt && client ? client.coverUrl(song.coverArt, 512) : undefined,
      duration: duration > 0 ? duration * 1000 : undefined,
      position: position * 1000,
      playing: state.playing,
    });
  }

  effect(() => {
    const song = player.current();
    const state = player.state();
    // What these read decides when to push again.
    void [song?.id, song?.title, state.playing, state.duration];
    push(untracked(() => player.state().position));
  });

  // A jump in the position (a seek, here or there): the system's timeline follows.
  effect(() => {
    const { position, playing } = player.state();
    if (!shown) return;
    const expected = lastPosition + (playing ? (Date.now() - lastAt) / 1000 : 0);
    if (Math.abs(position - expected) > 3) push(position);
  });

  void (async () => {
    for (;;) {
      const command = await MediaControls.command();
      if (!command) continue;
      handle(player, command);
    }
  })();
}

/** What a command from the system does to the player. */
export function handle(player: Player, command: string) {
  const [name, value] = command.split(":");
  switch (name) {
    case "play":
      return player.play();
    case "pause":
      return player.pause();
    case "toggle":
      return player.toggle();
    case "next":
      return player.next();
    case "previous":
      return player.previous();
    case "stop":
      return player.pause();
    case "seek":
      return player.seek(Number(value) / 1000);
    case "seekBy":
      return player.seek(player.state().position + Number(value) / 1000);
  }
}
