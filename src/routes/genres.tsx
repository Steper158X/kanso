import { List, resource, signal, Text, View, type ViewStyle } from "nsh";
import { Input } from "nsh/base";
import { Button } from "../components/button";
import { AlbumTile, EmptyState, ErrorState, Loading, pageInsetClass, PageTitle, useGrid, type OwnTitle } from "../components/common";
import { Icon } from "../components/icon";
import { floatingScrollInset } from "../components/player-bar";
import { t } from "../i18n";
import { pageBgClass } from "../lib/glass";
import type { Genre } from "../lib/types";
import { useNav } from "../navigation";
import { useServers } from "../state/servers";

/** Hues that read well as soft gradients; each genre always gets the same one (from its name). */
const GENRE_HUES = [295, 165, 255, 270, 330, 350, 240, 25, 200, 140, 95, 310, 185, 55];

function hashOf(text: string): number {
  let hash = 0;
  for (const char of text.toLowerCase()) hash = (hash * 31 + char.codePointAt(0)!) >>> 0;
  return hash;
}

/** A calm two-tone gradient with a soft highlight, the same for a genre every time. */
function genreStyle(name: string): ViewStyle {
  const hue = GENRE_HUES[hashOf(name) % GENRE_HUES.length];
  return {
    backgroundImage: [
      "radial-gradient(circle at 20% 0%, oklch(1 0 0 / 22%) 0%, transparent 55%)",
      `linear-gradient(150deg, oklch(0.66 0.15 ${hue}) 0%, oklch(0.5 0.17 ${hue + 25}) 100%)`,
    ].join(", "),
  };
}

function GenreCard(props: { genre: Genre }) {
  const hovered = signal(false);
  return (
    <View
      testID={`genre-${props.genre.value}`}
      role="button"
      accessibilityLabel={props.genre.value}
      class="cursor-pointer gap-2"
      onMouseEnter={() => hovered.set(true)}
      onMouseLeave={() => hovered.set(false)}
      onPress={() => useNav().push({ name: "genre", genre: props.genre.value })}
    >
      <View
        class="aspect-square w-full justify-end overflow-hidden rounded-xl border border-white/20 p-4"
        style={[
          genreStyle(props.genre.value),
          {
            transform: [{ scale: hovered() ? 1.03 : 1 }],
            boxShadow: [{ x: 0, y: hovered() ? 12 : 6, blur: hovered() ? 28 : 16, spread: -8, color: "oklch(0 0 0 / 45%)" }],
            transitionProperty: "transform, box-shadow",
            transitionDuration: 300,
            transitionTimingFunction: "cubic-bezier(0.22, 1, 0.36, 1)",
          },
        ]}
      >
        <Text class="line-clamp-2 text-xl font-bold leading-tight text-white">{props.genre.value}</Text>
      </View>
      <View class="gap-0.5">
        <Text class="line-clamp-1 text-sm font-semibold text-foreground">{props.genre.value}</Text>
        <Text class="text-xs text-muted-foreground">{`${props.genre.songCount ?? 0} ${t("units.songs")}`}</Text>
      </View>
    </View>
  );
}

export function GenresPage(props: { ownTitle?: OwnTitle }) {
  const servers = useServers();
  const filter = signal("");
  const grid = useGrid(150, 20);
  const genres = resource(
    () => servers.client(),
    async (client) => (await client.getGenres()).sort((a, b) => (b.songCount ?? 0) - (a.songCount ?? 0)),
  );
  const shown = () => {
    const term = filter().trim().toLowerCase();
    return (genres() ?? []).filter((genre) => !term || genre.value.toLowerCase().includes(term));
  };
  const filterField = (
    <View class="h-9 w-56 flex-row items-center gap-2 rounded-lg border border-input px-3">
      <Icon name="Search" size={15} color="muted-foreground" />
      <Input
        testID="genres-filter"
        value={filter()}
        placeholder={t("genres.filter")}
        class="flex-1 text-sm text-foreground placeholder:text-muted-foreground"
        onChange={({ value }) => filter.set(value)}
      />
    </View>
  );
  return (
    <View class={`flex-1 ${pageBgClass()}`}>
      {/* The filter stays put above the grid, with the title, so typing never scrolls it away. */}
      <If
        when={props.ownTitle}
        else={<View class={`flex-row justify-end pt-3 pb-2 ${pageInsetClass()}`}>{filterField}</View>}
      >
        <PageTitle title={t("nav.genres")} onBack={props.ownTitle?.onBack}>
          {filterField}
        </PageTitle>
      </If>
      <If when={!genres.error()} else={<ErrorState error={genres.error()} onRetry={() => genres.refetch()} />}>
        <List
          testID="genres"
          each={shown()}
          keyExtractor={(genre) => genre.value}
          class="flex-1"
          numColumns={grid.columns()}
          contentStyle={grid.contentStyle()}
          onLayout={grid.onLayout}
          contentInset={floatingScrollInset()}
          scrollbarInset={floatingScrollInset()}
          empty={
            genres.loading() ? (
              <Loading />
            ) : (
              <EmptyState
                icon="Tags"
                title={filter().trim() ? t("genres.noMatch", { query: filter().trim() }) : t("genres.empty")}
              />
            )
          }
        >
          {(genre) => <GenreCard genre={genre()} />}
        </List>
      </If>
    </View>
  );
}

const PAGE = 50;

export function GenrePage(props: { genre: string }) {
  const servers = useServers();
  const grid = useGrid(150, 16);
  const albums = signal<import("../lib/types").Album[]>([]);
  const done = signal(false);
  const loading = signal(false);
  const error = signal<unknown>(undefined);
  async function more() {
    const client = servers.client();
    if (!client || loading() || done()) return;
    loading.set(true);
    error.set(undefined);
    try {
      const page = await client.getAlbumsByGenre(props.genre, PAGE, albums().length);
      albums.update((list) => [...list, ...page]);
      if (page.length < PAGE) done.set(true);
    } catch (e) {
      error.set(e);
    } finally {
      loading.set(false);
    }
  }
  void more();
  return (
    <View class={`flex-1 ${pageBgClass()}`}>
      <If when={!error() || albums().length} else={<ErrorState error={error()} onRetry={() => void more()} />}>
        <List
          testID="genre-albums"
          each={albums()}
          keyExtractor={(album) => album.id}
          class="flex-1"
          numColumns={grid.columns()}
          contentStyle={grid.contentStyle()}
          onLayout={grid.onLayout}
          contentInset={floatingScrollInset()}
          scrollbarInset={floatingScrollInset()}
          onLoadMore={() => void more()}
          header={
            <View style={{ marginHorizontal: -grid.inset() }}>
              <PageTitle title={props.genre} />
            </View>
          }
          empty={loading() ? <Loading /> : <EmptyState icon="Disc3" title={t("common.empty")} />}
        >
          {(album) => <AlbumTile album={album()} fluid />}
        </List>
      </If>
    </View>
  );
}
