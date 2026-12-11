import { effect, horizontalSizeClass, Image, List, resource, signal, Text, View, windowSize, type JSX } from "nsh";
import { Dialog } from "nsh/base";
import { Button } from "../components/button";
import { Cover, coverSource } from "../components/cover";
import { Dropdown } from "../components/dropdown";
import { Icon } from "../components/icon";
import { floatingScrollInset } from "../components/player-bar";
import { TrackRow } from "../components/track-row";
import { t, type MessageKey } from "../i18n";
import { formatTime } from "../lib/format";
import { useCoverColor } from "../lib/cover-color";
import { isDark, isGlass, pageBgClass } from "../lib/glass";
import { subsonicErrorKey } from "../lib/subsonic";
import { titleBarHeight } from "../lib/title-bar";
import type { Album, Song } from "../lib/types";
import { openArtist } from "../navigation";
import { shuffled } from "../player/radio";
import { usePlayer } from "../player/store";
import { useDownloads } from "../state/downloads";
import { usePlaylists } from "../state/playlists";
import { useServers } from "../state/servers";
import { toast } from "../state/toasts";
import { belowTitleBar, centerBelowTitleBar, TitleBarGap } from "../components/title-bar";
import { systemBarInsets } from "../lib/system-bars";

type Item = { kind: "disc"; disc: number } | { kind: "song"; song: Song; index: number };

/** Total length as h:mm:ss (or m:ss under an hour). */
export function longTime(seconds: number): string {
  const h = Math.floor(seconds / 3600);
  if (!h) return formatTime(seconds);
  const m = Math.floor((seconds % 3600) / 60);
  const s = Math.floor(seconds % 60);
  return `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

export function Dot() {
  return <Text class="text-muted-foreground/60">•</Text>;
}

export function ActionIcon(props: { testID?: string; label: string; onPress: () => void; children: JSX.Element; disabled?: boolean }) {
  return (
    <Button
      testID={props.testID}
      accessibilityLabel={props.label}
      disabled={props.disabled}
      class="size-9 items-center justify-center rounded-full hover:bg-muted/70 active:bg-muted disabled:opacity-40"
      onPress={props.onPress}
    >
      {props.children}
    </Button>
  );
}

/** Heart, download, more and the 1–5 stars of an album. */
function AlbumActions(props: { album: Album; songs: Song[] }) {
  const servers = useServers();
  const player = usePlayer();
  const downloads = useDownloads();
  const playlists = usePlaylists();
  const starred = signal(!!props.album.starred);
  const rating = signal(props.album.userRating ?? 0);
  const hoverRating = signal(0);

  async function toggleStar() {
    const client = servers.client();
    if (!client) return;
    const next = !starred();
    starred.set(next);
    try {
      if (next) await client.star(props.album.id, "albumId");
      else await client.unstar(props.album.id, "albumId");
    } catch (error) {
      starred.set(!next);
      toast(t(subsonicErrorKey(error) as MessageKey), undefined, "error");
    }
  }
  async function rate(value: number) {
    const client = servers.client();
    if (!client) return;
    const next = value === rating() ? 0 : value;
    const previous = rating();
    rating.set(next);
    try {
      await client.setRating(props.album.id, next);
    } catch (error) {
      rating.set(previous);
      toast(t(subsonicErrorKey(error) as MessageKey), undefined, "error");
    }
  }
  const allDownloaded = () =>
    props.songs.length > 0 && props.songs.every((song) => downloads.status(song)?.state === "done");

  return (
    <View class="flex-row items-center gap-1">
      <ActionIcon testID="album-star" label={t(starred() ? "action.unlike" : "action.like")} onPress={() => void toggleStar()}>
        <Icon name="Heart" size={18} filled={starred()} color={starred() ? "primary" : "foreground"} />
      </ActionIcon>
      <If when={downloads.available()}>
        <ActionIcon
          testID="download-all"
          label={t(allDownloaded() ? "download.allDownloaded" : "download.downloadAll")}
          disabled={!props.songs.length || allDownloaded()}
          onPress={() => downloads.download(props.songs)}
        >
          <Icon name={allDownloaded() ? "Check" : "Download"} size={18} color="foreground" />
        </ActionIcon>
      </If>
      <Dropdown
        testID="album-menu"
        accessibilityLabel={t("action.more")}
        class="size-9 items-center justify-center rounded-full hover:bg-muted/70 active:bg-muted"
        entries={[
          { id: "playNext", label: t("action.playNext"), icon: "ListEnd" },
          { id: "addToQueue", label: t("action.addToQueue"), icon: "ListPlus" },
          { id: "addToPlaylist", label: t("playlist.addTo.action"), icon: "ListMusic" },
          ...(props.album.artistId
            ? (["separator", { id: "artist", label: t("action.goToArtist"), icon: "MicVocal" }] as const)
            : []),
        ]}
        onSelect={(id) => {
          if (id === "playNext") player.playNext(props.songs);
          else if (id === "addToQueue") player.addToQueue(props.songs);
          else if (id === "addToPlaylist") playlists.openAddTo(props.songs);
          else if (id === "artist") openArtist(props.album.artistId!, props.album.artist ?? "");
        }}
      >
        <Icon name="Ellipsis" size={18} color="foreground" />
      </Dropdown>
      <View class="mx-3 h-6 w-px bg-border" />
      <View testID="album-rating" class="flex-row items-center" onMouseLeave={() => hoverRating.set(0)}>
        <Each of={[1, 2, 3, 4, 5]}>
          {(value) => (
            <Button
              accessibilityLabel={value() === 1 ? t("rating.oneStar") : t("rating.stars", { count: value() })}
              class="p-0.5"
              onMouseEnter={() => hoverRating.set(value())}
              onPress={() => void rate(value())}
            >
              <Icon
                name="Star"
                size={17}
                filled={value() <= (hoverRating() || rating())}
                color={value() <= (hoverRating() || rating()) ? "primary" : "muted-foreground"}
              />
            </Button>
          )}
        </Each>
      </View>
    </View>
  );
}

/** The album's artwork at full size over a dark backdrop; a press outside it, Escape or × closes it. */
export function CoverViewer(props: { open: boolean; coverArt?: string; title: string; onClose: () => void }) {
  const src = () => {
    return coverSource(props.coverArt, 1500);
  };
  /** As large as fits the window, keeping room around it. */
  const side = () => Math.max(200, Math.min(windowSize().width - 96, windowSize().height - titleBarHeight() - systemBarInsets().top - systemBarInsets().bottom - 128, 1000));
  return (
    <Dialog
      testID="cover-viewer"
      open={props.open}
      animation="fade"
      accessibilityLabel={props.title}
      onOpenChange={(event) => {
        if (!event.open) props.onClose();
      }}
      class="size-full items-center justify-center"
      style={centerBelowTitleBar()}
    >
      <TitleBarGap />
      <View
        class="bg-black/80"
        style={belowTitleBar()}
        focusable={false}
        onPress={() => props.onClose()}
      />
      <If when={src()} else={<Cover id={props.coverArt} size={1000} class="rounded-xl" />}>
        <Image
          src={src()}
          class="rounded-xl shadow-2xl"
          style={{ width: side(), height: side() }}
          accessibilityLabel={props.title}
        />
      </If>
      <Button
        testID="cover-viewer-close"
        accessibilityLabel={t("action.close")}
        style={{ top: titleBarHeight() + systemBarInsets().top + 16 }}
        class="absolute right-4 size-10 items-center justify-center rounded-full bg-white/10 hover:bg-white/20 active:bg-white/25"
        onPress={() => props.onClose()}
      >
        <Icon name="X" size={20} color="#ffffff" />
      </Button>
    </Dialog>
  );
}

function AlbumHeader(props: { album?: Album; songs: Song[]; discs: number }) {
  const player = usePlayer();
  const wide = () => horizontalSizeClass() === "regular";
  const album = () => props.album;
  const viewing = signal(false);
  const duration = () => album()?.duration ?? props.songs.reduce((sum, song) => sum + (song.duration ?? 0), 0);
  const play = (shuffle: boolean) => {
    const songs = shuffle ? shuffled(props.songs) : props.songs;
    if (songs.length) player.playNow(songs, 0, album()?.name);
  };

  const meta = () => {
    const parts: string[] = [];
    if (album()?.year) parts.push(String(album()!.year));
    parts.push(t("album.songCount", { count: album()?.songCount ?? props.songs.length }));
    if (duration()) parts.push(longTime(duration()));
    if (props.discs > 1) parts.push(t("album.discCount", { count: props.discs }));
    if (album()?.playCount) parts.push(t("album.playCount", { count: album()!.playCount! }));
    return parts;
  };

  return (
    <View class={wide() ? "flex-row items-center gap-8 px-2 pt-2 pb-6" : "items-center gap-3 px-1 pt-2 pb-4"}>
      <Button
        testID="album-cover"
        accessibilityLabel={album()?.name ?? ""}
        class="shrink-0 rounded-xl hover:opacity-90 active:scale-[0.98]"
        disabled={!album()?.coverArt}
        onPress={() => viewing.set(true)}
      >
        <Cover id={album()?.coverArt} size={600} class={wide() ? "size-56 rounded-xl shadow-xl" : "size-52 rounded-xl"} />
      </Button>
      <CoverViewer
        open={viewing()}
        coverArt={album()?.coverArt}
        title={album()?.name ?? ""}
        onClose={() => viewing.set(false)}
      />
      <View class={`min-w-0 gap-2 ${wide() ? "flex-1" : "items-center"}`}>
        <Text class="text-xs font-semibold text-muted-foreground">{t("album.label")}</Text>
        <Text
          testID="album-title"
          class={`font-extrabold text-foreground ${wide() ? "text-5xl leading-tight line-clamp-2" : "text-center text-2xl"}`}
        >
          {album()?.name ?? ""}
        </Text>
        <If
          when={album()?.artistId}
          else={<Text class="text-base font-semibold text-foreground">{album()?.artist ?? ""}</Text>}
        >
          <Button class={wide() ? "self-start" : "self-center"} onPress={() => openArtist(album()!.artistId!, album()?.artist ?? "")}>
            <Text class="text-base font-semibold text-foreground hover:underline">{album()?.artist ?? ""}</Text>
          </Button>
        </If>
        <View class={`flex-row flex-wrap items-center gap-2 ${wide() ? "" : "justify-center"}`}>
          <Each of={meta()}>
            {(part, index) => (
              <View class="flex-row items-center gap-2">
                <If when={index() > 0}>
                  <Dot />
                </If>
                <Text class="text-sm text-muted-foreground">{part()}</Text>
              </View>
            )}
          </Each>
        </View>
        <View class={`mt-3 flex-row flex-wrap items-center gap-2 ${wide() ? "" : "justify-center"}`}>
          <Button
            testID="album-play"
            class="flex-row items-center gap-2 rounded-full bg-primary px-6 py-2.5 hover:bg-primary/90 active:bg-primary/80"
            onPress={() => play(false)}
          >
            <Icon name="Play" size={16} filled color="primary-foreground" />
            <Text class="font-semibold text-primary-foreground">{t("album.playAll")}</Text>
          </Button>
          <Button
            testID="album-shuffle"
            class={`flex-row items-center gap-2 rounded-full border border-border px-5 py-2.5 hover:bg-muted/70 active:bg-muted ${
              isGlass() ? "bg-foreground/5" : "bg-card"
            }`}
            onPress={() => play(true)}
          >
            <Icon name="Shuffle" size={16} color="foreground" />
            <Text class="font-semibold text-foreground">{t("album.shufflePlay")}</Text>
          </Button>
          <If when={album() && wide()}>
            <View class="ml-2">
              <AlbumActions album={album()!} songs={props.songs} />
            </View>
          </If>
        </View>
        {/* Phones: heart, download, more and the stars on their own centered row. */}
        <If when={album() && !wide()}>
          <View class="items-center">
            <AlbumActions album={album()!} songs={props.songs} />
          </View>
        </If>
      </View>
    </View>
  );
}

/** A soft light in the artwork's main color, falling from the top of the page and fading out. */
export function AlbumGlow(props: { coverArt?: string }) {
  const color = useCoverColor(() => props.coverArt);
  const gradient = () => {
    const rgb = color();
    if (!rgb) return undefined;
    const at = (alpha: number) => `rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, ${alpha})`;
    const strength = isDark() ? 0.42 : 0.3;
    return `linear-gradient(to bottom, ${at(strength)} 0%, ${at(strength * 0.45)} 45%, ${at(0)} 100%)`;
  };
  return (
    <View
      testID="album-glow"
      class="absolute inset-x-0 top-0"
      style={{
        height: horizontalSizeClass() === "regular" ? 560 : 440,
        backgroundImage: gradient(),
        opacity: gradient() ? 1 : 0,
        pointerEvents: "none",
        transitionProperty: "opacity",
        transitionDuration: 600,
      }}
    />
  );
}

export type ReportGlowCover = (coverArt: string | undefined) => void;

/** Wide Liquid Glass renders this glow behind both panes rather than inside the detail pane. */
export function DetailGlow(props: { coverArt?: string; reportGlowCover?: ReportGlowCover }) {
  effect(() => props.reportGlowCover?.(props.coverArt));
  return (
    <If when={!props.reportGlowCover || !isGlass()}>
      <AlbumGlow coverArt={props.coverArt} />
    </If>
  );
}

export function AlbumPage(props: { id: string; topBar?: JSX.Element; reportGlowCover?: ReportGlowCover }) {
  const servers = useServers();
  const player = usePlayer();
  const data = resource(
    () => servers.client(),
    (client) => client.getAlbum(props.id),
  );
  const songs = () => data()?.songs ?? [];
  const discs = () => new Set(songs().map((song) => song.discNumber ?? 1)).size;
  const items = (): Item[] => {
    const list: Item[] = [];
    let disc: number | undefined;
    const showDiscs = discs() > 1;
    songs().forEach((song, index) => {
      const n = song.discNumber ?? 1;
      if (showDiscs && n !== disc) list.push({ kind: "disc", disc: n });
      disc = n;
      list.push({ kind: "song", song, index });
    });
    return list;
  };
  return (
    <View class={`relative flex-1 ${pageBgClass()}`}>
      <DetailGlow coverArt={data()?.album.coverArt} reportGlowCover={props.reportGlowCover} />
      <List
        testID="album-songs"
        each={items()}
        keyExtractor={(item) => (item.kind === "disc" ? `disc-${item.disc}` : item.song.id)}
        class="flex-1"
        contentClass={`pb-4 ${horizontalSizeClass() === "regular" ? "px-6" : "px-3"}`}
        contentInset={floatingScrollInset()}
        scrollbarInset={floatingScrollInset()}
        header={
          <View>
            <View class={horizontalSizeClass() === "regular" ? "-mx-6" : "-mx-3"}>{props.topBar}</View>
            <AlbumHeader album={data()?.album} songs={songs()} discs={discs()} />
          </View>
        }
      >
        {(item) => (
          <If
            when={item().kind === "song"}
            else={
              <View class="flex-row items-center gap-2 px-3 pt-4 pb-1">
                <Icon name="Disc3" size={14} color="muted-foreground" />
                <Text class="text-xs font-semibold text-muted-foreground">
                  {t("album.disc", { n: (item() as { disc: number }).disc })}
                </Text>
              </View>
            }
          >
            <TrackRow
              song={(item() as { song: Song }).song}
              index={(item() as { index: number }).index}
              inAlbum
              onPlay={() => player.playNow(songs(), (item() as { index: number }).index, data()?.album.name)}
            />
          </If>
        )}
      </List>
    </View>
  );
}
