import { List, resource, signal, Text, View } from "nsh";
import { EmptyState, ErrorState, Loading, PageTitle, useGrid, type OwnTitle } from "../components/common";
import { ArtistContextMenu } from "../components/artist-menu";
import { Cover } from "../components/cover";
import { floatingScrollInset } from "../components/player-bar";
import { t } from "../i18n";
import { pageBgClass } from "../lib/glass";
import type { Artist } from "../lib/types";
import { openArtist } from "../navigation";
import { useServers } from "../state/servers";

/**
 * An artist as a square portrait, cornered like an album cover, with the name and album count
 * under it. A press opens the artist; a right click or long press opens its menu.
 */
export function ArtistCard(props: { artist: Artist }) {
  const hovered = signal(false);
  return (
    <ArtistContextMenu artist={props.artist}>
    <View
      testID={`artist-${props.artist.id}`}
      role="button"
      accessibilityLabel={props.artist.name}
      class="cursor-pointer items-center gap-2"
      onMouseEnter={() => hovered.set(true)}
      onMouseLeave={() => hovered.set(false)}
      onPress={() => openArtist(props.artist.id, props.artist.name)}
    >
      <View
        class="aspect-square w-full max-w-36 rounded-(--radius)"
        style={{
          transform: [{ scale: hovered() ? 1.04 : 1 }],
          boxShadow: [{ x: 0, y: hovered() ? 12 : 6, blur: hovered() ? 28 : 16, spread: -8, color: "oklch(0 0 0 / 50%)" }],
          transitionProperty: "transform, box-shadow",
          transitionDuration: 300,
          transitionTimingFunction: "cubic-bezier(0.22, 1, 0.36, 1)",
        }}
      >
        <Cover id={props.artist.coverArt} size={300} class="size-full" testID={`artist-${props.artist.id}-cover`} />
      </View>
      <View class="w-full items-center gap-0.5">
        <Text class="line-clamp-1 text-center text-sm font-semibold text-foreground">{props.artist.name}</Text>
        <If when={props.artist.albumCount !== undefined}>
          <Text class="text-center text-xs text-muted-foreground">
            {`${props.artist.albumCount ?? 0} ${t("units.albums")}`}
          </Text>
        </If>
      </View>
    </View>
    </ArtistContextMenu>
  );
}

export function ArtistsPage(props: { ownTitle?: OwnTitle }) {
  const servers = useServers();
  const grid = useGrid(136, 20);
  const artists = resource(
    () => servers.client(),
    (client) => client.getArtists(),
  );
  return (
    <View class={`flex-1 ${pageBgClass()}`}>
      <If when={!artists.error()} else={<ErrorState error={artists.error()} onRetry={() => artists.refetch()} />}>
        <List
          testID="artists"
          each={artists() ?? []}
          keyExtractor={(artist) => artist.id}
          class="flex-1"
          numColumns={grid.columns()}
          contentStyle={grid.contentStyle()}
          onLayout={grid.onLayout}
          contentInset={floatingScrollInset()}
          scrollbarInset={floatingScrollInset()}
          header={
            <If when={props.ownTitle}>
              <View style={{ marginHorizontal: -grid.inset() }}>
                <PageTitle title={t("nav.artists")} onBack={props.ownTitle?.onBack} />
              </View>
            </If>
          }
          empty={artists.loading() ? <Loading /> : <EmptyState icon="Users" title={t("artists.empty")} />}
        >
          {(artist) => <ArtistCard artist={artist()} />}
        </List>
      </If>
    </View>
  );
}
