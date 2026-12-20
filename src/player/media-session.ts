import { effect, untracked } from "nsh";
import { MediaControls } from "kanso-native";
import { t } from "../i18n";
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
export function connectMediaControls(player: Player, controls: Pick<typeof MediaControls, "update" | "clear" | "command"> = MediaControls) {
  const servers = useServers();
  let shown = false;
  let lastPosition = 0;
  let lastAt = 0;
  let lastSong: ReturnType<Player["current"]>;
  let lastPlaying: boolean;
  let lastDuration: number;
  let lastSeek: number;

  let lastStation: ReturnType<Player["station"]> = null;
  let lastStationPlaying: boolean | undefined;

  effect(() => {
    const station = player.station();
    if (station) {
      const playing = player.playing();
      if (shown && station === lastStation && playing === lastStationPlaying) return;
      shown = true;
      lastStation = station;
      lastStationPlaying = playing;
      lastSong = null;
      // Live: no duration, so the system shows no seek bar.
      void controls.update({ title: station.name, artist: t("stations.live"), position: 0, playing });
      return;
    }
    lastStation = null;
    const song = player.current();
    const playing = player.playing();
    const duration = player.duration() || song?.duration || 0;
    const seek = player.seekRevision();
    const position = player.position();
    if (!song) {
      if (shown) void controls.clear();
      shown = false;
      return;
    }

    const now = Date.now();
    const expected = lastPosition + (playing ? (now - lastAt) / 1000 : 0);
    if (shown && song === lastSong && playing === lastPlaying && duration === lastDuration && seek === lastSeek &&
        Math.abs(position - expected) <= 3) return;

    const client = untracked(() => servers.client());
    shown = true;
    lastSong = song;
    lastPlaying = playing;
    lastDuration = duration;
    lastSeek = seek;
    lastPosition = position;
    lastAt = now;
    void controls.update({
      title: song.title,
      artist: song.artist || undefined,
      album: song.album || undefined,
      cover: song.coverArt && client ? client.coverUrl(song.coverArt, 512) : undefined,
      duration: duration > 0 ? duration * 1000 : undefined,
      position: position * 1000,
      playing,
    });
  });

  void (async () => {
    for (;;) {
      const command = await controls.command();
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
