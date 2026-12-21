import { platform, Scroll, signal, Text, View, type JSX, type ScrollRef } from "nsh";
import { wideLayout } from "../lib/layout";
import { Radio } from "nsh/base";
import { AlbumContextMenu } from "./album-menu";
import { ArtistContextMenu } from "./artist-menu";
import { Button } from "./button";
import { t, type MessageKey } from "../i18n";
import { subsonicErrorKey } from "../lib/subsonic";
import type { Album, Artist, Song } from "../lib/types";
import { useDownloads } from "../state/downloads";
import { openAlbum, openArtist } from "../navigation";
import { Cover } from "./cover";
import { isGlass } from "../lib/glass";
import { usePlayer } from "../player/store";
import { useServers } from "../state/servers";
import { toast } from "../state/toasts";
import { Icon, type IconName } from "./icon";

export function Loading() {
  return (
    <View class="items-center py-16">
      <Text class="text-sm text-muted-foreground">{t("common.loading")}</Text>
    </View>
  );
}

/** A failed load: the error's message and a retry button. */
export function ErrorState(props: { error: unknown; onRetry: () => void }) {
  return (
    <View testID="error-state" class="items-center gap-3 p-6">
      <Text class="text-center text-sm text-destructive">{t(subsonicErrorKey(props.error) as MessageKey)}</Text>
      <Button class="rounded-(--radius) border border-input px-4 py-2 active:bg-muted" onPress={() => props.onRetry()}>
        <Text class="text-foreground">{t("action.retry")}</Text>
      </Button>
    </View>
  );
}

export function EmptyState(props: { icon: IconName; title: string; description?: string }) {
  return (
    <View class="items-center gap-2 px-6 py-16">
      <View class="rounded-full bg-muted p-3">
        <Icon name={props.icon} size={20} color="muted-foreground" />
      </View>
      <Text class="text-center font-medium text-foreground">{props.title}</Text>
      <If when={props.description}>
        <Text class="text-center text-sm text-muted-foreground">{props.description}</Text>
      </If>
    </View>
  );
}

/** A titled block of a page, optionally with a "see all" action. */
export function Section(props: { title: string; children: JSX.Element; onMore?: () => void }) {
  return (
    <View class="gap-2 py-3">
      <View class={`flex-row items-center ${pageInsetClass()}`}>
        <Text class="flex-1 text-lg font-semibold text-foreground">{props.title}</Text>
        <If when={props.onMore}>
          <Button class="px-2 py-1" onPress={() => props.onMore?.()}>
            <Text class="text-sm text-primary">{t("home.more")}</Text>
          </Button>
        </If>
      </View>
      {props.children}
    </View>
  );
}

/** Pages keep their content this far from the window's edges: 32px on desktop, 16px on phones. */
export const pageWide = wideLayout;
export const pageInsetClass = () => (pageWide() ? "px-8" : "px-4");
/** For a list of rows that pad themselves by 8 (tracks, albums, artists): their text lines up with the page title's. */
export const rowInsetClass = () => (pageWide() ? "px-6" : "px-2");

/** An album in a vertical list; a right click or long press opens its menu. */
export function AlbumRow(props: { album: Album; subtitle?: string }) {
  return (
    <AlbumContextMenu album={props.album}>
    <Button
      testID={`album-${props.album.id}`}
      class="flex-row items-center gap-3 rounded-(--radius) p-2 active:bg-muted"
      onPress={() => openAlbum(props.album.id, props.album.name)}
    >
      <Cover id={props.album.coverArt} size={120} class="size-14" testID={`album-${props.album.id}-cover`} />
      <View class="flex-1">
        <Text class="line-clamp-1 font-medium text-foreground">{props.album.name}</Text>
        <Text class="line-clamp-1 text-sm text-muted-foreground">
          {props.subtitle ?? props.album.artist ?? ""}
        </Text>
      </View>
    </Button>
    </AlbumContextMenu>
  );
}

/** An album as a tile, for a row that scrolls sideways or a grid; a right click or long press opens its menu. */
export function AlbumTile(props: {
  album: Album;
  testPrefix?: string;
  /** Fills its cell's width (a grid) instead of the fixed width of a shelf. */
  fluid?: boolean;
}) {
  const hovered = signal(false);
  const starting = signal(false);
  async function play() {
    const client = useServers().client();
    if (!client || starting()) return;
    starting.set(true);
    try {
      const { songs } = await client.getAlbum(props.album.id);
      if (songs.length) usePlayer().playNow(songs, 0, props.album.name);
    } catch (error) {
      toast(t(subsonicErrorKey(error) as MessageKey), undefined, "error");
    } finally {
      starting.set(false);
    }
  }
  const ease = "cubic-bezier(0.22, 1, 0.36, 1)";
  return (
    <AlbumContextMenu album={props.album}>
    <View
      testID={`${props.testPrefix ?? ""}album-${props.album.id}`}
      role="button"
      accessibilityLabel={props.album.name}
      class={`relative cursor-pointer ${props.fluid ? "w-full" : "w-36"}`}
      onMouseEnter={() => hovered.set(true)}
      onMouseLeave={() => hovered.set(false)}
      onPress={() => openAlbum(props.album.id, props.album.name)}
    >
      {/* The whole card opens the album; only the play button does something else. */}
      <View class="gap-1 rounded-(--radius) p-1">
        <View class="relative">
        <View
          class="relative overflow-hidden rounded-(--radius)"
          style={{
            transform: [{ scale: hovered() ? 1.03 : 1 }],
            boxShadow: hovered() ? [{ x: 0, y: 10, blur: 24, spread: -8, color: "oklch(0 0 0 / 55%)" }] : [],
            transitionProperty: "transform, box-shadow",
            transitionDuration: 300,
            transitionTimingFunction: ease,
          }}
        >
          <Cover id={props.album.coverArt} size={300} class={props.fluid ? "aspect-square w-full" : "size-34"} />
          {isGlass() ? (
            /* Liquid Glass: the glass rim brightens and a soft glow rises from the top edge while hovered. */
            <View
              class="absolute inset-0 overflow-hidden rounded-(--radius)"
              style={{
                pointerEvents: "none",
                boxShadow: [
                  { x: 0, y: 0, blur: 0, spread: 1, color: "oklch(1 0 0 / 30%)", inset: true },
                  { x: 0, y: 0, blur: 12, color: "oklch(1 0 0 / 14%)", inset: true },
                ],
                opacity: hovered() ? 1 : 0,
                transitionProperty: "opacity",
                transitionDuration: 400,
                transitionTimingFunction: ease,
              }}
            >
              {/* nsh takes only keyword sizes for radial gradients, so this box is the ellipse (90% × 55% from the top centre). */}
              <View
                style={{
                  position: "absolute",
                  top: 0,
                  left: "-40%",
                  width: "180%",
                  height: "55%",
                  backgroundImage:
                    "radial-gradient(ellipse farthest-side at 50% 0%, oklch(1 0 0 / 16%) 0%, oklch(1 0 0 / 5%) 50%, transparent 80%)",
                }}
              />
            </View>
          ) : (
            /* A light sweep across the artwork: slides in from the top left while hovered. */
            <View
              class="absolute inset-0"
              style={{
                pointerEvents: "none",
                backgroundImage:
                  "linear-gradient(125deg, transparent 20%, oklch(1 0 0 / 14%) 42%, oklch(1 0 0 / 4%) 55%, transparent 70%)",
                opacity: hovered() ? 1 : 0,
                transform: [{ translateX: hovered() ? 0 : -60 }, { translateY: hovered() ? 0 : -60 }],
                transitionProperty: "opacity, transform",
                transitionDuration: 500,
                transitionTimingFunction: ease,
              }}
            />
          )}
          <View
            class="absolute inset-0"
            style={{
              pointerEvents: "none",
              backgroundImage: "linear-gradient(to top, oklch(0 0 0 / 35%), transparent 45%)",
              opacity: hovered() ? 1 : 0,
              transitionProperty: "opacity",
              transitionDuration: 250,
            }}
          />
        </View>
          {/* Play, at the artwork's bottom right corner, rising in while hovered. */}
          <Button
            testID={`${props.testPrefix ?? ""}album-play-${props.album.id}`}
            accessibilityLabel={t("action.play")}
            disabled={starting()}
            class="absolute right-2 bottom-2 size-10 items-center justify-center rounded-full bg-primary hover:scale-105 active:scale-95"
            style={{
              opacity: hovered() || starting() ? 1 : 0,
              transform: [{ translateY: hovered() || starting() ? 0 : 8 }],
              pointerEvents: hovered() ? "auto" : "none",
              boxShadow: [{ x: 0, y: 6, blur: 16, spread: -4, color: "oklch(0 0 0 / 50%)" }],
              transitionProperty: "opacity, transform",
              transitionDuration: 250,
              transitionTimingFunction: ease,
            }}
            onPress={() => void play()}
          >
            <Icon
              name={starting() ? "LoaderCircle" : "Play"}
              size={18}
              filled={!starting()}
              color="primary-foreground"
              class={starting() ? "animate-spin" : "ml-0.5"}
            />
          </Button>
        </View>
        <Text class="line-clamp-1 text-sm font-medium text-foreground">{props.album.name}</Text>
        <Text class="line-clamp-1 text-xs text-muted-foreground">{props.album.artist ?? ""}</Text>
      </View>
    </View>
    </AlbumContextMenu>
  );
}

/** Mouse and pen desktops: drag and the wheel scroll the shelf themselves (touch screens scroll it natively). */
const pointerDesktop = platform.os === "windows" || platform.os === "macos" || platform.os === "linux";

/** Albums side by side, scrolling sideways (the home page's rows). */
export function AlbumShelf(props: { albums: Album[]; testPrefix?: string }) {
  return (
    <Shelf>
      <Each of={props.albums}>{(album) => <AlbumTile album={album()} testPrefix={props.testPrefix} />}</Each>
    </Shelf>
  );
}

/** A sideways row of cards: dragged, flicked or Shift-scrolled, with arrows at its ends on desktop. */
export function Shelf(props: { children: JSX.Element; testID?: string }) {
  let scroller: ScrollRef | undefined;
  const scroll = signal({ x: 0, max: 0, width: 0 });
  const hovered = signal(false);
  /** Offset when a mouse drag began; a drag past a few points takes over from the tiles' presses. */
  let dragStart = 0;
  let dragX = 0;
  /** The pointer's last place, time and speed (points per second), for the flick at the end. */
  let last = { x: 0, t: 0, v: 0 };
  const to = (x: number, animated = false) => {
    const next = Math.max(0, Math.min(scroll().max, x));
    scroller?.scrollTo({ x: next, animated });
    if (!animated) scroll.set({ ...scroll(), x: next });
  };
  /** One page sideways: most of the visible width, so a tile of the last page stays in view. */
  const page = (direction: 1 | -1) => to(scroll().x + direction * Math.max(160, scroll().width * 0.8), true);

  return (
    <View
      testID={props.testID}
      class="relative"
      onMouseEnter={() => hovered.set(true)}
      onMouseLeave={() => hovered.set(false)}
      onMoveShouldSetResponderCapture={(_, gesture) =>
        pointerDesktop && Math.abs(gesture.dx) > 6 && Math.abs(gesture.dx) > Math.abs(gesture.dy)
      }
      onResponderGrant={(event) => {
        dragStart = scroll().x;
        dragX = event.pageX;
        last = { x: event.pageX, t: Date.now(), v: 0 };
      }}
      onResponderMove={(event) => {
        const now = Date.now();
        const dt = Math.max(1, now - last.t);
        last = { x: event.pageX, t: now, v: ((event.pageX - last.x) / dt) * 1000 };
        to(dragStart - (event.pageX - dragX));
      }}
      onResponderRelease={(event) => {
        // A flick keeps going a little, as a finger's does.
        if (Math.abs(last.v) > 300) to(dragStart - (event.pageX - dragX) - last.v * 0.25, true);
      }}
      onWheel={(event) => {
        if (!pointerDesktop) return;
        // A vertical wheel scrolls the page; Shift turns it sideways (touchpads scroll sideways natively).
        if (!event.modifiers.shift || event.delta.x) return;
        const step = event.deltaMode === "lines" ? event.delta.y * 40 : event.delta.y;
        to(scroll().x + step);
      }}
    >
      <Scroll
        ref={(node: ScrollRef) => (scroller = node)}
        horizontal
        scrollbar={false}
        smoothWheel
        contentClass={`flex-row gap-2 ${pageWide() ? "px-7" : "px-3"}`}
        onScroll={(event) =>
          scroll.set({
            x: event.offset.x,
            max: Math.max(0, event.contentSize.width - event.size.width),
            width: event.size.width,
          })
        }
        onLayout={({ bounds }) => {
          if (!scroll().width) scroll.set({ ...scroll(), width: bounds.size.width });
        }}
      >
        {props.children}
      </Scroll>
      {/* Desktop: arrows at the ends while the pointer is over the shelf, when there is more that way. */}
      <If when={pointerDesktop && pageWide()}>
        <ShelfArrow side="left" visible={hovered() && scroll().x > 4} onPress={() => page(-1)} />
        <ShelfArrow side="right" visible={hovered() && scroll().x < scroll().max - 4} onPress={() => page(1)} />
      </If>
    </View>
  );
}

function ShelfArrow(props: { side: "left" | "right"; visible: boolean; onPress: () => void }) {
  return (
    <Button
      accessibilityLabel={t(props.side === "left" ? "action.previous" : "action.next")}
      class={`absolute top-[52px] size-9 items-center justify-center rounded-full border border-border/60 bg-popover/90 hover:bg-popover active:scale-95 ${
        props.side === "left" ? "left-2" : "right-2"
      }`}
      style={{
        opacity: props.visible ? 1 : 0,
        pointerEvents: props.visible ? "auto" : "none",
        boxShadow: [{ x: 0, y: 4, blur: 14, spread: -4, color: "oklch(0 0 0 / 45%)" }],
        transitionProperty: "opacity",
        transitionDuration: 200,
      }}
      onPress={props.onPress}
    >
      <Icon name={props.side === "left" ? "ChevronLeft" : "ChevronRight"} size={18} color="foreground" />
    </Button>
  );
}

/** An artist in a vertical list; a right click or long press opens its menu. */
export function ArtistRow(props: { artist: Artist }) {
  return (
    <ArtistContextMenu artist={props.artist}>
    <Button
      testID={`artist-${props.artist.id}`}
      class="flex-row items-center gap-3 rounded-(--radius) p-2 active:bg-muted"
      onPress={() => openArtist(props.artist.id, props.artist.name)}
    >
      <Cover id={props.artist.coverArt} size={120} class="size-12" testID={`artist-${props.artist.id}-cover`} />
      <View class="flex-1">
        <Text class="line-clamp-1 font-medium text-foreground">{props.artist.name}</Text>
        <If when={props.artist.albumCount !== undefined}>
          <Text class="text-sm text-muted-foreground">
            {`${props.artist.albumCount ?? 0} ${t("units.albums")}`}
          </Text>
        </If>
      </View>
    </Button>
    </ArtistContextMenu>
  );
}

/** A row of pill tabs choosing one of `options` (StepUnder's segmented filters). */
export function Segmented<T extends string>(props: {
  options: { value: T; label: string }[];
  value: T;
  onChange: (value: T) => void;
  testID?: string;
}) {
  // Radios in a view with the radio group role: nsh 0.10's `Tabs`, `RadioGroup` and `ToggleGroup`
  // each write signals while they mount, which debug builds warn of on every screen showing one.
  // Without the group the arrow keys do not move between the options; Tab and presses still do.
  return (
    <Scroll horizontal scrollbar={false} contentClass={pageInsetClass()}>
      <View testID={props.testID} role="radiogroup" class="flex-row gap-1 rounded-full bg-muted p-1">
        <Each of={props.options}>
          {(option) => (
            <Radio
              testID={`${props.testID ?? "tab"}-${option().value}`}
              checked={props.value === option().value}
              class="cursor-pointer rounded-full px-3 py-1 transition-colors checked:bg-background checked:shadow-sm"
              onChange={() => props.onChange(option().value)}
            >
              <Text
                class={`text-sm ${props.value === option().value ? "font-medium text-foreground" : "text-muted-foreground"}`}
              >
                {option().label}
              </Text>
            </Radio>
          )}
        </Each>
      </View>
    </Scroll>
  );
}

/** Downloads every song of a list (an album, a playlist); hidden where there is no disk. */
export function DownloadAllButton(props: { songs: Song[] }) {
  const downloads = useDownloads();
  const done = () => props.songs.length > 0 && props.songs.every((song) => downloads.status(song)?.state === "done");
  return (
    <If when={downloads.available()}>
      <Button
        testID="download-all"
        accessibilityLabel={t(done() ? "download.allDownloaded" : "download.downloadAll")}
        disabled={!props.songs.length || done()}
        class="rounded-full border border-input p-2 active:bg-muted disabled:opacity-50"
        onPress={() => downloads.download(props.songs)}
      >
        <Icon name={done() ? "Check" : "Download"} size={18} />
      </Button>
    </If>
  );
}

/**
 * Columns for a grid `List` of cells about `min` wide: as many as fit (at least two), with the
 * page's side inset. Spread `contentStyle()`, `numColumns={columns()}` and `onLayout` on the list.
 */
export function useGrid(min: number, gap = 16) {
  const width = signal(0);
  const inset = () => (pageWide() ? 32 : 16);
  const columns = () => Math.max(2, Math.floor((width() - inset() * 2 + gap) / (min + gap)));
  return {
    columns,
    /** The side inset, for a header to undo (`marginHorizontal: -inset()`) when it pads itself. */
    inset,
    onLayout: ({ bounds }: { bounds: { size: { width: number } } }) => {
      const next = Math.round(bounds.size.width);
      if (next !== width()) width.set(next);
    },
    contentStyle: () => ({ paddingHorizontal: inset(), paddingBottom: 16, columnGap: gap, rowGap: 20 }),
  };
}

/** A page's own title row (big title, optional back, actions on the right), scrolling with its content. */
export function PageTitle(props: {
  title?: string;
  onBack?: () => void;
  /** Buttons or a field on the right. */
  children?: JSX.Element;
}) {
  return (
    <View testID="page-title" class={`flex-row items-center gap-3 pt-4 pb-4 ${pageInsetClass()}`}>
      <If when={props.onBack}>
        <Button
          testID="nav-back"
          accessibilityLabel={t("action.back")}
          class={`rounded-full p-1.5 hover:bg-muted/70 active:bg-muted ${pageWide() ? "-ml-3.5" : "-ml-1"}`}
          onPress={() => props.onBack?.()}
        >
          <Icon name="ChevronLeft" size={22} />
        </Button>
      </If>
      <View class="min-w-0 flex-1">
        <If when={props.title}>
          <Text class="line-clamp-1 text-2xl font-bold text-foreground">{props.title}</Text>
        </If>
      </View>
      {props.children}
    </View>
  );
}

/** What a page with its own title row gets from the navigator (desktop); absent under a native header. */
export type OwnTitle = { onBack?: () => void };
