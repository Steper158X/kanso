import { effect, List, resource, signal, Text, View, type JSX } from "nsh";
import { Button } from "../components/button";
import { DownloadAllButton, EmptyState, ErrorState, Loading } from "../components/common";
import { Cover } from "../components/cover";
import { Dropdown } from "../components/dropdown";
import { Icon } from "../components/icon";
import { floatingScrollInset } from "../components/player-bar";
import { ReorderList } from "../components/reorder-list";
import { artistLine, TrackRow } from "../components/track-row";
import { t, type MessageKey } from "../i18n";
import { formatTime } from "../lib/format";
import { pageBgClass } from "../lib/glass";
import { subsonicErrorKey } from "../lib/subsonic";
import type { Song } from "../lib/types";
import { usePlayer } from "../player/store";
import { usePlaylists } from "../state/playlists";
import { useServers } from "../state/servers";
import { toast } from "../state/toasts";

export function PlaylistPage(props: { id: string; topBar?: JSX.Element }) {
  const servers = useServers();
  const playlists = usePlaylists();
  const player = usePlayer();
  const data = resource(
    () => (servers.client() ? { client: servers.client()!, revision: playlists.revision() } : undefined),
    ({ client }) => client.getPlaylist(props.id),
  );
  // A local copy so removing feels instant; the server catches up.
  const songs = signal<Song[]>([]);
  effect(() => songs.set(data()?.songs ?? []));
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
    <View class={`flex-1 ${pageBgClass()}`}>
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
            contentClass="px-2 pb-4"
            contentInset={floatingScrollInset()}
            scrollbarInset={floatingScrollInset()}
            header={
              <View>
              <View class="-mx-2">{props.topBar}</View>
              <View class="items-center gap-2 p-4">
                <Cover id={playlist()!.coverArt} size={600} class="size-44" />
                <Text class="text-center text-xl font-semibold text-foreground">{playlist()!.name}</Text>
                <If when={playlist()!.comment?.trim()}>
                  <Text class="text-center text-sm text-muted-foreground">{playlist()!.comment!.trim()}</Text>
                </If>
                <Text class="text-sm text-muted-foreground">
                  {`${t("playlist.songCount", { count: songs().length })} · ${formatTime(total())} · ${t(
                    playlist()!.public ? "playlist.public" : "playlist.private",
                  )}`}
                </Text>
                <View class="mt-2 flex-row items-center gap-2">
                  <Button
                    testID="playlist-play"
                    disabled={!songs().length}
                    class="flex-row items-center gap-2 rounded-full bg-primary px-5 py-2 active:bg-primary/90"
                    onPress={() => playAll()}
                  >
                    <Icon name="Play" size={16} color="primary-foreground" filled />
                    <Text class="font-medium text-primary-foreground">{t("playlist.playAll")}</Text>
                  </Button>
                  <Button
                    accessibilityLabel={t("action.shuffle")}
                    disabled={!songs().length}
                    class="rounded-full border border-input p-2 active:bg-muted"
                    onPress={() => playAll(true)}
                  >
                    <Icon name="Shuffle" size={18} />
                  </Button>
                  <DownloadAllButton songs={songs()} />
                  <If when={editable()}>
                    <Dropdown
                      testID="playlist-menu"
                      accessibilityLabel={t("action.more")}
                      class="rounded-full border border-input p-2 active:bg-muted"
                      entries={[
                        { id: "edit", label: t("playlist.edit"), icon: "Pencil" },
                        ...(songs().length > 1 ? [{ id: "reorder", label: t("playlist.reorder"), icon: "GripVertical" as const }] : []),
                        "separator",
                        { id: "delete", label: t("playlist.delete.action"), icon: "Trash2", destructive: true },
                      ]}
                      onSelect={(id) => {
                        if (id === "edit") playlists.openEdit(playlist()!);
                        else if (id === "reorder") reordering.set(true);
                        else playlists.openDelete(playlist()!);
                      }}
                    >
                      <Icon name="Ellipsis" size={18} />
                    </Dropdown>
                  </If>
                </View>
              </View>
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
