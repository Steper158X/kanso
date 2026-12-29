import { computed, effect, openUrl, platform, signal, Text, View, windowSize, type ViewRef, type ViewStyle } from "nsh";
import { wideLayout } from "../lib/layout";
import { Button } from "./button";
import { t } from "../i18n";
import { formatTime } from "../lib/format";
import { glassBarStyle, glassPanelStyle, glassPrimaryButtonStyle, isDark, isGlass } from "../lib/glass";
import { openAlbum, openArtist } from "../navigation";
import { usePlayer } from "../player/store";
import { playerLayout } from "../state/settings";
import { RangeSlider } from "./controls";
import { Cover } from "./cover";
import { Icon, type IconName } from "./icon";
import { Animate, enterFrom, pop } from "./motion";
import { nowPlayingPanel } from "./now-playing";
import { SleepTimerControl } from "./sleep-timer";
import { toggleStar, TrackMenu } from "./track-menu";
import { artistLine } from "./track-row";

const measuredFloatingHeight = signal(0);

/** Vertical space reserved for a floating player bar (its height plus top/bottom gaps). */
export function playerBarSpace(): number {
  const player = usePlayer();
  if ((!player.current() && !player.station()) || playerLayout() !== "floating") return 0;
  const regular = wideLayout();
  const gap = regular ? 12 : 8;
  return (measuredFloatingHeight() || (regular ? 88 : 66)) + gap * 2;
}

/** Bottom inset for vertical scrollers so content clears the floating player bar. */
export function floatingScrollInset(): { bottom: number } {
  return { bottom: playerBarSpace() };
}

function BarIconButton(props: {
  testID?: string;
  icon: IconName;
  size?: number;
  label: string;
  active?: boolean;
  filled?: boolean;
  disabled?: boolean;
  onPress: () => void;
}) {
  return (
    <Button
      testID={props.testID}
      accessibilityLabel={props.label}
      selected={props.active}
      disabled={props.disabled}
      class="rounded-md p-1.5 hover:bg-muted/70 active:bg-muted disabled:opacity-40"
      onPress={props.onPress}
    >
      <Icon
        name={props.icon}
        size={props.size ?? 17}
        filled={props.filled}
        color={props.active ? "primary" : "muted-foreground"}
      />
    </Button>
  );
}

/** Where the panels layout puts the bar: its distance from the window's sides, and whether it is in the middle panel. */
export interface BarInsets {
  left: number;
  right: number;
  inPanel: boolean;
}

/**
 * How much of the song bar fits. The panels layout's bar is as wide as the middle panel, so it gives
 * up its less used controls as that narrows; all of them are back over the full-screen player.
 */
type BarRoom = "full" | "medium" | "small" | "tiny";

function barRoom(insets?: BarInsets): BarRoom {
  if (!insets) return "full";
  const width = windowSize().width - insets.left - insets.right;
  return width >= 820 ? "full" : width >= 640 ? "medium" : width >= 400 ? "small" : "tiny";
}

/** Glides the bar along when the panels around it open, close or resize; a window resize moves it at once. */
function glideWithPanels(insets: () => BarInsets | undefined, bar: () => ViewRef | undefined) {
  const place = computed(() => {
    const at = insets();
    return at ? `${at.left}:${at.right}` : "";
  });
  effect(() => {
    if (place()) bar()?.animateLayout({ type: "bezier", bezier: [0.22, 1, 0.36, 1], duration: 320 });
  });
}

/** The bar's frame: docked along the bottom, or floating above the content. */
function barClass(insets?: BarInsets) {
  const floating = playerLayout() === "floating";
  if (!floating) {
    return `shrink-0 border-t border-border px-4 pt-4 pb-[calc(env(safe-area-inset-bottom)+1rem)] ${isGlass() ? "" : "bg-card"}`;
  }
  const surface = isGlass()
    ? ""
    : platform.os === "linux"
      ? `border-border ${insets ? "bg-popover" : "bg-card"}`
      : insets
        ? "border-border bg-popover/80 hover:bg-popover/90"
        : "border-border/60 bg-card/85 hover:border-border hover:bg-card/95";
  if (insets) {
    // In the middle panel it clears the space below the panel too.
    const bottom = insets.inPanel
      ? "mb-[calc(env(safe-area-inset-bottom)+1.25rem)]"
      : "mb-[calc(env(safe-area-inset-bottom)+0.75rem)]";
    return `absolute bottom-0 ${bottom} z-10 rounded-[36px] border py-2.5 pl-3.5 pr-5 ${surface}`;
  }
  if (wideLayout()) {
    return `absolute inset-x-3 bottom-0 mb-[calc(env(safe-area-inset-bottom)+0.75rem)] z-10 rounded-2xl border px-4 py-3.5 ${surface}`;
  }
  return `absolute inset-x-2 bottom-2 z-10 overflow-hidden rounded-2xl border ${surface}`;
}

function barStyle(insets?: BarInsets): ViewStyle | undefined {
  const surface = surfaceStyle();
  return insets ? { ...surface, left: insets.left, right: insets.right } : surface;
}

function surfaceStyle(): ViewStyle | undefined {
  if (playerLayout() !== "floating") return glassBarStyle();
  if (isGlass()) return glassPanelStyle();
  return {
    backdropFilter: platform.os === "linux" ? undefined : "blur(24px) saturate(150%)",
    boxShadow: [
      {
        x: 0,
        y: 12,
        blur: 32,
        spread: -6,
        color: isDark() ? "oklch(0 0 0 / 45%)" : "oklch(0.2 0.02 286 / 18%)",
      },
    ],
  };
}

function measureBar(height: number) {
  if (playerLayout() !== "floating" || height <= 0) return;
  const rounded = Math.ceil(height);
  if (rounded !== measuredFloatingHeight()) measuredFloatingHeight.set(rounded);
}

function volumeIcon(): IconName {
  const { muted, volume } = usePlayer().state();
  if (muted || volume === 0) return "VolumeX";
  return volume < 0.5 ? "Volume1" : "Volume2";
}

/** Mute and the volume slider, on wide windows; `compact` leaves only mute. */
function VolumeControls(props: { compact?: boolean }) {
  const player = usePlayer();
  return (
    <View class="ml-1 flex-row items-center gap-1.5">
      <BarIconButton
        testID="player-mute"
        icon={volumeIcon()}
        size={17}
        label={t(player.state().muted ? "action.unmute" : "action.mute")}
        onPress={() => player.toggleMute()}
      />
      <If when={!props.compact}>
        <RangeSlider
          testID="player-volume"
          compact
          accessibilityLabel={t("action.volume")}
          class={windowSize().width >= 840 ? "w-24" : "w-16"}
          max={1}
          step={0.01}
          value={player.state().muted ? 0 : player.state().volume}
          onChange={(value) => player.setVolume(value)}
        />
      </If>
    </View>
  );
}

function LiveBadge() {
  return (
    <View testID="station-live" class="flex-row items-center gap-1 rounded-full bg-destructive/15 px-2 py-0.5">
      <View class="size-1.5 rounded-full bg-destructive" />
      <Text class="text-[10px] font-semibold uppercase text-destructive">{t("stations.liveBadge")}</Text>
    </View>
  );
}

/**
 * The bar while an internet radio station plays: its name, live, play/pause
 * and stop. A live stream has no length, so there is no seek bar, no next or
 * previous, and none of a song's actions.
 */
function StationBar(props: { insets?: BarInsets }) {
  const player = usePlayer();
  const room = () => barRoom(props.insets);
  let bar: ViewRef | undefined;
  glideWithPanels(() => props.insets, () => bar);
  const station = () => player.station();
  const status = () =>
    player.state().error ?? (player.state().loading ? t("stations.connecting") : t("stations.live"));
  const toggle = (size: number, extra: string) => (
    <Button
      testID="player-toggle"
      accessibilityLabel={player.playing() ? t("action.pause") : t("action.play")}
      class={`items-center justify-center rounded-full bg-primary active:scale-95 ${extra}`}
      style={glassPrimaryButtonStyle()}
      onPress={() => player.toggle()}
    >
      <Icon
        name={player.playing() ? "Pause" : "Play"}
        size={size}
        color="primary-foreground"
        filled
        class={player.playing() ? undefined : "ml-0.5"}
      />
    </Button>
  );
  return (
    <View
      ref={(node) => (bar = node)}
      testID="player-bar"
      class={barClass(props.insets)}
      style={barStyle(props.insets)}
      onLayout={({ bounds }) => measureBar(bounds.size.height)}
    >
      <View class={`flex-row items-center gap-3 ${wideLayout() ? "" : "px-3.5 py-2.5"}`}>
        <View class={`${wideLayout() ? "size-12" : "size-11"} items-center justify-center rounded-md bg-muted`}>
          <Icon name="Radio" size={22} color="primary" />
        </View>
        <View class="min-w-0 flex-1 gap-0.5">
          <View class="flex-row items-center gap-2">
            <Text testID="station-title" class="line-clamp-1 shrink text-sm font-semibold text-foreground">
              {station()?.name ?? ""}
            </Text>
            <If when={!player.state().error}>
              <LiveBadge />
            </If>
          </View>
          <Text class={`line-clamp-1 text-xs ${player.state().error ? "text-destructive" : "text-muted-foreground"}`}>
            {status()}
          </Text>
        </View>
        <If when={wideLayout() && station()?.homePageUrl}>
          <BarIconButton
            testID="station-homepage"
            icon="ExternalLink"
            size={16}
            label={t("stations.openHomepage")}
            onPress={() => void openUrl(station()!.homePageUrl!)}
          />
        </If>
        {toggle(wideLayout() ? 16 : 18, wideLayout() ? "size-9" : "size-10")}
        <Button
          testID="player-stop"
          accessibilityLabel={t("stations.stop")}
          class="size-9 items-center justify-center rounded-full hover:bg-muted/70 active:bg-muted"
          onPress={() => player.stopStation()}
        >
          <Icon name="Square" size={13} filled color={wideLayout() ? "muted-foreground" : "foreground"} />
        </Button>
        <If when={wideLayout() && (room() === "full" || room() === "medium")}>
          <View class="flex-1 flex-row items-center justify-end gap-1">
            <SleepTimerControl />
            <VolumeControls compact={room() !== "full"} />
          </View>
        </If>
      </View>
    </View>
  );
}

/** The bottom bar: a station's live bar, or the song bar. */
export function PlayerBar(props: { insets?: BarInsets }) {
  const player = usePlayer();
  return (
    <If when={player.station()} else={<SongBar insets={props.insets} />}>
      <StationBar insets={props.insets} />
    </If>
  );
}

/** The song bar: 3-column desktop controls (info/actions, transport/seek, utilities/volume) or compact floating bar. */
function SongBar(props: { insets?: BarInsets }) {
  const player = usePlayer();
  const room = computed(() => barRoom(props.insets));
  const small = () => room() === "small" || room() === "tiny";
  const coverClass = () => `size-12 ${props.insets ? "rounded-full" : "rounded-md"}`;
  let bar: ViewRef | undefined;
  glideWithPanels(() => props.insets, () => bar);
  const drag = signal<number | null>(null);
  const likeBusy = signal(false);

  const floating = () => playerLayout() === "floating";
  const regular = () => wideLayout();
  const track = () => player.current();
  const duration = () => player.duration() || track()?.duration || 0;
  const position = () => drag() ?? player.position();
  const progressPct = () => (duration() > 0 ? Math.min(100, Math.max(0, (position() / duration()) * 100)) : 0);
  const queueShown = () => (player.nowPlayingOpen() ? nowPlayingPanel() === "queue" : player.queueOpen());
  const starred = () => (track() ? player.isStarred(track()!) : false);

  function onLike() {
    const current = track();
    if (!current || likeBusy()) return;
    likeBusy.set(true);
    void toggleStar(current).finally(() => likeBusy.set(false));
  }

  return (
    <If when={player.current()}>
      <View
        ref={(node) => (bar = node)}
        testID="player-bar"
        class={barClass(props.insets)}
        style={barStyle(props.insets)}
        onLayout={({ bounds }) => measureBar(bounds.size.height)}
      >
        <If
          when={regular()}
          else={
            <View>
              <View class="flex-row items-center gap-3 px-3.5 py-2.5">
                <Button
                  testID="player-open"
                  accessibilityLabel={t("player.openFullscreen")}
                  class="min-w-0 flex-1 flex-row items-center gap-3"
                  onPress={() => {
                    player.setLyricsOpen(false);
                    player.setNowPlayingOpen(true);
                  }}
                >
                  <Animate motion={enterFrom({ scale: 0.85 })} replayOn={() => track()?.id}>
                    <Cover id={track()?.coverArt} size={120} class="size-11 rounded-md" />
                  </Animate>
                  <Animate motion={enterFrom({ x: 16 })} replayOn={() => track()?.id} class="min-w-0 flex-1 gap-0.5">
                    <Text class="line-clamp-1 text-sm font-medium text-foreground">{track()?.title ?? ""}</Text>
                    <Text class={`line-clamp-1 text-xs ${player.state().error ? "text-destructive" : "text-muted-foreground"}`}>
                      {player.state().error ?? (track() ? artistLine(track()!) : "")}
                    </Text>
                  </Animate>
                </Button>
                <Button
                  testID="player-toggle"
                  accessibilityLabel={player.playing() ? t("action.pause") : t("action.play")}
                  class="size-10 items-center justify-center rounded-full bg-primary active:scale-95"
                  style={glassPrimaryButtonStyle()}
                  onPress={() => player.toggle()}
                >
                  <Icon
                    name={player.playing() ? "Pause" : "Play"}
                    size={18}
                    color="primary-foreground"
                    filled
                    class={player.playing() ? undefined : "ml-0.5"}
                  />
                </Button>
                <Button
                  testID="player-next"
                  accessibilityLabel={t("action.next")}
                  class="size-9 items-center justify-center rounded-full active:bg-muted"
                  onPress={() => player.next()}
                >
                  <Icon name="SkipForward" size={20} filled color="foreground" />
                </Button>
              </View>
              <View class="h-0.5 w-full bg-foreground/10">
                <View class="h-full bg-primary" style={{ width: `${progressPct()}%` }} />
              </View>
            </View>
          }
        >
          <View class="flex-row items-center gap-4">
            <View class="min-w-0 flex-1 flex-row items-center gap-2.5">
              <Button
                testID="player-open"
                accessibilityLabel={t(player.nowPlayingOpen() ? "action.close" : "player.openFullscreen")}
                class="shrink-0 rounded-md"
                onPress={() => {
                  player.setLyricsOpen(false);
                  player.setNowPlayingOpen(!player.nowPlayingOpen());
                }}
              >
                <Animate motion={enterFrom({ scale: 0.85 })} replayOn={() => track()?.id}>
                  <Cover id={track()?.coverArt} size={120} class={coverClass()} />
                </Animate>
              </Button>
              <If when={room() !== "tiny"}>
                <Animate motion={enterFrom({ x: 16 })} replayOn={() => track()?.id} class="min-w-0 shrink gap-0.5">
                  <If
                    when={track()?.albumId}
                    else={<Text class="line-clamp-1 text-sm font-semibold text-foreground">{track()?.title ?? ""}</Text>}
                  >
                    <Button
                      class="min-w-0 items-start"
                      onPress={() => {
                        const current = track();
                        if (current?.albumId) openAlbum(current.albumId, current.album ?? current.title);
                      }}
                    >
                      <Text class="line-clamp-1 text-sm font-semibold text-foreground hover:text-primary">
                        {track()?.title ?? ""}
                      </Text>
                    </Button>
                  </If>
                  <If
                    when={!player.state().error}
                    else={<Text class="line-clamp-1 text-xs text-destructive">{player.state().error}</Text>}
                  >
                    <If
                      when={track()?.artistId}
                      else={
                        <Text class="line-clamp-1 text-xs text-muted-foreground">
                          {track() ? artistLine(track()!) : ""}
                        </Text>
                      }
                    >
                      <Button
                        class="min-w-0 items-start"
                        onPress={() => {
                          const current = track();
                          if (current?.artistId) openArtist(current.artistId, artistLine(current));
                        }}
                      >
                        <Text class="line-clamp-1 text-xs text-muted-foreground hover:text-foreground">
                          {track() ? artistLine(track()!) : ""}
                        </Text>
                      </Button>
                    </If>
                  </If>
                </Animate>
              </If>
              <If when={track() && room() === "full"}>
                <TrackMenu
                  testID="player-menu"
                  icon="EllipsisVertical"
                  size={16}
                  class="shrink-0 p-1.5"
                  song={track()!}
                  onPlay={() => (player.playing() ? player.seek(0) : player.play())}
                />
              </If>
              <If when={!small()}>
                <Button
                  testID="player-like"
                  selected={starred()}
                  busy={likeBusy()}
                  accessibilityLabel={t(starred() ? "action.unlike" : "action.like")}
                  class="shrink-0 rounded-md p-1.5 hover:bg-muted/70 active:bg-muted"
                  onPress={onLike}
                >
                  <Icon
                    name="Heart"
                    size={17}
                    filled={starred()}
                    color={starred() ? "primary" : "muted-foreground"}
                  />
                </Button>
              </If>
            </View>

            <View class="min-w-0 flex-[1.4] max-w-[560px] items-center gap-1">
              <View class="flex-row items-center justify-center gap-1">
                <If when={room() === "full"}>
                  <BarIconButton
                    testID="player-stop"
                    icon="Square"
                    size={13}
                    filled
                    label={t("action.stop")}
                    onPress={() => player.stop()}
                  />
                </If>
                <If when={!small()}>
                  <BarIconButton
                    testID="player-shuffle"
                    icon="Shuffle"
                    size={16}
                    active={player.state().shuffle}
                    label={t("action.shuffle")}
                    onPress={() => player.toggleShuffle()}
                  />
                </If>
                <BarIconButton
                  testID="player-prev"
                  icon="SkipBack"
                  size={17}
                  filled
                  label={t("action.previous")}
                  onPress={() => player.previous()}
                />
                <Button
                  testID="player-toggle"
                  accessibilityLabel={player.playing() ? t("action.pause") : t("action.play")}
                  class="mx-1.5 size-9 items-center justify-center rounded-full bg-primary hover:opacity-95 active:scale-95"
                  style={glassPrimaryButtonStyle()}
                  onPress={() => player.toggle()}
                >
                  <Icon
                    name={player.playing() ? "Pause" : "Play"}
                    size={16}
                    color="primary-foreground"
                    filled
                    class={player.playing() ? undefined : "ml-0.5"}
                  />
                </Button>
                <BarIconButton
                  testID="player-next"
                  icon="SkipForward"
                  size={17}
                  filled
                  label={t("action.next")}
                  onPress={() => player.next()}
                />
                <If when={!small()}>
                  <BarIconButton
                    testID="player-repeat"
                    icon={player.state().repeat === "one" ? "Repeat1" : "Repeat"}
                    size={16}
                    active={player.state().repeat !== "off"}
                    label={t("action.repeat")}
                    onPress={() => player.cycleRepeat()}
                  />
                </If>
                <If when={room() === "full"}>
                  <BarIconButton
                    testID="player-automix"
                    icon="Infinity"
                    size={17}
                    active={player.state().radio}
                    label={t("action.autoMix")}
                    onPress={() => {
                      const current = track();
                      if (player.state().radio) player.stopRadio();
                      else if (current) player.startRadio(current);
                    }}
                  />
                </If>
              </View>
              <View class="w-full flex-row items-center gap-2.5">
                <Text
                  class="w-9 text-right text-[11px] text-muted-foreground"
                  style={{ fontVariant: ["tabular-nums"] }}
                >
                  {formatTime(position())}
                </Text>
                <RangeSlider
                  testID="player-seek"
                  compact
                  accessibilityLabel={t("player.nowPlaying")}
                  class="flex-1"
                  max={Math.max(duration(), 1)}
                  step={1}
                  disabled={duration() === 0}
                  value={position()}
                  onChange={(value) => drag.set(value)}
                  onChangeEnd={(value) => {
                    player.seek(value);
                    drag.set(null);
                  }}
                />
                <Text
                  class="w-9 text-left text-[11px] text-muted-foreground"
                  style={{ fontVariant: ["tabular-nums"] }}
                >
                  {formatTime(duration())}
                </Text>
              </View>
            </View>

            <View class={`min-w-0 flex-row items-center justify-end gap-1 ${small() ? "shrink-0" : "flex-1"}`}>
              <If when={!small()}>
                <SleepTimerControl />
              </If>
              <If when={room() !== "tiny"}>
                <BarIconButton
                  testID="player-lyrics"
                  icon="MicVocal"
                  size={17}
                  active={player.lyricsOpen() && player.nowPlayingOpen()}
                  label={t("player.lyrics")}
                  onPress={() => player.toggleLyrics()}
                />
              </If>
              <Button
                testID="player-queue"
                selected={queueShown()}
                accessibilityLabel={t("player.queue")}
                class="relative rounded-md p-1.5 hover:bg-muted/70 active:bg-muted"
                onPress={() => {
                  if (player.nowPlayingOpen()) {
                    const next = nowPlayingPanel() === "queue" ? "cover" : "queue";
                    player.setLyricsOpen(false);
                    nowPlayingPanel.set(next);
                  } else {
                    player.setQueueOpen(!player.queueOpen());
                  }
                }}
              >
                <Icon
                  name="ListMusic"
                  size={17}
                  color={queueShown() ? "primary" : "muted-foreground"}
                />
                <If when={player.queue().length > 0}>
                  <Animate
                    testID="player-queue-count"
                    motion={pop}
                    replayOn={() => player.queue().length}
                    class="absolute -right-1 -top-1 min-w-4 items-center justify-center rounded-full bg-primary px-1 py-0.5"
                  >
                    <Text class="text-[9px] font-semibold text-primary-foreground">
                      {String(player.queue().length)}
                    </Text>
                  </Animate>
                </If>
              </Button>
              <If when={!small()}>
                <VolumeControls compact={room() !== "full"} />
              </If>
            </View>
          </View>
        </If>
      </View>
    </If>
  );
}
