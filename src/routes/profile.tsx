import { resource, Scroll, Text, View, type JSX } from "nsh";
import { Button } from "../components/button";
import { AlbumShelf, ErrorState, Loading, pageInsetClass, pageWide, rowInsetClass } from "../components/common";
import { Icon, type IconName } from "../components/icon";
import { floatingScrollInset } from "../components/player-bar";
import { TrackRow } from "../components/track-row";
import { t } from "../i18n";
import { initials } from "../lib/format";
import { glassPanelStyle, isGlass, pageBgClass } from "../lib/glass";
import type { SubsonicClient } from "../lib/subsonic";
import type { Album, Playlist, ServerInfo, Song, StarredResult } from "../lib/types";
import { openArtist } from "../navigation";
import { openSettings } from "../state/settings-dialog";
import { usePlayer } from "../player/store";
import { useServers } from "../state/servers";

interface ProfileData {
  frequent: Album[];
  recent: Album[];
  starred: StarredResult;
  playlists: Playlist[];
  info: ServerInfo;
  topSongs: Song[];
}

const EMPTY_STARRED: StarredResult = { artists: [], albums: [], songs: [] };
const TOP_SONG_COUNT = 8;
const ALBUM_BATCH = 6;
const MAX_ALBUMS_SCANNED = 36;

async function safe<T>(promise: Promise<T>, fallback: T): Promise<T> {
  try {
    return await promise;
  } catch {
    return fallback;
  }
}

const byPlays = (a: Song, b: Song) =>
  (b.playCount ?? 0) - (a.playCount ?? 0) || (b.played ?? "").localeCompare(a.played ?? "");

/**
 * The user's own most played songs (from StepUnder). Subsonic has no "most
 * played songs" endpoint and `getTopSongs` ranks by global popularity, so the
 * tracks of the most played albums are read instead, stopping once no later
 * album can change the chart (an album has at least its songs' plays).
 */
export async function loadTopSongs(client: SubsonicClient, frequent: Album[]): Promise<Song[]> {
  const albums = frequent.filter((album) => album?.id).sort((a, b) => (b.playCount ?? 0) - (a.playCount ?? 0));
  if (!albums.some((album) => typeof album.playCount === "number")) {
    // No play counts on this server: the artists' top songs instead.
    const names = [...new Set(albums.map((album) => album.artist).filter((name): name is string => Boolean(name)))].slice(0, 3);
    const results = await Promise.all(names.map((name) => safe(client.getTopSongs(name, 10), [])));
    const merged = new Map<string, Song>();
    for (const song of results.flat()) merged.set(song.id, song);
    return [...merged.values()].slice(0, TOP_SONG_COUNT);
  }
  const merged = new Map<string, Song>();
  const ranked = () => [...merged.values()].sort(byPlays);
  const limit = Math.min(albums.length, MAX_ALBUMS_SCANNED);
  for (let i = 0; i < limit; i += ALBUM_BATCH) {
    const current = ranked();
    const cutoff = current.length >= TOP_SONG_COUNT ? (current[TOP_SONG_COUNT - 1].playCount ?? 0) : 0;
    const batch = albums.slice(i, Math.min(i + ALBUM_BATCH, limit)).filter((album) => (album.playCount ?? 0) > cutoff);
    if (!batch.length) break;
    const results = await Promise.all(batch.map((album) => safe(client.getAlbum(album.id), { album, songs: [] as Song[] })));
    for (const { songs } of results) {
      for (const song of songs) if ((song.playCount ?? 0) > 0) merged.set(song.id, song);
    }
  }
  return ranked().slice(0, TOP_SONG_COUNT);
}

/** What the profile shows, worked out from the server's lists. */
export function summarize(data: ProfileData, username?: string) {
  const hasPlayCounts = data.frequent.some((album) => typeof album.playCount === "number");
  const totalPlays = data.frequent.reduce((total, album) => total + (album.playCount ?? 0), 0);
  // Only albums actually listened to, once each.
  const played = new Map<string, Album>();
  for (const album of [...data.frequent, ...data.recent]) {
    if (!album?.id) continue;
    if (hasPlayCounts && !((album.playCount ?? 0) > 0) && !album.played) continue;
    played.set(album.id, album);
  }
  const artistKeys = new Set([...played.values()].map((album) => album.artistId ?? album.artist ?? album.id));
  const user = username?.trim().toLowerCase();
  const playlists = data.playlists.filter((playlist) => !user || !playlist.owner || playlist.owner.trim().toLowerCase() === user);
  const grouped = new Map<string, { id?: string; name: string; plays: number; albums: number }>();
  for (const album of data.frequent) {
    const name = album.artist ?? t("common.unknownArtist");
    const key = album.artistId ?? name;
    const entry = grouped.get(key) ?? { id: album.artistId, name, plays: 0, albums: 0 };
    entry.plays += album.playCount ?? 0;
    entry.albums += 1;
    grouped.set(key, entry);
  }
  const info = data.info;
  const type = info.type ? info.type.charAt(0).toUpperCase() + info.type.slice(1) : null;
  const version = info.serverVersion ?? info.version;
  return {
    hasPlayCounts,
    totalPlays,
    albums: played.size,
    artists: artistKeys.size,
    playlists: playlists.length,
    topAlbums: [...data.frequent].sort((a, b) => (b.playCount ?? 0) - (a.playCount ?? 0)).slice(0, 6),
    topArtists: [...grouped.values()].sort((a, b) => b.plays - a.plays || a.name.localeCompare(b.name)).slice(0, 5),
    recent: data.recent.slice(0, 12),
    favoriteSongs: data.starred.songs.slice(0, 8),
    server: type && version ? `${type} ${version}` : (type ?? (version ? `Subsonic ${version}` : null)),
  };
}

function Stat(props: { icon: IconName; label: string; value: string; testID?: string }) {
  return (
    <View class="min-w-36 flex-1 flex-row items-center gap-3 p-3">
      <View class="size-9 items-center justify-center rounded-lg bg-secondary">
        <Icon name={props.icon} size={16} color="muted-foreground" />
      </View>
      <View class="flex-1">
        <Text testID={props.testID} class="text-lg font-semibold text-foreground">
          {props.value}
        </Text>
        <Text class="line-clamp-1 text-xs text-muted-foreground">{props.label}</Text>
      </View>
    </View>
  );
}

function Block(props: { title: string; hint?: string; children: JSX.Element }) {
  return (
    <View class="gap-2 py-3">
      <View class={pageInsetClass()}>
        <Text class="text-base font-semibold text-foreground">{props.title}</Text>
        <If when={props.hint}>
          <Text class="text-xs text-muted-foreground">{props.hint}</Text>
        </If>
      </View>
      {props.children}
    </View>
  );
}

function Hint(props: { text: string }) {
  return (
    <Text class={`${pageWide() ? "mx-8" : "mx-4"} rounded-lg border border-dashed border-border p-4 text-center text-xs text-muted-foreground`}>{props.text}</Text>
  );
}

export function ProfilePage() {
  const servers = useServers();
  const player = usePlayer();
  const data = resource(
    () => servers.client(),
    async (client): Promise<ProfileData> => {
      const [frequent, recent, starred, playlists, info] = await Promise.all([
        safe(client.getAlbumList2("frequent", 500), [] as Album[]),
        safe(client.getAlbumList2("recent", 24), [] as Album[]),
        safe(client.getStarred2(), EMPTY_STARRED),
        safe(client.getPlaylists(), [] as Playlist[]),
        safe(client.getServerInfo(), {} as ServerInfo),
      ]);
      return { frequent, recent, starred, playlists, info, topSongs: await loadTopSongs(client, frequent) };
    },
  );
  const summary = () => {
    const value = data();
    return value ? summarize(value, servers.activeServer()?.username) : null;
  };
  return (
    <Scroll
      testID="profile"
      class={`flex-1 ${pageBgClass()}`}
      contentClass="pb-8"
      contentInset={floatingScrollInset()}
      scrollbarInset={floatingScrollInset()}
    >
      <If when={!data.error()} else={<ErrorState error={data.error()} onRetry={() => data.refetch()} />}>
        <View class={`m-3 overflow-hidden rounded-xl border border-border ${isGlass() ? "" : "bg-card"}`} style={glassPanelStyle()}>
          <View class="flex-row items-center gap-4 p-4">
            <View class="size-14 items-center justify-center rounded-2xl bg-primary">
              <Text class="text-lg font-semibold text-primary-foreground">{initials(servers.activeServer()?.username)}</Text>
            </View>
            <View class="flex-1">
              <Text class="text-[10px] uppercase text-muted-foreground">{t("profile.signedInAs")}</Text>
              <Text class="line-clamp-1 text-lg font-semibold text-foreground">{servers.activeServer()?.username ?? "—"}</Text>
              <Text class="line-clamp-1 text-sm text-muted-foreground">
                {[servers.activeServer()?.name, summary()?.server].filter(Boolean).join(" · ")}
              </Text>
            </View>
            <Button
              testID="profile-refresh"
              accessibilityLabel={t("action.refresh")}
              class="rounded-full p-2 active:bg-muted"
              onPress={() => data.refetch()}
            >
              <Icon name="RefreshCw" size={18} color="muted-foreground" />
            </Button>
          </View>
          <View class="flex-row flex-wrap border-t border-border">
            <Stat
              testID="profile-plays"
              icon="Headphones"
              label={t("profile.totalPlays")}
              value={summary()?.hasPlayCounts ? summary()!.totalPlays.toLocaleString() : "—"}
            />
            <Stat icon="Users" label={t("profile.artists")} value={String(summary()?.artists ?? 0)} />
            <Stat icon="Disc3" label={t("profile.albums")} value={String(summary()?.albums ?? 0)} />
            <Stat icon="ListMusic" label={t("profile.playlists")} value={String(summary()?.playlists ?? 0)} />
          </View>
        </View>

        <If when={summary()} else={<Loading />}>
          <Block
            title={t("profile.topAlbums")}
            hint={summary()?.hasPlayCounts ? t("profile.topAlbumsHint") : t("profile.noPlayCounts")}
          >
            <If when={summary()!.topAlbums.length} else={<Hint text={t("profile.emptyHistory")} />}>
              <AlbumShelf albums={summary()!.topAlbums} testPrefix="top-" />
            </If>
          </Block>

          <Block title={t("profile.topArtists")}>
            <If when={summary()!.topArtists.length} else={<Hint text={t("profile.emptyHistory")} />}>
              <View class={rowInsetClass()}>
                <Each of={summary()!.topArtists}>
                  {(artist, index) => (
                    <Button
                      testID={`top-artist-${index()}`}
                      disabled={!artist().id}
                      class="flex-row items-center gap-3 rounded-(--radius) p-2 active:bg-muted"
                      onPress={() => artist().id && openArtist(artist().id!, artist().name)}
                    >
                      <Text class="w-5 text-center font-semibold text-muted-foreground">{String(index() + 1)}</Text>
                      <Text class="flex-1 line-clamp-1 font-medium text-foreground">{artist().name}</Text>
                      <Text class="text-xs text-muted-foreground">
                        {summary()!.hasPlayCounts
                          ? t("profile.plays", { count: artist().plays })
                          : t("profile.albumCount", { count: artist().albums })}
                      </Text>
                    </Button>
                  )}
                </Each>
              </View>
            </If>
          </Block>

          <Block title={t("profile.topSongs")}>
            <If when={data()!.topSongs.length} else={<Hint text={t("profile.emptyHistory")} />}>
              <View class={rowInsetClass()}>
                <Each of={data()!.topSongs}>
                  {(song, index) => (
                    <TrackRow
                      song={song()}
                      index={index()}
                      cover
                      onPlay={() => player.playNow(data()!.topSongs, index(), t("profile.topSongs"))}
                    />
                  )}
                </Each>
              </View>
            </If>
          </Block>

          <Block title={t("profile.recentlyPlayed")}>
            <If when={summary()!.recent.length} else={<Hint text={t("profile.emptyHistory")} />}>
              <AlbumShelf albums={summary()!.recent} testPrefix="recent-" />
            </If>
          </Block>

          <Block title={t("profile.favoriteSongs")}>
            <If when={summary()!.favoriteSongs.length} else={<Hint text={t("profile.emptyFavorites")} />}>
              <View class={rowInsetClass()}>
                <Each of={summary()!.favoriteSongs}>
                  {(song, index) => (
                    <TrackRow
                      song={song()}
                      index={index()}
                      cover
                      onPlay={() => player.playNow(summary()!.favoriteSongs, index(), t("profile.favoriteSongs"))}
                    />
                  )}
                </Each>
              </View>
            </If>
          </Block>

          <Button
            testID="profile-servers"
            class={`${pageWide() ? "mx-8" : "mx-4"} mt-2 flex-row items-center justify-center gap-2 rounded-(--radius) border border-input px-4 py-3 active:bg-muted`}
            onPress={() => openSettings("servers")}
          >
            <Icon name="Server" size={16} color="foreground" />
            <Text class="text-foreground">{t("profile.manageServers")}</Text>
          </Button>
        </If>
      </If>
    </Scroll>
  );
}
