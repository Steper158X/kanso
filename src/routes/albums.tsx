import { horizontalSizeClass, List, signal, View } from "nsh";
import { AlbumTile, EmptyState, ErrorState, Loading } from "../components/common";
import { floatingScrollInset } from "../components/player-bar";
import { t } from "../i18n";
import { pageBgClass } from "../lib/glass";
import type { Album, AlbumListType } from "../lib/types";
import { useServers } from "../state/servers";

const PAGE = 50;

/** Every album of one list type, paged as the list scrolls. */
export function AlbumsPage(props: { type: AlbumListType }) {
  const servers = useServers();
  const albums = signal<Album[]>([]);
  const done = signal(false);
  const loading = signal(false);
  const error = signal<unknown>(undefined);
  async function more() {
    const client = servers.client();
    if (!client || loading() || done()) return;
    loading.set(true);
    error.set(undefined);
    try {
      const page = await client.getAlbumList2(props.type, PAGE, albums().length);
      const seen = new Set(albums().map((album) => album.id));
      albums.update((list) => [...list, ...page.filter((album) => !seen.has(album.id))]);
      if (page.length < PAGE || props.type === "random") done.set(true);
    } catch (e) {
      error.set(e);
    } finally {
      loading.set(false);
    }
  }
  void more();

  /** As many columns as fit tiles about 160px wide (at least two). */
  const width = signal(0);
  const wide = () => horizontalSizeClass() === "regular";
  const inset = () => (wide() ? 28 : 12);
  const columns = () => Math.max(2, Math.floor((width() - inset() * 2 + 8) / (160 + 8)));
  return (
    <View class={`flex-1 ${pageBgClass()}`}>
      <If when={!error() || albums().length} else={<ErrorState error={error()} onRetry={() => void more()} />}>
        <List
          testID="albums"
          each={albums()}
          keyExtractor={(album) => album.id}
          class="flex-1"
          numColumns={columns()}
          contentStyle={{ paddingHorizontal: inset(), paddingVertical: 8, columnGap: 8, rowGap: 12 }}
          onLayout={({ bounds }) => width.set(Math.round(bounds.size.width))}
          contentInset={floatingScrollInset()}
          scrollbarInset={floatingScrollInset()}
          onLoadMore={() => void more()}
          empty={loading() ? <Loading /> : <EmptyState icon="Disc3" title={t("common.empty")} />}
        >
          {(album) => <AlbumTile album={album()} fluid />}
        </List>
      </If>
    </View>
  );
}
