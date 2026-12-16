import { cleanup, computed, effect, List, Scroll, signal, Text, View } from "nsh";
import { Input } from "nsh/base";
import { Button } from "../components/button";
import { AlbumRow, AlbumShelf, ArtistRow, EmptyState, ErrorState, Loading, pageInsetClass, rowInsetClass, Section, Segmented } from "../components/common";
import { floatingScrollInset } from "../components/player-bar";
import { TrackRow } from "../components/track-row";
import { t } from "../i18n";
import { isGlass, pageBgClass } from "../lib/glass";
import { createSearchPagination, type Page } from "../lib/search-pagination";
import type { Album, Artist, Song } from "../lib/types";
import { usePlayer } from "../player/store";
import { useServers } from "../state/servers";

type Category = "all" | "songs" | "albums" | "artists";
const PREVIEW = 5;
const TWO_COLUMN_MIN_WIDTH = 640;

export function SearchPage() {
  const servers = useServers();
  const player = usePlayer();
  const input = signal("");
  const query = signal("");
  const category = signal<Category>("all");
  const resultsWidth = signal(0);
  const twoColumns = () => resultsWidth() >= TWO_COLUMN_MIN_WIDTH;
  const previewClass = () => twoColumns() ? "min-w-0 flex-1" : "";
  const search = createSearchPagination();
  cleanup(() => search.dispose());

  // Search 300 ms after the last keystroke, as StepUnder did.
  let timer: ReturnType<typeof setTimeout> | undefined;
  function type(value: string) {
    input.set(value);
    clearTimeout(timer);
    const term = value.trim();
    if (term) timer = setTimeout(() => query.set(term), 300);
    else query.set("");
  }
  cleanup(() => clearTimeout(timer));

  const scope = computed(() => {
    const client = servers.client();
    const term = query();
    return client && term ? { client, term } : undefined;
  });
  effect(() => {
    const next = scope();
    // After this run: starting a search writes its state. (setScope ignores a scope it already has.)
    queueMicrotask(() => search.setScope(next));
  });

  const state = () => search.state();
  const pages = () => {
    const value = state();
    return value?.status === "ready" ? value.pages : undefined;
  };
  const songs = () => pages()?.songs.items ?? [];
  const nothing = () => {
    const p = pages();
    return Boolean(p) && !p!.songs.items.length && !p!.albums.items.length && !p!.artists.items.length;
  };

  const playSong = (list: Song[], index: number) => player.playNow(list, index, query());

  function Footer(props: { page: Page<unknown> | undefined; onMore: () => void }) {
    return (
      <View class="items-center py-3">
        <If when={props.page?.status === "loading"}>
          <Text class="text-sm text-muted-foreground">{t("common.loading")}</Text>
        </If>
        <If when={props.page?.status === "error"}>
          <Button class="rounded-(--radius) border border-input px-4 py-2" onPress={() => props.onMore()}>
            <Text class="text-foreground">{t("action.retry")}</Text>
          </Button>
        </If>
        <If when={props.page?.status === "done"}>
          <Text class="text-sm text-muted-foreground">{t("search.noMoreResults")}</Text>
        </If>
      </View>
    );
  }

  return (
    <View
      class={`flex-1 ${pageBgClass()}`}
      onLayout={({ bounds }) => resultsWidth.set(bounds.size.width)}
    >
      <View class={`gap-2 pb-2 pt-3 ${pageInsetClass()}`}>
        <Input
          testID="search-input"
          value={input()}
          placeholder={t("search.placeholder")}
          autoCapitalize="none"
          class={`rounded-(--radius) border border-input px-3 py-2 text-foreground placeholder:text-muted-foreground ${isGlass() ? "bg-muted" : "bg-background"}`}
          onChange={({ value }) => type(value)}
          onSubmit={() => query.set(input().trim())}
        />
      </View>
      <If when={query()} else={<EmptyState icon="Search" title={t("search.empty")} description={t("search.hint")} />}>
        <View class="pb-2">
          <Segmented
            testID="search-tab"
            value={category()}
            onChange={(value) => category.set(value)}
            options={[
              { value: "all", label: t("search.all") },
              { value: "songs", label: t("search.songs") },
              { value: "albums", label: t("search.albums") },
              { value: "artists", label: t("search.artists") },
            ]}
          />
        </View>
        <If when={state()?.status !== "error"} else={<ErrorState error={(state() as { error?: unknown })?.error} onRetry={() => search.retry()} />}>
          <If when={pages()} else={<Loading />}>
            <If when={!nothing()} else={<EmptyState icon="Search" title={t("search.noResults", { query: query() })} />}>
              <If when={category() === "all"}>
                <Scroll
                  class="flex-1"
                  contentClass="pb-4"
                  contentInset={floatingScrollInset()}
                  scrollbarInset={floatingScrollInset()}
                >
                  <View class={twoColumns() ? "flex-row items-start gap-4" : "flex-col"}>
                    <If when={songs().length}>
                      <View testID="search-preview-songs" class={previewClass()}>
                        <Section title={t("search.songs")} onMore={() => category.set("songs")}>
                          <View class={rowInsetClass()}>
                            <Each of={songs().slice(0, PREVIEW)}>
                              {(song, index) => (
                                <TrackRow song={song()} index={index()} cover onPlay={() => playSong([song()], 0)} />
                              )}
                            </Each>
                          </View>
                        </Section>
                      </View>
                    </If>
                    <If when={pages()!.albums.items.length}>
                      <View testID="search-preview-albums" class={previewClass()}>
                        <Section title={t("search.albums")} onMore={() => category.set("albums")}>
                          <AlbumShelf albums={pages()!.albums.items.slice(0, PREVIEW)} />
                        </Section>
                      </View>
                    </If>
                  </View>
                  <If when={pages()!.artists.items.length}>
                    <Section title={t("search.artists")} onMore={() => category.set("artists")}>
                      <View class={rowInsetClass()}>
                        <Each of={pages()!.artists.items.slice(0, PREVIEW)}>{(artist) => <ArtistRow artist={artist()} />}</Each>
                      </View>
                    </Section>
                  </If>
                </Scroll>
              </If>
              <If when={category() === "songs"}>
                <List
                  testID="search-songs"
                  each={songs()}
                  keyExtractor={(song) => song.id}
                  class="flex-1"
                  contentClass={rowInsetClass()}
                  contentInset={floatingScrollInset()}
                  scrollbarInset={floatingScrollInset()}
                  onLoadMore={() => void search.loadMore("songs")}
                  footer={<Footer page={pages()?.songs} onMore={() => void search.loadMore("songs")} />}
                >
                  {(song, index) => <TrackRow song={song()} index={index()} cover onPlay={() => playSong(songs(), index())} />}
                </List>
              </If>
              <If when={category() === "albums"}>
                <List
                  each={pages()?.albums.items ?? ([] as Album[])}
                  keyExtractor={(album) => album.id}
                  class="flex-1"
                  contentClass={rowInsetClass()}
                  contentInset={floatingScrollInset()}
                  scrollbarInset={floatingScrollInset()}
                  onLoadMore={() => void search.loadMore("albums")}
                  footer={<Footer page={pages()?.albums} onMore={() => void search.loadMore("albums")} />}
                >
                  {(album) => <AlbumRow album={album()} />}
                </List>
              </If>
              <If when={category() === "artists"}>
                <List
                  each={pages()?.artists.items ?? ([] as Artist[])}
                  keyExtractor={(artist) => artist.id}
                  class="flex-1"
                  contentClass={rowInsetClass()}
                  contentInset={floatingScrollInset()}
                  scrollbarInset={floatingScrollInset()}
                  onLoadMore={() => void search.loadMore("artists")}
                  footer={<Footer page={pages()?.artists} onMore={() => void search.loadMore("artists")} />}
                >
                  {(artist) => <ArtistRow artist={artist()} />}
                </List>
              </If>
            </If>
          </If>
        </If>
      </If>
    </View>
  );
}
