import { signal } from "nsh";
import { t, type MessageKey } from "../i18n";
import { subsonicErrorKey } from "../lib/subsonic";
import type { Song } from "../lib/types";
import { openAlbum, openArtist } from "../navigation";
import { usePlayer } from "../player/store";
import { useDownloads } from "../state/downloads";
import { usePlaylists } from "../state/playlists";
import { downloadOnStar } from "../state/settings";
import { useServers } from "../state/servers";
import { toast } from "../state/toasts";
import { Dropdown, type DropdownEntry } from "./dropdown";
import { Icon, type IconName } from "./icon";
import { openShare, openSongInfo } from "./song-dialogs";

/** Stars or unstars `song` on the server and in the player's state. */
export async function toggleStar(song: Song) {
  const client = useServers().client();
  const player = usePlayer();
  if (!client) return;
  const next = !player.isStarred(song);
  try {
    if (next) await client.star(song.id);
    else await client.unstar(song.id);
    player.patchSongStar(song.id, next);
    if (next && downloadOnStar()) useDownloads().download([song]);
  } catch (error) {
    toast(t(subsonicErrorKey(error) as MessageKey), undefined, "error");
  }
}

/** Rates `song` 1–5 (0 clears) on the server and in the player's state. */
export async function rateSong(song: Song, rating: number) {
  const client = useServers().client();
  if (!client) return;
  try {
    await client.setRating(song.id, rating);
    usePlayer().patchSongRating(song.id, rating);
  } catch (error) {
    toast(t(subsonicErrorKey(error) as MessageKey), undefined, "error");
  }
}

const item = (
  id: string,
  label: string,
  icon: IconName,
  extra: Partial<Exclude<DropdownEntry, "separator">> = {},
): DropdownEntry => ({ id, label, icon, ...extra });

type TrackMenuOptions = {
  song: Song;
  onPlay: () => void;
  /** Shows "remove from playlist". */
  onRemove?: () => void;
  /** Hides "go to album" on the album's own page. */
  inAlbum?: boolean;
};

/** A track's menu entries and what choosing one does: shared by the "more" button and the right-click menu. */
export function trackMenu(props: TrackMenuOptions) {
  const player = usePlayer();
  const playlists = usePlaylists();
  const downloads = useDownloads();
  const items = (): DropdownEntry[] => {
    const song = props.song;
    const list: DropdownEntry[] = [
      item("play", t("action.play"), "Play"),
      item("playNext", t("action.playNext"), "ListEnd"),
      item("addToQueue", t("action.addToQueue"), "ListPlus"),
      item("startRadio", t("action.startRadio"), "Radio"),
      "separator",
      item("star", t(player.isStarred(song) ? "action.unlike" : "action.like"), "Heart"),
      item("addToPlaylist", t("playlist.addTo.action"), "ListMusic"),
      item("rate", t("action.rate"), "Star", {
        items: [
          ...[1, 2, 3, 4, 5].map((value) =>
            item(`rate-${value}`, value === 1 ? t("rating.oneStar") : t("rating.stars", { count: value }), "Star", {
              checked: player.ratingOf(song) === value,
            }),
          ),
          "separator" as const,
          item("rate-0", t("rating.clear"), "X"),
        ],
      }),
    ];
    const nav: DropdownEntry[] = [];
    if (song.albumId && !props.inAlbum) nav.push(item("album", t("action.goToAlbum"), "Disc3"));
    if (song.artistId) nav.push(item("artist", t("action.goToArtist"), "MicVocal"));
    if (nav.length) list.push("separator", ...nav);
    list.push("separator");
    if (downloads.available()) {
      const state = downloads.status(song)?.state;
      if (state === "done") list.push(item("removeDownload", t("download.remove"), "Trash2", { destructive: true }));
      else if (state === "queued" || state === "downloading") list.push(item("cancelDownload", t("download.cancel"), "X"));
      else list.push(item("download", t(state === "error" ? "download.retry" : "download.download"), "Download"));
    }
    list.push(item("share", t("action.share"), "Share2"), item("info", t("action.songInfo"), "Info"));
    if (props.onRemove) list.push("separator", item("remove", t("playlist.removeSong"), "X", { destructive: true }));
    return list;
  };
  const busy = signal(false);
  function select(id: string) {
    const song = props.song;
    if (id.startsWith("rate-")) return void rateSong(song, Number(id.slice(5)));
    switch (id) {
      case "play":
        return props.onPlay();
      case "playNext":
        return player.playNext([song]);
      case "addToQueue":
        return player.addToQueue([song]);
      case "startRadio":
        return player.startRadio(song);
      case "star":
        busy.set(true);
        return void toggleStar(song).finally(() => busy.set(false));
      case "addToPlaylist":
        return playlists.openAddTo([song]);
      case "remove":
        return props.onRemove?.();
      case "album":
        return openAlbum(song.albumId!, song.album ?? "");
      case "artist":
        return openArtist(song.artistId!, song.artist ?? "");
      case "download":
        return downloads.download([song]);
      case "cancelDownload":
        return downloads.cancel([song]);
      case "removeDownload":
        return void downloads.remove([song]);
      case "share":
        return openShare(song);
      case "info":
        return openSongInfo(song);
    }
  }
  return { entries: items, select, busy };
}

/**
 * Everything a track can do, behind a "more" button.
 */
export function TrackMenu(props: TrackMenuOptions & { icon?: IconName; size?: number; testID?: string; class?: string }) {
  const { entries, select, busy } = trackMenu(props);
  return (
    <Dropdown
      testID={props.testID ?? `menu-${props.song.id}`}
      entries={entries()}
      disabled={busy()}
      accessibilityLabel={t("action.more")}
      class={`rounded-(--radius) p-2 hover:bg-muted active:bg-muted ${props.class ?? ""}`}
      onSelect={(id) => select(id)}
    >
      <Icon name={props.icon ?? "Ellipsis"} size={props.size ?? 18} color="muted-foreground" />
    </Dropdown>
  );
}
