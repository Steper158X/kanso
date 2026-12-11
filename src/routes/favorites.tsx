import { List, resource, signal, View } from "nsh";
import { AlbumRow, ArtistRow, EmptyState, ErrorState, Loading, rowInsetClass, Segmented } from "../components/common";
import { floatingScrollInset } from "../components/player-bar";
import { TrackRow } from "../components/track-row";
import { t } from "../i18n";
import { pageBgClass } from "../lib/glass";
import { usePlayer } from "../player/store";
import { useServers } from "../state/servers";

type Tab = "songs" | "albums" | "artists";

export function FavoritesPage() {
  const servers = useServers();
  const player = usePlayer();
  const tab = signal<Tab>("songs");
  const data = resource(
    () => servers.client(),
    (client) => client.getStarred2(),
  );
  // A song unstarred here leaves the list at once, as in StepUnder.
  const songs = () => (data()?.songs ?? []).filter((song) => player.isStarred(song));
  const empty = () =>
    data.loading() ? <Loading /> : <EmptyState icon="Heart" title={t("favorites.empty")} description={t("favorites.emptyHint")} />;
  return (
    <View class={`flex-1 ${pageBgClass()}`}>
      <View class="py-2">
        <Segmented
          testID="favorites-tab"
          value={tab()}
          onChange={(value) => tab.set(value)}
          options={[
            { value: "songs", label: t("favorites.songs") },
            { value: "albums", label: t("favorites.albums") },
            { value: "artists", label: t("favorites.artists") },
          ]}
        />
      </View>
      <If when={!data.error()} else={<ErrorState error={data.error()} onRetry={() => data.refetch()} />}>
        <If when={tab() === "songs"}>
          <List
            each={songs()}
            keyExtractor={(song) => song.id}
            class="flex-1"
            contentClass={rowInsetClass()}
            contentInset={floatingScrollInset()}
            scrollbarInset={floatingScrollInset()}
            empty={empty()}
          >
            {(song, index) => (
              <TrackRow song={song()} index={index()} cover onPlay={() => player.playNow(songs(), index(), t("favorites.title"))} />
            )}
          </List>
        </If>
        <If when={tab() === "albums"}>
          <List
            each={data()?.albums ?? []}
            keyExtractor={(album) => album.id}
            class="flex-1"
            contentClass={rowInsetClass()}
            contentInset={floatingScrollInset()}
            scrollbarInset={floatingScrollInset()}
            empty={empty()}
          >
            {(album) => <AlbumRow album={album()} />}
          </List>
        </If>
        <If when={tab() === "artists"}>
          <List
            each={data()?.artists ?? []}
            keyExtractor={(artist) => artist.id}
            class="flex-1"
            contentClass={rowInsetClass()}
            contentInset={floatingScrollInset()}
            scrollbarInset={floatingScrollInset()}
            empty={empty()}
          >
            {(artist) => <ArtistRow artist={artist()} />}
          </List>
        </If>
      </If>
    </View>
  );
}
