import { resource, Scroll, signal, Text, View, type JSX } from "nsh";
import { t } from "../i18n";
import { formatTime } from "../lib/format";
import { formatDateTime } from "../lib/song-info";
import type { Album, Song } from "../lib/types";
import { openAlbum, openArtist } from "../navigation";
import { shuffled } from "../player/radio";
import { usePlayer } from "../player/store";
import { useDownloads } from "../state/downloads";
import { usePlaylists } from "../state/playlists";
import { useServers } from "../state/servers";
import { toast } from "../state/toasts";
import { Button } from "./button";
import { Cover } from "./cover";
import { ContextDropdown, type DropdownEntry } from "./dropdown";
import { FavoriteButton, RatingStars, showError } from "./favorite-rating";
import { Icon, type IconName } from "./icon";
import { InfoList, openShareItems, Sheet } from "./song-dialogs";

/**
 * Hearts and ratings changed this session, by album id. Album lists come from
 * different requests, so a change made in one place shows in the others.
 */
const changed = signal<Record<string, { starred?: boolean; rating?: number }>>({});

function patchAlbum(id: string, patch: { starred?: boolean; rating?: number }) {
  changed.set({ ...changed(), [id]: { ...changed()[id], ...patch } });
}

export const albumStarred = (album: Album) => changed()[album.id]?.starred ?? !!album.starred;
export const albumRating = (album: Album) => changed()[album.id]?.rating ?? album.userRating ?? 0;

/** Records a change the album page or info dialog made with its own heart or stars. */
export const noteAlbumChange = patchAlbum;

/** Stars or unstars `album` at once, turning back with an error toast if the server fails. */
export async function setAlbumStarred(album: Album, next: boolean) {
  const client = useServers().client();
  if (!client) return;
  const previous = albumStarred(album);
  patchAlbum(album.id, { starred: next });
  try {
    if (next) await client.star(album.id, "albumId");
    else await client.unstar(album.id, "albumId");
  } catch (error) {
    patchAlbum(album.id, { starred: previous });
    showError(error);
  }
}

/** Rates `album` 1–5 (0 clears) at once, turning back with an error toast if the server fails. */
export async function rateAlbum(album: Album, rating: number) {
  const client = useServers().client();
  if (!client) return;
  const previous = albumRating(album);
  patchAlbum(album.id, { rating });
  try {
    await client.setRating(album.id, rating);
  } catch (error) {
    patchAlbum(album.id, { rating: previous });
    showError(error);
  }
}

const infoAlbum = signal<Album | null>(null);
/** Shows the album's artist, year, genre, song count, length and plays. */
export const openAlbumInfo = (album: Album) => infoAlbum.set(album);

const item = (
  id: string,
  label: string,
  icon: IconName,
  extra: Partial<Exclude<DropdownEntry, "separator">> = {},
): DropdownEntry => ({ id, label, icon, ...extra });

/** An album's menu entries and what choosing one does, laid out like an artist's menu. */
export function albumMenu(props: { album: Album }) {
  const player = usePlayer();
  const playlists = usePlaylists();
  const downloads = useDownloads();
  const busy = signal(false);

  const entries = (): DropdownEntry[] => {
    const album = props.album;
    const list: DropdownEntry[] = [
      item("play", t("action.play"), "Play"),
      item("shuffle", t("album.shufflePlay"), "Shuffle"),
      item("playNext", t("action.playNext"), "ListEnd"),
      item("addToQueue", t("action.addToQueue"), "ListPlus"),
      "separator",
      item("star", t(albumStarred(album) ? "action.unlike" : "action.like"), "Heart"),
      item("addToPlaylist", t("playlist.addTo.action"), "ListMusic"),
      item("rate", t("action.rate"), "Star", {
        items: [
          ...[1, 2, 3, 4, 5].map((value) =>
            item(`rate-${value}`, value === 1 ? t("rating.oneStar") : t("rating.stars", { count: value }), "Star", {
              checked: albumRating(album) === value,
            }),
          ),
          "separator" as const,
          item("rate-0", t("rating.clear"), "X"),
        ],
      }),
      "separator",
    ];
    if (downloads.available()) list.push(item("download", t("download.downloadAll"), "Download"));
    list.push(item("share", t("action.share"), "Share2"));
    if (album.artistId) list.push(item("artist", t("action.goToArtist"), "MicVocal"));
    list.push(item("info", t("action.albumInfo"), "Info"));
    return list;
  };

  /** Loads the album's songs and hands them to `use`; one load at a time. */
  async function withSongs(use: (songs: Song[]) => void) {
    const client = useServers().client();
    if (!client || busy()) return;
    busy.set(true);
    try {
      const { songs } = await client.getAlbum(props.album.id);
      if (songs.length) use(songs);
      else toast(t("album.noSongs"));
    } catch (error) {
      showError(error);
    } finally {
      busy.set(false);
    }
  }

  function select(id: string) {
    const album = props.album;
    if (id.startsWith("rate-")) return void rateAlbum(album, Number(id.slice(5)));
    switch (id) {
      case "play":
        return void withSongs((songs) => player.playNow(songs, 0, album.name));
      case "shuffle":
        return void withSongs((songs) => player.playNow(shuffled(songs), 0, album.name));
      case "playNext":
        return void withSongs((songs) => player.playNext(songs));
      case "addToQueue":
        return void withSongs((songs) => player.addToQueue(songs));
      case "addToPlaylist":
        return void withSongs((songs) => playlists.openAddTo(songs));
      case "download":
        return void withSongs((songs) => downloads.download(songs));
      case "star":
        return void setAlbumStarred(album, !albumStarred(album));
      case "share":
        return openShareItems({ ids: [album.id], name: album.name, title: "share.albumTitle" });
      case "artist":
        return openArtist(album.artistId!, album.artist ?? "");
      case "info":
        return openAlbumInfo(album);
    }
  }

  return { entries, select, busy };
}

/** Opens the album's menu on a right click, or a held finger on touch screens, anywhere on `children`. */
export function AlbumContextMenu(props: { album: Album; children: JSX.Element }) {
  const menu = albumMenu(props);
  return (
    <ContextDropdown entries={menu.entries} onSelect={menu.select}>
      {props.children}
    </ContextDropdown>
  );
}

function AlbumInfoDialog() {
  const servers = useServers();
  // The card's album may be a short list entry; getAlbum has every field the server keeps.
  const details = resource(
    () => infoAlbum(),
    async (album) => {
      const client = servers.client();
      if (!client) return null;
      return client
        .getAlbum(album.id)
        .then(({ album: full, songs }) => ({ ...album, ...full, songCount: full.songCount ?? songs.length }))
        .catch(() => null);
    },
  );
  const album = () => details() ?? infoAlbum();
  const rows = () => {
    const current = album();
    if (!current) return [];
    const list: { label: string; value: string }[] = [];
    const add = (label: string, value: unknown) => {
      if (value !== undefined && value !== null && value !== "") list.push({ label, value: String(value) });
    };
    add(t("info.artist"), current.artist);
    add(t("info.year"), current.year);
    add(t("info.genre"), current.genres?.length ? current.genres.map((genre) => genre.name).join(", ") : current.genre);
    add(t("info.songs"), current.songCount);
    if (current.duration) add(t("info.duration"), formatTime(current.duration));
    add(t("info.playCount"), current.playCount);
    if (current.played) add(t("info.lastPlayed"), formatDateTime(current.played));
    if (current.created) add(t("info.added"), formatDateTime(current.created));
    return list;
  };
  const close = () => infoAlbum.set(null);
  return (
    <Sheet testID="album-info" open={Boolean(infoAlbum())} title={t("action.albumInfo")} onClose={close}>
      <View class="flex-row items-center gap-3">
        <Cover id={album()?.coverArt} size={120} class="size-14" />
        <Text testID="album-info-name" class="line-clamp-2 flex-1 font-medium text-popover-foreground">
          {album()?.name ?? ""}
        </Text>
      </View>
      <If when={infoAlbum()}>
        <View class="flex-row items-center gap-1">
          <FavoriteButton
            testID="album-info-star"
            starred={albumStarred(infoAlbum()!)}
            onChange={async (next) => {
              const current = infoAlbum()!;
              const client = servers.client();
              if (!client) return;
              await (next ? client.star(current.id, "albumId") : client.unstar(current.id, "albumId"));
              noteAlbumChange(current.id, { starred: next });
            }}
          />
          <RatingStars
            testID="album-info-rating"
            rating={albumRating(infoAlbum()!)}
            onRate={async (value) => {
              const current = infoAlbum()!;
              const client = servers.client();
              if (!client) return;
              await client.setRating(current.id, value);
              noteAlbumChange(current.id, { rating: value });
            }}
          />
        </View>
      </If>
      <Scroll class="shrink" contentClass="gap-4">
        <InfoList rows={rows()} />
        <If when={details.loading()}>
          <Text class="text-xs text-muted-foreground">{t("common.loading")}</Text>
        </If>
      </Scroll>
      <Button
        testID="album-info-open"
        class="flex-row items-center justify-center gap-2 rounded-(--radius) border border-input px-4 py-2 active:bg-muted"
        onPress={() => {
          const current = infoAlbum();
          close();
          if (current) openAlbum(current.id, current.name);
        }}
      >
        <Icon name="Disc3" size={16} color="foreground" />
        <Text class="text-foreground">{t("action.goToAlbum")}</Text>
      </Button>
    </Sheet>
  );
}

/** The dialogs album menus open; mounted once by the app. */
export function AlbumDialogs() {
  return <AlbumInfoDialog />;
}
