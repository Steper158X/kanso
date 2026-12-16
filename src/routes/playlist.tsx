import { List, resource, signal, Text, View, type JSX } from "nsh";
import { wideLayout } from "../lib/layout";
import { Button } from "../components/button";
import { EmptyState, ErrorState, Loading } from "../components/common";
import { Cover } from "../components/cover";
import { Dropdown } from "../components/dropdown";
import { Icon } from "../components/icon";
import { floatingScrollInset } from "../components/player-bar";
import { ReorderList } from "../components/reorder-list";
import { artistLine, TrackRow } from "../components/track-row";
import { t, type MessageKey } from "../i18n";
import { isGlass, pageBgClass } from "../lib/glass";
import { keyed } from "../lib/keyed";
import { subsonicErrorKey } from "../lib/subsonic";
import type { Playlist, Song } from "../lib/types";
import { usePlayer } from "../player/store";
import { useDownloads } from "../state/downloads";
import { usePlaylists } from "../state/playlists";
import { useServers } from "../state/servers";
import { toast } from "../state/toasts";
import { ActionIcon, CoverViewer, DetailGlow, Dot, longTime, type ReportGlowCover } from "./album";

/** Download, more (queue, add to, and for its owner edit, reorder, delete) of a playlist. */
function PlaylistActions(props: { playlist: Playlist; songs: Song[]; editable: boolean; onReorder: () => void }) {
  const player = usePlayer();
  const downloads = useDownloads();
  const playlists = usePlaylists();
  const allDownloaded = () =>
    props.songs.length > 0 && props.songs.every((song) => downloads.status(song)?.state === "done");
  return (
    <View class="flex-row items-center gap-1">
      <If when={downloads.available()}>
        <ActionIcon
          testID="download-all"
          label={t(allDownloaded() ? "download.allDownloaded" : "download.downloadAll")}
          disabled={!props.songs.length || allDownloaded()}
          onPress={() => downloads.download(props.songs)}
        >
          <Icon name={allDownloaded() ? "Check" : "Download"} size={18} color="foreground" />
        </ActionIcon>
      </If>
      <Dropdown
        testID="playlist-menu"
        accessibilityLabel={t("action.more")}
        class="size-9 items-center justify-center rounded-full hover:bg-muted/70 active:bg-muted"
        entries={[
          { id: "playNext", label: t("action.playNext"), icon: "ListEnd" },
          { id: "addToQueue", label: t("action.addToQueue"), icon: "ListPlus" },
          { id: "addToPlaylist", label: t("playlist.addTo.action"), icon: "ListMusic" },
          ...(props.editable
            ? ([
                "separator",
                { id: "edit", label: t("playlist.edit"), icon: "Pencil" },
                ...(props.songs.length > 1 ? [{ id: "reorder", label: t("playlist.reorder"), icon: "GripVertical" as const }] : []),
                "separator",
                { id: "delete", label: t("playlist.delete.action"), icon: "Trash2", destructive: true },
              ] as const)
            : []),
        ]}
        onSelect={(id) => {
          if (id === "playNext") player.playNext(props.songs);
          else if (id === "addToQueue") player.addToQueue(props.songs);
          else if (id === "addToPlaylist") playlists.openAddTo(props.songs);
          else if (id === "edit") playlists.openEdit(props.playlist);
          else if (id === "reorder") props.onReorder();
          else if (id === "delete") playlists.openDelete(props.playlist);
        }}
      >
        <Icon name="Ellipsis" size={18} color="foreground" />
      </Dropdown>
    </View>
  );
}

/** The playlist's artwork, name and details beside it, laid out as an album's header. */
function PlaylistHeader(props: {
  playlist: Playlist;
  songs: Song[];
  editable: boolean;
  onPlay: (shuffle: boolean) => void;
  onReorder: () => void;
}) {
  const wide = wideLayout;
  const viewing = signal(false);
  const duration = () => props.songs.reduce((sum, song) => sum + (song.duration ?? 0), 0);
  const meta = () => {
    const parts: string[] = [t("playlist.songCount", { count: props.songs.length })];
    if (duration()) parts.push(longTime(duration()));
    parts.push(t(props.playlist.public ? "playlist.public" : "playlist.private"));
    return parts;
  };
  return (
    <View class={wide() ? "flex-row items-center gap-8 px-2 pt-2 pb-6" : "items-center gap-3 px-1 pt-2 pb-4"}>
      <Button
        testID="playlist-cover"
        accessibilityLabel={props.playlist.name}
        class="shrink-0 rounded-xl hover:opacity-90 active:scale-[0.98]"
        disabled={!props.playlist.coverArt}
        onPress={() => viewing.set(true)}
      >
        <Cover id={props.playlist.coverArt} size={600} class={wide() ? "size-56 rounded-xl shadow-xl" : "size-52 rounded-xl"} />
      </Button>
      <CoverViewer
        open={viewing()}
        coverArt={props.playlist.coverArt}
        title={props.playlist.name}
        onClose={() => viewing.set(false)}
      />
      <View class={`min-w-0 gap-2 ${wide() ? "flex-1" : "items-center"}`}>
        <Text class="text-xs font-semibold text-muted-foreground">{t("playlist.label")}</Text>
        <Text
          testID="playlist-title"
          class={`font-extrabold text-foreground ${wide() ? "text-5xl leading-tight line-clamp-2" : "text-center text-2xl"}`}
        >
          {props.playlist.name}
        </Text>
        <If when={props.playlist.comment?.trim()}>
          <Text class={`text-sm text-muted-foreground ${wide() ? "line-clamp-2" : "text-center"}`}>
            {props.playlist.comment!.trim()}
          </Text>
        </If>
        <View class={`flex-row flex-wrap items-center gap-2 ${wide() ? "" : "justify-center"}`}>
          <Each of={meta()}>
            {(part, index) => (
              <View class="flex-row items-center gap-2">
                <If when={index() > 0}>
                  <Dot />
                </If>
                <Text class="text-sm text-muted-foreground">{part()}</Text>
              </View>
            )}
          </Each>
        </View>
        <View class={`mt-3 flex-row flex-wrap items-center gap-2 ${wide() ? "" : "justify-center"}`}>
          <Button
            testID="playlist-play"
            disabled={!props.songs.length}
            class="flex-row items-center gap-2 rounded-full bg-primary px-6 py-2.5 hover:bg-primary/90 active:bg-primary/80 disabled:opacity-50"
            onPress={() => props.onPlay(false)}
          >
            <Icon name="Play" size={16} filled color="primary-foreground" />
            <Text class="font-semibold text-primary-foreground">{t("playlist.playAll")}</Text>
          </Button>
          <Button
            testID="playlist-shuffle"
            accessibilityLabel={t("action.shuffle")}
            disabled={!props.songs.length}
            class={`flex-row items-center gap-2 rounded-full border border-border px-5 py-2.5 hover:bg-muted/70 active:bg-muted disabled:opacity-50 ${
              isGlass() ? "bg-foreground/5" : "bg-card"
            }`}
            onPress={() => props.onPlay(true)}
          >
            <Icon name="Shuffle" size={16} color="foreground" />
            <Text class="font-semibold text-foreground">{t("album.shufflePlay")}</Text>
          </Button>
          <If when={wide()}>
            <View class="ml-2">
              <PlaylistActions {...props} />
            </View>
          </If>
        </View>
        {/* Phones: download and more on their own centered row. */}
        <If when={!wide()}>
          <View class="items-center">
            <PlaylistActions {...props} />
          </View>
        </If>
      </View>
    </View>
  );
}

export function PlaylistPage(props: { id: string; topBar?: JSX.Element; reportGlowCover?: ReportGlowCover }) {
  const servers = useServers();
  const playlists = usePlaylists();
  const player = usePlayer();
  const data = resource(
    () => (servers.client() ? { client: servers.client()!, revision: playlists.revision() } : undefined),
    ({ client }) => client.getPlaylist(props.id),
  );
  // A local copy so removing feels instant; the server catches up.
  // Each load of the playlist starts it again from the server's songs.
  const songs = keyed(data, (loaded) => loaded?.songs ?? []);
  const playlist = () => data()?.playlist;
  const editable = () => playlists.canEdit(playlist());
  const total = () => songs().reduce((sum, song) => sum + (song.duration ?? 0), 0);

  // Edits run one after another so index-based removals stay correct.
  let pending: Promise<unknown> = Promise.resolve();
  function removeSong(index: number) {
    const previous = songs();
    const removed = previous[index];
    songs.set(previous.filter((_, position) => position !== index));
    pending = pending
      .then(async () => {
        await servers.client()!.updatePlaylist(props.id, { songIndexesToRemove: [index] });
        toast(t("playlist.toast.removed", { title: removed?.title ?? "" }), undefined, "success");
        void playlists.reload();
      })
      .catch((error) => {
        songs.set(previous);
        toast(t(subsonicErrorKey(error) as MessageKey), undefined, "error");
      });
  }

  const reordering = signal(false);
  function reorder(next: Song[]) {
    const previous = songs();
    songs.set(next);
    pending = pending
      .then(async () => {
        await servers.client()!.replacePlaylistSongs(props.id, previous.length, next.map((song) => song.id));
        toast(t("playlist.toast.reordered"), undefined, "success");
        void playlists.reload();
      })
      .catch((error) => {
        songs.set(previous);
        toast(t(subsonicErrorKey(error) as MessageKey), undefined, "error");
      });
  }

  function playAll(shuffle = false) {
    if (!songs().length) return;
    player.playNow(songs(), 0, playlist()?.name);
    if (shuffle !== player.state().shuffle) player.toggleShuffle();
  }

  return (
    <View class={`relative flex-1 ${pageBgClass()}`}>
      <DetailGlow coverArt={playlist()?.coverArt} reportGlowCover={props.reportGlowCover} />
      {/* Loading, errors and reordering keep the back bar on top; the song list scrolls it away. */}
      <If when={!playlist() || reordering()}>{props.topBar}</If>
      <If when={!data.error()} else={<ErrorState error={data.error()} onRetry={() => data.refetch()} />}>
        <If when={playlist()} else={<Loading />}>
          <If when={reordering()}>
            <View class="flex-row items-center gap-2 border-b border-border px-4 py-2">
              <Text class="flex-1 font-medium text-foreground">{t("playlist.reorder")}</Text>
              <Button
                testID="reorder-done"
                class="rounded-full bg-primary px-4 py-1.5 active:bg-primary/90"
                onPress={() => reordering.set(false)}
              >
                <Text class="text-sm font-medium text-primary-foreground">{t("playlist.reorderDone")}</Text>
              </Button>
            </View>
            <ReorderList
              testID="playlist-reorder"
              items={songs()}
              keyOf={(song) => song.id}
              label={(song) => song.title}
              onChange={(next) => reorder(next)}
            >
              {(song) => (
                <View class="flex-row items-center gap-3 py-2">
                  <Cover id={song.coverArt} size={80} class="size-10" />
                  <View class="flex-1">
                    <Text class="line-clamp-1 text-foreground">{song.title}</Text>
                    <Text class="line-clamp-1 text-sm text-muted-foreground">{artistLine(song)}</Text>
                  </View>
                </View>
              )}
            </ReorderList>
          </If>
          <If when={!reordering()}>
          <List
            testID="playlist-songs"
            each={songs()}
            keyExtractor={(song, index) => `${song.id}-${index}`}
            class="flex-1"
            contentClass={`pb-4 ${wideLayout() ? "px-6" : "px-3"}`}
            contentInset={floatingScrollInset()}
            scrollbarInset={floatingScrollInset()}
            header={
              <View>
                <View class={wideLayout() ? "-mx-6" : "-mx-3"}>{props.topBar}</View>
                <PlaylistHeader
                  playlist={playlist()!}
                  songs={songs()}
                  editable={editable()}
                  onPlay={playAll}
                  onReorder={() => reordering.set(true)}
                />
              </View>
            }
            empty={<EmptyState icon="ListMusic" title={t("playlist.emptyTitle")} description={t("playlist.emptyHint")} />}
          >
            {(song, index) => (
              <TrackRow
                song={song()}
                index={index()}
                cover
                onPlay={() => player.playNow(songs(), index(), playlist()?.name)}
                onRemove={editable() ? () => removeSong(index()) : undefined}
              />
            )}
          </List>
          </If>
        </If>
      </If>
    </View>
  );
}
