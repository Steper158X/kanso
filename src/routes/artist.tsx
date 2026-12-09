import { resource, Scroll, Text, View, type JSX } from "nsh";
import { AlbumRow, ErrorState, Loading, Section } from "../components/common";
import { Cover } from "../components/cover";
import { floatingScrollInset } from "../components/player-bar";
import { TrackRow } from "../components/track-row";
import { t } from "../i18n";
import { pageBgClass } from "../lib/glass";
import { usePlayer } from "../player/store";
import { useServers } from "../state/servers";

export function ArtistPage(props: { id: string; topBar?: JSX.Element }) {
  const servers = useServers();
  const player = usePlayer();
  const data = resource(
    () => servers.client(),
    (client) => client.getArtist(props.id),
  );
  const topSongs = resource(
    () => data()?.artist.name,
    (name) => servers.client()!.getTopSongs(name, 10),
  );
  const songs = () => topSongs() ?? [];
  return (
    <Scroll
      class={`flex-1 ${pageBgClass()}`}
      contentClass="pb-4"
      contentInset={floatingScrollInset()}
      scrollbarInset={floatingScrollInset()}
    >
      {props.topBar}
      <If when={!data.error()} else={<ErrorState error={data.error()} onRetry={() => data.refetch()} />}>
        <If when={data()} else={<Loading />}>
          <View class="items-center gap-2 p-4">
            <Cover id={data()!.artist.coverArt} size={400} class="size-32 rounded-full" />
            <Text class="text-center text-2xl font-bold text-foreground">{data()!.artist.name}</Text>
            <Text class="text-sm text-muted-foreground">{`${data()!.albums.length} ${t("units.albums")}`}</Text>
          </View>
          <If when={songs().length > 0}>
            <Section title={t("artists.topSongs")}>
              <View class="px-2">
                <Each of={songs()}>
                  {(song, index) => (
                    <TrackRow
                      song={song()}
                      index={index()}
                      cover
                      onPlay={() => player.playNow(songs(), index(), data()!.artist.name)}
                    />
                  )}
                </Each>
              </View>
            </Section>
          </If>
          <If when={data()!.albums.length > 0}>
            <Section title={t("artists.albums")}>
              <View class="px-2">
                <Each of={data()!.albums}>
                  {(album) => <AlbumRow album={album()} subtitle={album().year ? String(album().year) : ""} />}
                </Each>
              </View>
            </Section>
          </If>
        </If>
      </If>
    </Scroll>
  );
}
