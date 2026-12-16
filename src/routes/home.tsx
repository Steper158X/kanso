import { effect, resource, Scroll, signal, untracked } from "nsh";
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

/** The open home page's album shelves, for the refresh button in its header. */
const shelvesInView = signal<{ refetch: () => void; loading: () => boolean } | null>(null);

/** Set while the header's refresh button reloads the shelves: its icon spins in place of the page's indicator. */
const quietRefresh = signal(false);

/** Reloads the home page's album shelves from the server, keeping the shown albums until the new ones arrive. */
export function refreshHome() {
  const shelves = shelvesInView();
  if (!shelves) return;
  quietRefresh.set(true);
  shelves.refetch();
}

/** Whether the home page's album shelves are loading. */
export function homeRefreshing(): boolean {
  return shelvesInView()?.loading() ?? false;
}

/** StepUnder's home rows: recently added and played, starred and random albums. */
export function HomePage() {
  const servers = useServers();
  const shelves = resource(
    () => servers.client(),
    (client) => Promise.all(SHELVES.map((shelf) => client.getAlbumList2(shelf.type, 20))),
  );
  // In an effect, not the body: a component body writing a signal it did not make runs the graph again.
  effect(() => untracked(() => shelvesInView.set(shelves)));
  effect(() => {
    // Untracked: the header's spinner stops with the load it started.
    if (!shelves.loading()) untracked(() => quietRefresh.set(false));
  });
  const filled = () =>
    SHELVES.map((shelf, index) => ({ ...shelf, albums: shelves()?.[index] ?? [] })).filter((shelf) => shelf.albums.length);
  return (
    <Scroll
      testID="home"
      class={`flex-1 ${pageBgClass()}`}
      contentClass="pb-4"
      contentInset={floatingScrollInset()}
      scrollbarInset={floatingScrollInset()}
      refreshing={shelves.loading() && Boolean(shelves()) && !quietRefresh()}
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
