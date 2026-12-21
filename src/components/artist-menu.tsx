import { resource, Scroll, signal, Text, View, type JSX } from "nsh";
import { t } from "../i18n";
import { loadArtistInfo } from "../lib/artist-info";
import type { SubsonicClient } from "../lib/subsonic";
import type { Artist, Song } from "../lib/types";
import { openArtist } from "../navigation";
import { shuffled } from "../player/radio";
import { usePlayer } from "../player/store";
import { useDownloads } from "../state/downloads";
import { usePlaylists } from "../state/playlists";
import { useServers } from "../state/servers";
import { toast } from "../state/toasts";
import { Button } from "./button";
import { Cover } from "./cover";
import { ContextDropdown, Dropdown, type DropdownEntry } from "./dropdown";
import { markRatingRefused, ratingRefusedFor, rejectedByServer, showError } from "./favorite-rating";
import { Icon, type IconName } from "./icon";
import { InfoList, openShareItems, Sheet } from "./song-dialogs";

/** Every song of the artist, album by album in the order the server lists the albums. */
export async function loadArtistSongs(client: SubsonicClient, artistId: string): Promise<Song[]> {
  const { albums } = await client.getArtist(artistId);
  const lists = await Promise.all(albums.map((album) => client.getAlbum(album.id).then(({ songs }) => songs)));
  return lists.flat();
}

/**
 * Hearts and ratings changed this session, by artist id. Artist lists come
 * from different requests, so a change made in one place shows in the others.
 */
const changed = signal<Record<string, { starred?: boolean; rating?: number }>>({});

function patchArtist(id: string, patch: { starred?: boolean; rating?: number }) {
  changed.set({ ...changed(), [id]: { ...changed()[id], ...patch } });
}

export const artistStarred = (artist: Artist) => changed()[artist.id]?.starred ?? !!artist.starred;
export const artistRating = (artist: Artist) => changed()[artist.id]?.rating ?? artist.userRating ?? 0;

/** Stars or unstars `artist` at once, turning back with an error toast if the server fails. */
export async function setArtistStarred(artist: Artist, next: boolean) {
  const client = useServers().client();
  if (!client) return;
  const previous = artistStarred(artist);
  patchArtist(artist.id, { starred: next });
  try {
    if (next) await client.star(artist.id, "artistId");
    else await client.unstar(artist.id, "artistId");
  } catch (error) {
    patchArtist(artist.id, { starred: previous });
    showError(error);
  }
}

/**
 * Rates `artist` 1–5 (0 clears) at once, turning back if the server fails. A server that refuses
 * artist ratings hides them for the session, as on the artist page.
 */
export async function rateArtist(artist: Artist, rating: number) {
  const client = useServers().client();
  if (!client) return;
  const previous = artistRating(artist);
  patchArtist(artist.id, { rating });
  try {
    await client.setRating(artist.id, rating);
  } catch (error) {
    patchArtist(artist.id, { rating: previous });
    if (rejectedByServer(error)) markRatingRefused("artist");
    else showError(error);
  }
}

/** Records a change the artist page made with its own heart or stars. */
export const noteArtistChange = patchArtist;

const infoArtist = signal<Artist | null>(null);
/** Shows the artist's album and song counts and the start of its biography. */
export const openArtistInfo = (artist: Artist) => infoArtist.set(artist);

const item = (
  id: string,
  label: string,
  icon: IconName,
  extra: Partial<Exclude<DropdownEntry, "separator">> = {},
): DropdownEntry => ({ id, label, icon, ...extra });

/** An artist's menu entries and what choosing one does: shared by the card's right-click menu and the artist page's "more" button. */
export function artistMenu(props: { artist: Artist }) {
  const player = usePlayer();
  const playlists = usePlaylists();
  const downloads = useDownloads();
  const busy = signal(false);

  const entries = (): DropdownEntry[] => {
    const artist = props.artist;
    const list: DropdownEntry[] = [
      item("play", t("action.play"), "Play"),
      item("shuffle", t("album.shufflePlay"), "Shuffle"),
      item("playNext", t("action.playNext"), "ListEnd"),
      item("addToQueue", t("action.addToQueue"), "ListPlus"),
      "separator",
      item("star", t(artistStarred(artist) ? "action.unlike" : "action.like"), "Heart"),
      item("addToPlaylist", t("playlist.addTo.action"), "ListMusic"),
    ];
    if (!ratingRefusedFor("artist")) {
      list.push(
        item("rate", t("action.rate"), "Star", {
          items: [
            ...[1, 2, 3, 4, 5].map((value) =>
              item(`rate-${value}`, value === 1 ? t("rating.oneStar") : t("rating.stars", { count: value }), "Star", {
                checked: artistRating(artist) === value,
              }),
            ),
            "separator" as const,
            item("rate-0", t("rating.clear"), "X"),
          ],
        }),
      );
    }
    list.push("separator");
    if (downloads.available()) list.push(item("download", t("download.downloadAll"), "Download"));
    list.push(item("share", t("action.share"), "Share2"), item("info", t("action.artistInfo"), "Info"));
    return list;
  };

  /** Loads the artist's songs and hands them to `use`; one load at a time. */
  async function withSongs(use: (songs: Song[]) => void) {
    const client = useServers().client();
    if (!client || busy()) return;
    busy.set(true);
    try {
      const songs = await loadArtistSongs(client, props.artist.id);
      if (songs.length) use(songs);
      else toast(t("artists.noSongs"));
    } catch (error) {
      showError(error);
    } finally {
      busy.set(false);
    }
  }

  async function share() {
    const client = useServers().client();
    if (!client) return;
    try {
      // An artist share is a share of all its albums, which every server that shares albums takes.
      const { albums } = await client.getArtist(props.artist.id);
      if (!albums.length) return void toast(t("artists.noSongs"));
      openShareItems({ ids: albums.map((album) => album.id), name: props.artist.name, title: "share.artistTitle" });
    } catch (error) {
      showError(error);
    }
  }

  function select(id: string) {
    const artist = props.artist;
    if (id.startsWith("rate-")) return void rateArtist(artist, Number(id.slice(5)));
    switch (id) {
      case "play":
        return void withSongs((songs) => player.playNow(songs, 0, artist.name));
      case "shuffle":
        return void withSongs((songs) => player.playNow(shuffled(songs), 0, artist.name));
      case "playNext":
        return void withSongs((songs) => player.playNext(songs));
      case "addToQueue":
        return void withSongs((songs) => player.addToQueue(songs));
      case "addToPlaylist":
        return void withSongs((songs) => playlists.openAddTo(songs));
      case "download":
        return void withSongs((songs) => downloads.download(songs));
      case "star":
        return void setArtistStarred(artist, !artistStarred(artist));
      case "share":
        return void share();
      case "info":
        return openArtistInfo(artist);
    }
  }

  return { entries, select, busy };
}

/** Opens the artist's menu on a right click, or a held finger on touch screens, anywhere on `children`. */
export function ArtistContextMenu(props: { artist: Artist; children: JSX.Element }) {
  const menu = artistMenu(props);
  return (
    <ContextDropdown entries={menu.entries} onSelect={menu.select}>
      {props.children}
    </ContextDropdown>
  );
}

/** The same menu behind a "more" button (the artist page's header). */
export function ArtistMenuButton(props: {
  artist: Artist;
  /** A menu the owner already made (to share its busy state with a play button). */
  menu?: ReturnType<typeof artistMenu>;
  testID?: string;
  class?: string;
}) {
  const menu = props.menu ?? artistMenu(props);
  return (
    <Dropdown
      testID={props.testID ?? "artist-menu"}
      entries={menu.entries()}
      disabled={menu.busy()}
      align="start"
      accessibilityLabel={t("action.more")}
      class={props.class ?? "size-9 items-center justify-center rounded-full hover:bg-muted/70 active:bg-muted"}
      onSelect={(id) => menu.select(id)}
    >
      <Icon name="Ellipsis" size={18} color="foreground" />
    </Dropdown>
  );
}

function ArtistInfoDialog() {
  const servers = useServers();
  const details = resource(
    () => infoArtist(),
    async (artist) => {
      const client = servers.client();
      if (!client) return null;
      const [page, info] = await Promise.all([
        client.getArtist(artist.id).catch(() => null),
        loadArtistInfo(client, artist.id).catch(() => null),
      ]);
      return { albums: page?.albums ?? null, biography: info?.biography ?? null };
    },
  );
  const artist = () => infoArtist();
  const rows = () => {
    const albums = details()?.albums;
    const albumCount = albums?.length ?? artist()?.albumCount;
    const list: { label: string; value: string }[] = [];
    if (albumCount !== undefined) list.push({ label: t("artists.albums"), value: String(albumCount) });
    if (albums) {
      const songs = albums.reduce((sum, album) => sum + (album.songCount ?? 0), 0);
      list.push({ label: t("artists.songs"), value: String(songs) });
    }
    return list;
  };
  const close = () => infoArtist.set(null);
  return (
    <Sheet testID="artist-info" open={Boolean(artist())} title={t("action.artistInfo")} onClose={close}>
      <View class="flex-row items-center gap-3">
        <Cover id={artist()?.coverArt} size={120} class="size-14" />
        <Text class="line-clamp-2 flex-1 font-medium text-popover-foreground">{artist()?.name ?? ""}</Text>
      </View>
      <Scroll class="shrink" contentClass="gap-4">
        <InfoList rows={rows()} />
        <If when={details()?.biography}>
          <Text testID="artist-info-bio" class="line-clamp-6 text-sm leading-6 text-popover-foreground">
            {details()!.biography!.text}
          </Text>
        </If>
        <If when={details.loading()}>
          <Text class="text-xs text-muted-foreground">{t("common.loading")}</Text>
        </If>
      </Scroll>
      <Button
        testID="artist-info-open"
        class="flex-row items-center justify-center gap-2 rounded-(--radius) border border-input px-4 py-2 active:bg-muted"
        onPress={() => {
          const current = artist();
          close();
          if (current) openArtist(current.id, current.name);
        }}
      >
        <Icon name="Users" size={16} color="foreground" />
        <Text class="text-foreground">{t("artists.openPage")}</Text>
      </Button>
    </Sheet>
  );
}

/** The dialogs artist menus open; mounted once by the app. */
export function ArtistDialogs() {
  return <ArtistInfoDialog />;
}
