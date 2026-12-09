import { resource, Scroll, View } from "nsh";
import { AlbumShelf, EmptyState, ErrorState, Loading, Section } from "../components/common";
import { floatingScrollInset } from "../components/player-bar";
import { t, type MessageKey } from "../i18n";
import { pageBgClass } from "../lib/glass";
import type { AlbumListType } from "../lib/types";
import { useNav } from "../navigation";
import { useServers } from "../state/servers";

const SHELVES: { type: AlbumListType; title: MessageKey }[] = [
  { type: "newest", title: "home.recentlyAdded" },
  { type: "recent", title: "home.recentlyPlayed" },
  { type: "starred", title: "home.starred" },
  { type: "random", title: "home.random" },
];

/** StepUnder's home rows: recently added and played, starred and random albums. */
export function HomePage() {
  const servers = useServers();
  const shelves = resource(
    () => servers.client(),
    (client) => Promise.all(SHELVES.map((shelf) => client.getAlbumList2(shelf.type, 20))),
  );
  const filled = () =>
    SHELVES.map((shelf, index) => ({ ...shelf, albums: shelves()?.[index] ?? [] })).filter((shelf) => shelf.albums.length);
  return (
    <Scroll
      testID="home"
      class={`flex-1 ${pageBgClass()}`}
      contentClass="pb-4"
      contentInset={floatingScrollInset()}
      scrollbarInset={floatingScrollInset()}
      refreshing={shelves.loading() && Boolean(shelves())}
    >
      <If when={!shelves.error()} else={<ErrorState error={shelves.error()} onRetry={() => shelves.refetch()} />}>
        <If when={shelves()} else={<Loading />}>
          <If when={filled().length} else={<EmptyState icon="Disc3" title={t("common.empty")} />}>
            <Each of={filled()}>
              {(shelf) => (
                <Section
                  title={t(shelf().title)}
                  onMore={() => useNav().push({ name: "albums", type: shelf().type, title: t(shelf().title) })}
                >
                  <AlbumShelf albums={shelf().albums} testPrefix={`${shelf().type}-`} />
                </Section>
              )}
            </Each>
          </If>
        </If>
      </If>
    </Scroll>
  );
}
