import { openUrl, resource, Scroll, signal, Text, View, type JSX } from "nsh";
import { Button } from "../components/button";
import { AlbumTile, ErrorState, Loading, pageInsetClass, pageWide, Section, Shelf } from "../components/common";
import { Cover } from "../components/cover";
import { FavoriteButton, RatingStars, useConnectedClient } from "../components/favorite-rating";
import { Icon } from "../components/icon";
import { floatingScrollInset } from "../components/player-bar";
import { TrackRow } from "../components/track-row";
import { t } from "../i18n";
import { loadArtistInfo, type Biography } from "../lib/artist-info";
import type { Artist } from "../lib/types";
import { pageBgClass } from "../lib/glass";
import { usePlayer } from "../player/store";
import { useServers } from "../state/servers";
import { CoverViewer } from "./album";
import { ArtistCard } from "./artists";

/** Album tiles are at least this wide, with this much space between them. */
const TILE_MIN = 150;
const TILE_GAP = 8;
/** A biography longer than this, or of more paragraphs, opens with its first lines and "Show more". */
const BIO_PREVIEW_CHARS = 320;
const BIO_PREVIEW_LINES = 4;

/** The artist's biography as plain text (never HTML), with its source link. */
function ArtistBiography(props: { biography: Biography }) {
  const expanded = signal(false);
  const long = () =>
    props.biography.text.length > BIO_PREVIEW_CHARS || props.biography.text.split("\n").length > BIO_PREVIEW_LINES;
  return (
    <Section title={t("artists.about")}>
      <View testID="artist-bio" class={`items-start gap-2 ${pageInsetClass()}`}>
        <Text
          testID="artist-bio-text"
          class={`text-sm leading-6 text-foreground ${long() && !expanded() ? "line-clamp-4" : ""}`}
        >
          {props.biography.text}
        </Text>
        <View class="flex-row flex-wrap items-center gap-x-4 gap-y-1">
          <If when={long()}>
            <Button testID="artist-bio-toggle" class="py-1" onPress={() => expanded.set(!expanded())}>
              <Text class="text-sm font-medium text-primary">{expanded() ? t("artists.showLess") : t("artists.showMore")}</Text>
            </Button>
          </If>
          <If when={props.biography.link}>
            <Button
              testID="artist-bio-link"
              accessibilityLabel={props.biography.link!.label}
              class="flex-row items-center gap-1 py-1"
              onPress={() => void openUrl(props.biography.link!.url)}
            >
              <Text class="text-sm text-muted-foreground">{props.biography.link!.label}</Text>
              <Icon name="ExternalLink" size={12} color="muted-foreground" />
            </Button>
          </If>
        </View>
      </View>
    </Section>
  );
}

/** The artist's heart and 1–5 stars, as on an album page. */
function ArtistActions(props: { artist: Artist }) {
  const client = useConnectedClient();
  return (
    <View testID="artist-actions" class="-ml-2 flex-row items-center gap-1">
      <FavoriteButton
        testID="artist-star"
        starred={!!props.artist.starred}
        onChange={(next) => (next ? client().star(props.artist.id, "artistId") : client().unstar(props.artist.id, "artistId"))}
      />
      <RatingStars
        testID="artist-rating"
        label={t("artists.rate")}
        rating={props.artist.userRating ?? 0}
        refusedKind="artist"
        onRate={(value) => client().setRating(props.artist.id, value)}
      />
    </View>
  );
}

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
  const viewing = signal(false);
  /** Biography and similar artists: asked for once the page itself has loaded, so it never waits on them. */
  const info = resource(
    () => (data() ? servers.client() : undefined),
    (client) => loadArtistInfo(client, props.id),
  );

  /** The album grid's width, for as many columns as fit tiles about 150px wide (at least two). */
  const gridWidth = signal(0);
  const columns = () => Math.max(2, Math.floor((gridWidth() + TILE_GAP) / (TILE_MIN + TILE_GAP)));
  const tileWidth = () => Math.floor((gridWidth() - TILE_GAP * (columns() - 1)) / columns());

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
          {/* Header: the artist's picture beside its name, as on an album page. */}
          <View class={`flex-row items-center gap-5 pt-4 pb-2 ${pageInsetClass()}`}>
            <Button
              testID="artist-cover"
              accessibilityLabel={data()!.artist.name}
              class="shrink-0 rounded-xl hover:opacity-90 active:scale-[0.98]"
              disabled={!data()!.artist.coverArt}
              onPress={() => viewing.set(true)}
            >
              <Cover
                id={data()!.artist.coverArt}
                size={400}
                class={`${pageWide() ? "size-32" : "size-24"} rounded-xl`}
                testID="artist-header-cover"
              />
            </Button>
            <CoverViewer
              open={viewing()}
              coverArt={data()!.artist.coverArt}
              title={data()!.artist.name}
              onClose={() => viewing.set(false)}
            />
            <View class="flex-1 gap-1">
              <View class="flex-row items-center gap-1.5">
                <Icon name="Users" size={14} color="muted-foreground" />
                <Text class="text-sm text-muted-foreground">{t("info.artist")}</Text>
              </View>
              <Text class={`line-clamp-2 font-bold text-foreground ${pageWide() ? "text-4xl" : "text-2xl"}`}>
                {data()!.artist.name}
              </Text>
              <Text class="text-sm text-muted-foreground">{`${data()!.albums.length} ${t("units.albums")}`}</Text>
              <ArtistActions artist={data()!.artist} />
            </View>
          </View>
          <If when={info()?.biography}>
            <ArtistBiography biography={info()!.biography!} />
          </If>
          <If when={songs().length > 0}>
            <Section title={t("artists.topSongs")}>
              <View class={pageWide() ? "px-6" : "px-2"}>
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
              {/* The home page's album cards, wrapped into a grid rather than a sideways row. */}
              <View class={pageWide() ? "px-7" : "px-3"}>
                <View
                  class="flex-row flex-wrap"
                  style={{ columnGap: TILE_GAP, rowGap: 12 }}
                  onLayout={({ bounds }) => {
                    const next = Math.round(bounds.size.width);
                    if (next !== gridWidth()) gridWidth.set(next);
                  }}
                >
                  <If when={gridWidth() > 0}>
                    <Each of={data()!.albums}>
                      {(album) => (
                        <View style={{ width: tileWidth() }}>
                          <AlbumTile album={album()} fluid />
                        </View>
                      )}
                    </Each>
                  </If>
                </View>
              </View>
            </Section>
          </If>
          <If when={(info()?.similarArtists.length ?? 0) > 0}>
            <Section title={t("artists.similar")}>
              <Shelf testID="similar-artists">
                <Each of={info()!.similarArtists}>
                  {(artist) => (
                    <View class="w-32">
                      <ArtistCard artist={artist()} />
                    </View>
                  )}
                </Each>
              </Shelf>
            </Section>
          </If>
        </If>
      </If>
    </Scroll>
  );
}
