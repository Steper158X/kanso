import { effect, List, signal, Text, untracked, View, type ViewStyle } from "nsh";
import { Button } from "../components/button";
import { EmptyState, ErrorState, Loading, pageInsetClass, PageTitle, useGrid, type OwnTitle } from "../components/common";
import { Cover } from "../components/cover";
import { Icon } from "../components/icon";
import { floatingScrollInset } from "../components/player-bar";
import { t } from "../i18n";
import { pageBgClass } from "../lib/glass";
import type { Playlist } from "../lib/types";
import { openPlaylist } from "../navigation";
import { usePlaylists } from "../state/playlists";
import { useServers } from "../state/servers";

const ease = "cubic-bezier(0.22, 1, 0.36, 1)" as const;

/** Lift and shadow while the pointer is over a card's artwork. */
function liftStyle(hovered: boolean): ViewStyle {
  return {
    transform: [{ scale: hovered ? 1.03 : 1 }],
    transitionProperty: "transform, box-shadow",
    transitionDuration: 300,
    transitionTimingFunction: ease,
  };
}

/** The first cell: a dashed square that creates a playlist. */
function CreateCard() {
  const playlists = usePlaylists();
  const hovered = signal(false);
  return (
    <View
      testID="playlist-create"
      role="button"
      accessibilityLabel={t("playlists.create")}
      class="cursor-pointer gap-2"
      onMouseEnter={() => hovered.set(true)}
      onMouseLeave={() => hovered.set(false)}
      onPress={() => playlists.openCreate()}
    >
      <View
        class={`aspect-square w-full items-center justify-center rounded-xl border-2 border-dashed ${
          hovered() ? "border-primary/70 bg-primary/8" : "border-foreground/25"
        }`}
        style={[liftStyle(hovered()), { transitionProperty: "transform, background-color, border-color" }]}
      >
        <Icon name="Plus" size={30} color={hovered() ? "primary" : "muted-foreground"} />
      </View>
      <View class="gap-0.5">
        <Text class="line-clamp-1 text-sm font-semibold text-foreground">{t("playlists.create")}</Text>
        <Text class="line-clamp-1 text-xs text-muted-foreground">{t("playlists.createHint")}</Text>
      </View>
    </View>
  );
}

function PlaylistCard(props: { playlist: Playlist }) {
  const hovered = signal(false);
  const subtitle = () =>
    [
      props.playlist.owner ? t("playlists.owner", { owner: props.playlist.owner }) : "",
      t("playlists.songCount", { count: props.playlist.songCount ?? 0 }),
    ]
      .filter(Boolean)
      .join(" • ");
  return (
    <View
      testID={`playlist-${props.playlist.id}`}
      role="button"
      accessibilityLabel={props.playlist.name}
      class="cursor-pointer gap-2"
      onMouseEnter={() => hovered.set(true)}
      onMouseLeave={() => hovered.set(false)}
      onPress={() => openPlaylist(props.playlist.id, props.playlist.name)}
    >
      <View
        class="aspect-square w-full rounded-xl"
        style={[
          liftStyle(hovered()),
          { boxShadow: [{ x: 0, y: hovered() ? 12 : 6, blur: hovered() ? 28 : 16, spread: -8, color: "oklch(0 0 0 / 50%)" }] },
        ]}
      >
        <Cover id={props.playlist.coverArt} size={400} class="size-full rounded-xl" />
      </View>
      <View class="gap-0.5">
        <Text class="line-clamp-1 text-sm font-semibold text-foreground">{props.playlist.name}</Text>
        <Text class="line-clamp-1 text-xs text-muted-foreground">{subtitle()}</Text>
      </View>
    </View>
  );
}

type Cell = { kind: "create" } | { kind: "playlist"; playlist: Playlist };

export function PlaylistsPage(props: { ownTitle?: OwnTitle }) {
  const servers = useServers();
  const playlists = usePlaylists();
  const grid = useGrid(150, 20);
  effect(() => {
    // Untracked: reloading writes the list's state.
    if (servers.client()) untracked(() => void playlists.reload());
  });
  const cells = (): Cell[] =>
    playlists.loading() && !playlists.playlists().length
      ? []
      : [{ kind: "create" }, ...playlists.playlists().map((playlist) => ({ kind: "playlist" as const, playlist }))];
  const createButton = (
    <Button
      testID="playlist-create-button"
      class="flex-row items-center gap-2 rounded-lg bg-primary px-4 py-2 hover:bg-primary/90 active:bg-primary/80"
      onPress={() => playlists.openCreate()}
    >
      <Icon name="Plus" size={16} color="primary-foreground" />
      <Text class="text-sm font-medium text-primary-foreground">{t("playlists.create")}</Text>
    </Button>
  );
  return (
    <View class={`flex-1 ${pageBgClass()}`}>
      <If when={!playlists.error()} else={<ErrorState error={playlists.error()} onRetry={() => playlists.reload()} />}>
        <List
          testID="playlists"
          each={cells()}
          keyExtractor={(cell) => (cell.kind === "create" ? "create" : cell.playlist.id)}
          class="flex-1"
          numColumns={grid.columns()}
          contentStyle={grid.contentStyle()}
          onLayout={grid.onLayout}
          contentInset={floatingScrollInset()}
          scrollbarInset={floatingScrollInset()}
          header={
            <View style={{ marginHorizontal: -grid.inset() }}>
              <If
                when={props.ownTitle}
                else={<View class={`flex-row justify-end pt-3 pb-3 ${pageInsetClass()}`}>{createButton}</View>}
              >
                <PageTitle title={t("nav.playlists")} onBack={props.ownTitle?.onBack}>
                  {createButton}
                </PageTitle>
              </If>
            </View>
          }
          empty={
            playlists.loading() ? (
              <Loading />
            ) : (
              <EmptyState icon="ListMusic" title={t("playlists.empty")} description={t("playlists.emptyHint")} />
            )
          }
        >
          {(cell) => (
            <If when={cell().kind === "playlist"} else={<CreateCard />}>
              <PlaylistCard playlist={(cell() as { playlist: Playlist }).playlist} />
            </If>
          )}
        </List>
      </If>
    </View>
  );
}
