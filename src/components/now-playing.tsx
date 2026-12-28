import { computed, createMotion, effect, fontScale, Image, List, platform, signal, Scroll, Text, untracked, View, windowSize, type ViewStyle, type JSX } from "nsh";
import { wideLayout } from "../lib/layout";
import { Dialog } from "nsh/base";
import { Button } from "./button";
import { RangeSlider } from "./controls";
import { Dropdown, type DropdownEntry } from "./dropdown";
import { ReorderList } from "./reorder-list";
import { TrackMenu } from "./track-menu";
import { LikeButton } from "./track-row";
import { t } from "../i18n";
import { useCoverColor } from "../lib/cover-color";
import { glassPanelStyle, isGlass } from "../lib/glass";
import { formatTime } from "../lib/format";
import { keyed } from "../lib/keyed";
import { presence } from "../lib/motion";
import type { Lyrics, Song } from "../lib/types";
import { fetchLrclib } from "../lib/lrclib";
import { fetchNetease } from "../lib/netease";
import { activeLine, loadLyrics, withPhonetics, type LyricsProvider } from "../player/lyrics";
import { usePlayer } from "../player/store";
import { useServers } from "../state/servers";
import { bigCoverTitle, LYRICS_BLUR_MAX, lyricsBlur, lyricsBlurSmooth, lyricsMode, lrclibLyrics, neteaseLyrics, nowPlayingStyle, phoneticLyrics } from "../state/settings";
import { karaokeWords, lyricsDisplay } from "../lib/karaoke";
import { Cover, coverSource, TiltCover } from "./cover";
import { Animate, enterFrom } from "./motion";
import { Icon, type IconName } from "./icon";
import { EqualizerControl } from "./equalizer";
import { SleepTimerControl } from "./sleep-timer";
import { belowTitleBar, TitleBarGap } from "./title-bar";
import { openArtist } from "../navigation";

function IconButton(props: {
  icon: IconName;
  label: string;
  onPress: () => void;
  active?: boolean;
  size?: number;
  testID?: string;
}) {
  return (
    <Button
      testID={props.testID}
      accessibilityLabel={props.label}
      selected={props.active}
      class="size-12 items-center justify-center rounded-full active:bg-muted"
      onPress={props.onPress}
    >
      <Icon name={props.icon} size={props.size ?? 22} color={props.active ? "primary" : "foreground"} />
    </Button>
  );
}

/**
 * The largest square that fits the space it is given (never past `max`), so the artwork shrinks with
 * the window instead of being cut off at the top or bottom.
 */
function FitSquare(props: {
  max: number;
  /** Height kept for what is drawn with the square (a title under it). */
  reserve?: number;
  class?: string;
  children: (side: number) => JSX.Element;
}) {
  const area = signal({ width: 0, height: 0 });
  const side = () =>
    Math.max(0, Math.floor(Math.min(area().width, area().height - (props.reserve ?? 0), props.max)));
  return (
    <View
      class={`min-h-0 w-full flex-1 items-center justify-center ${props.class ?? ""}`}
      onLayout={({ bounds }) => {
        const next = { width: Math.round(bounds.size.width), height: Math.round(bounds.size.height) };
        if (next.width !== area().width || next.height !== area().height) area.set(next);
      }}
    >
      <If when={side() > 0}>{props.children(side())}</If>
    </View>
  );
}

/** Room around each lyric line for its blur to fade out in: a bit over twice the strongest blur. */
const BLUR_ROOM = LYRICS_BLUR_MAX.strong * 2 + 4;
/** How far from the top and bottom of the lyrics lines start fading out, in px. */
const EDGE_FADE = 72;
/**
 * How early a synced line becomes the sung one, in seconds. The position arrives about 4 times a
 * second, and the glide to the next line takes a moment, so without a lead the lyrics trail the voice.
 */
const LYRICS_LEAD = 0.35;
/** How early a timed word lights up, in seconds: words have no glide to wait for, only the frame. */
const WORD_LEAD = 0.05;

/** The current song's lyrics, following playback. */
export function LyricsView(props: { large?: boolean; compact?: boolean }) {
  const player = usePlayer();
  const servers = useServers();
  /** What the lyrics are looked up for: a new one for each song, server or provider change. */
  const lookup = computed(() => ({
    song: player.current(),
    client: servers.client(),
    lrclib: lrclibLyrics(),
    netease: neteaseLyrics(),
  }));
  /** `undefined` while they load (back to it for each new lookup), `null` when there are none. */
  const lyrics = keyed<unknown, Lyrics | null | undefined>(lookup, () => undefined);
  const phonetics = keyed<unknown, Lyrics | null>(lyrics, () => null);
  const readings = () => (phoneticLyrics() ? phonetics() : null);

  effect(() => {
    const key = lookup();
    const { song, client } = key;
    const providers: LyricsProvider[] = [];
    if (key.lrclib) providers.push({ id: "lrclib", find: (song) => fetchLrclib(song) });
    if (key.netease) providers.push({ id: "netease", find: (song) => fetchNetease(song) });
    if (!song || !client) return;
    let stale = false;
    void loadLyrics(client, song, providers).then(
      (found) => { if (!stale) lyrics.set(found, key); },
      () => { if (!stale) lyrics.set(null, key); },
    );
    return () => { stale = true; };
  });

  effect(() => {
    const found = lyrics();
    const enabled = phoneticLyrics();
    if (!found || !enabled) return;
    let stale = false;
    // Give plain lyrics a frame before loading or running the Japanese tokenizer.
    let frame = requestAnimationFrame(() => {
      frame = requestAnimationFrame(() => {
        void withPhonetics(found).then(
          (result) => { if (!stale) phonetics.set(result, found); },
          () => {},
        );
      });
    });
    return () => {
      stale = true;
      cancelAnimationFrame(frame);
    };
  });

  /**
   * How the lyrics show: the chosen mode, as far as their timing goes. Karaoke without word timings
   * lights whole lines; lyrics without line timestamps are static.
   */
  const display = computed(() => lyricsDisplay(lyrics(), lyricsMode()));
  /**
   * Synced lyrics that follow playback: the sung line lit and kept in the middle. Static shows them
   * as plain text instead, without highlights, auto-scroll or transitions.
   */
  const animated = () => display() !== "static";
  // A computed, so the per-line styles below only run again when the sung
  // line changes, not on every progress tick.
  const active = computed(() => {
    const current = lyrics();
    return animated() && current ? activeLine(current.lines, player.position() + LYRICS_LEAD) : -1;
  });
  /** The sung line's words to light one by one: karaoke only, and only with the source's word timings. */
  const sungWords = computed(() => {
    const current = lyrics();
    return current && display() === "karaoke" ? karaokeWords(current.lines, active()) : undefined;
  });
  /**
   * The playback position, advanced every frame while the sung line has words to light: the player
   * reports it about 4 times a second, too coarse to light words as they are sung.
   */
  const timedWords = computed(() => Boolean(sungWords()));
  /** The position advanced by frames since the player last reported `player.position()`. */
  const framed = keyed<number, number | null>(() => player.position(), () => null);
  const clock = () => (player.playing() && timedWords() ? (framed() ?? player.position()) : player.position());
  effect(() => {
    const position = player.position();
    if (!player.playing() || !timedWords()) return;
    const from = performance.now();
    let frame = requestAnimationFrame(function tick() {
      framed.set(position + (performance.now() - from) / 1000, position);
      frame = requestAnimationFrame(tick);
    });
    return () => cancelAnimationFrame(frame);
  });
  /** How many words of the sung line have started; a computed, so spans restyle once per word. */
  const litWords = computed(() => {
    const words = sungWords();
    if (!words) return 0;
    const now = clock() + WORD_LEAD;
    let count = 0;
    while (count < words.length && words[count].start <= now) count += 1;
    return count;
  });
  /** Synced lyrics before their first line: every line waits, dimmed. */
  const waiting = () => animated() && active() < 0;
  /** The pointer is over the lyrics: every line is sharp. */
  const hovered = signal(false);
  /** The line under the pointer, or -1: while hovering, only it and the sung line are drawn at full brightness. */
  const hoveredLine = signal(-1);
  /** Blur of a line, in px: none on the sung line, while hovered, or for unsynced lyrics. */
  const blurOf = (index: number) => {
    const max = LYRICS_BLUR_MAX[lyricsBlur()];
    const current = active();
    if (!max || current < 0 || index === current || hovered()) return 0;
    if (!lyricsBlurSmooth()) return max;
    return Math.min(max, (Math.abs(index - current) * max) / 3);
  };

  /**
   * Lines fade out toward the top and bottom of the lyrics, so one that slides past an edge is
   * already gone instead of cut straight across, blur and all. (A mask would do this, but masks
   * are not drawn on Windows.) Synced lyrics only: unsynced ones scroll normally.
   */
  const edgeFade = (index: number) => {
    const frame = lineFrames()[index];
    const height = viewport();
    if (!animated() || !frame || !height) return 1;
    const top = frame.y - shift();
    const bottom = height - (frame.y + frame.height - shift());
    return Math.min(1, Math.max(0, Math.min(top, bottom) / EDGE_FADE));
  };

  /** Each line eases between sung and not sung: blur, brightness and a slight lift in size. */
  const lineStyle = (index: number): ViewStyle => {
    // Static: every line plain and still, the same size and place as when animated.
    if (display() === "static") return { padding: BLUR_ROOM, margin: -BLUR_ROOM };
    const current = active();
    const sung = index === current;
    const near = current >= 0 && Math.abs(index - current) === 1;
    return {
      // A blur is cut at the view's edges, which shows as a box around the line: pad the view so
      // the blur fades out inside it, and pull it back by as much so the layout does not move.
      padding: BLUR_ROOM,
      margin: -BLUR_ROOM,
      filter: `blur(${blurOf(index)}px)`,
      opacity: (hovered()
        ? sung || index === hoveredLine() ? 1 : 0.4
        : sung || (current < 0 && !waiting()) ? 1 : near ? 0.6 : 0.4) * edgeFade(index),
      transform: [{ scale: sung && props.large ? 1.04 : 1 }],
      transformOrigin: "left center",
      transitionProperty: "filter, opacity, transform",
      transitionDuration: 450,
      transitionTimingFunction: "cubic-bezier(0.22, 1, 0.36, 1)",
    };
  };

  // Keep the sung line in the vertical middle of the lyrics.
  const viewport = signal(0);
  /** Each line's top and height in the scrolled content, for the lyrics shown (none for new ones). */
  const lineFrames = keyed<unknown, Record<number, { y: number; height: number }>>(lyrics, () => ({}));
  /** The lyrics the gathered reports are for. */
  let pendingFor: unknown;
  // Every line reports its layout at once when lyrics open; gather the reports
  // and apply them in one update instead of one copy and restyle per line.
  let pendingFrames: Record<number, { y: number; height: number }> | null = null;
  const measureLine = (index: number, y: number, height: number) => {
    const known = (pendingFrames ?? lineFrames())[index];
    if (known && known.y === y && known.height === height) return;
    if (!pendingFrames) {
      pendingFrames = { ...lineFrames() };
      pendingFor = untracked(lyrics);
      void Promise.resolve().then(() => {
        const frames = pendingFrames;
        pendingFrames = null;
        if (frames) lineFrames.set(frames, pendingFor);
      });
    }
    pendingFrames[index] = { y, height };
  };
  /** Wheel scrolling by the user while the pointer is over the lyrics, in px; the next line resets it. */
  const manual = keyed<unknown, number>(
    // A new key each time the sung line changes, so coming back to a line starts it at 0 too.
    computed(() => ({ line: active() })),
    () => 0,
  );
  /** Off until the first line is placed, so opening the lyrics does not slide in from the top. */
  const animate = keyed<unknown, boolean>(lyrics, () => false);
  effect(() => {
    lyrics();
    pendingFrames = null;
  });
  /** The shift that puts a line's middle in the vertical middle of the lyrics. */
  const centerOf = (frame: { y: number; height: number }) => frame.y + frame.height / 2 - viewport() / 2;
  /**
   * Keeps a wheel offset within the lyrics: scrolling stops once the first line reaches the middle
   * going up, or the last line going down, instead of sliding off into empty space.
   */
  const clampManual = (offset: number) => {
    const frames = lineFrames();
    const frame = frames[Math.max(0, active())];
    const count = lyrics()?.lines.length ?? 0;
    const first = frames[0];
    const last = frames[count - 1];
    if (!frame || !first || !last) return 0;
    const base = centerOf(frame);
    return Math.min(centerOf(last) - base, Math.max(centerOf(first) - base, offset));
  };
  /** How far the lines move up so the sung line sits in the vertical middle. */
  const shift = () => {
    const frame = lineFrames()[Math.max(0, active())];
    if (!frame) return 0;
    return centerOf(frame) + clampManual(manual());
  };
  effect(() => {
    if (animate() || !lineFrames()[Math.max(0, active())] || !viewport()) return;
    const shown = lyrics();
    setTimeout(() => animate.set(true, shown), 50);
  });

  // Side padding of at least BLUR_ROOM: a blurred line reaches that far past its text, and the lyrics clip at their edges.
  const lineClass = props.large ? "gap-5 px-6" : props.compact ? "gap-4 px-5" : "gap-3 px-6";
  const lines = () => (
    <Each of={lyrics()?.lines ?? []}>
      {(line, index) => {
        const reading = () => readings()?.lines[index()]?.phonetic ?? line().phonetic;
        return <View
          testID={`lyrics-line-${index()}`}
          class={line().start !== undefined ? "cursor-pointer" : undefined}
          style={lineStyle(index())}
          onMouseEnter={() => hoveredLine.set(index())}
          onMouseLeave={() => { if (hoveredLine() === index()) hoveredLine.set(-1); }}
          onLayout={({ bounds }) => measureLine(index(), bounds.origin.y, bounds.size.height)}
          onPress={() => {
            const start = line().start;
            if (start !== undefined) player.seek(start);
          }}
        >
          <Text
            class={`${props.large ? "text-3xl" : props.compact ? "text-2xl" : "text-xl"} font-semibold ${
              index() === active() || (active() < 0 && !waiting()) ? "text-foreground" : "text-foreground/90"
            }`}
          >
            <If when={index() === active() && sungWords()} else={line().value}>
              {sungWords()!.map((word, position) => (
                <Text class={position < litWords() ? "text-foreground" : "text-foreground/40"}>{word.text}</Text>
              ))}
            </If>
          </Text>
          <If when={reading()}>
            <Text class="text-sm text-muted-foreground">{reading()}</Text>
          </If>
        </View>;
      }}
    </Each>
  );

  return (
    <View class="flex-1" onMouseEnter={() => hovered.set(true)} onMouseLeave={() => hovered.set(false)}>
      <If when={lyrics() !== undefined} else={<Text class="m-auto text-muted-foreground">{t("player.lyricsLoading")}</Text>}>
        <If when={lyrics()?.lines.length} else={<Text class="m-auto text-muted-foreground">{t("player.lyricsEmpty")}</Text>}>
          <If
            when={animated()}
            else={
              <Scroll class="flex-1" contentClass={`${lineClass} py-8`}>
                {lines()}
              </Scroll>
            }
          >
            {/* Synced: the lines glide (a transitioned transform), not a scroll that jumps. */}
            <View
              class="flex-1 overflow-hidden"
              onLayout={({ bounds }) => viewport.set(Math.round(bounds.size.height))}
              onWheel={(event) => {
                const step = event.deltaMode === "lines" ? event.delta.y * 40 : event.delta.y;
                manual.set(clampManual(manual() + step));
              }}
            >
              <View
                class={lineClass}
                style={{
                  transform: [{ translateY: -shift() }],
                  transitionProperty: animate() ? "transform" : "none",
                  transitionDuration: 500,
                  transitionTimingFunction: "cubic-bezier(0.22, 1, 0.36, 1)",
                }}
              >
                {lines()}
              </View>
            </View>
          </If>
        </If>
      </If>
    </View>
  );
}

/** One placeholder row that glows in and out, a little after the one above it. */
function GlowRow(props: { delay: number; large?: boolean }) {
  const motion = createMotion({ enter: "glow", delay: props.delay });
  return (
    <View class="flex-row items-center gap-3 px-2 py-2" style={motion.style}>
      <View class={`rounded-(--radius) bg-foreground/10 ${props.large ? "size-12" : "size-10"}`} />
      <View class="flex-1 gap-1.5">
        <View class="h-2.5 w-3/4 rounded bg-foreground/10" />
        <View class="h-2 w-1/2 rounded bg-foreground/5" />
      </View>
    </View>
  );
}

/** Shown under the queue while AutoMix asks the server for songs that go with this one. */
function RadioLoading(props: { large?: boolean }) {
  return (
    <Animate motion={enterFrom({ y: 6, duration: 240 })} testID="queue-automix-loading">
      <View class="flex-row items-center gap-2 px-2 pt-3 pb-1">
        <Icon name="LoaderCircle" size={14} color="primary" class="animate-spin" />
        <Text class="text-xs text-muted-foreground">{t("radio.loading")}</Text>
      </View>
      <Each of={[0, 1, 2]}>{(row) => <GlowRow delay={row() * 150} large={props.large} />}</Each>
    </Animate>
  );
}

/** Everything that can be done with a song in the queue, behind a "more" button. */
function QueueMenu(props: { song: Song; index: number }) {
  const player = usePlayer();
  /** Where the song goes to come right after the current one. */
  const nextPlace = () => (props.index > player.index() ? player.index() + 1 : player.index());
  const entries = (): DropdownEntry[] => {
    const list: DropdownEntry[] = [];
    if (props.index !== player.index() && props.index !== nextPlace()) {
      list.push({ id: "playNext", label: t("action.playNext"), icon: "ListEnd" });
    }
    if (props.index > 0) list.push({ id: "up", label: t("playlist.moveUp"), icon: "ChevronUp" });
    if (props.index < player.queue().length - 1) list.push({ id: "down", label: t("playlist.moveDown"), icon: "ChevronDown" });
    if (list.length) list.push("separator");
    list.push({ id: "remove", label: t("action.remove"), icon: "X", destructive: true });
    return list;
  };
  return (
    <Dropdown
      testID={`queue-menu-${props.index}`}
      entries={entries()}
      accessibilityLabel={`${t("action.more")}: ${props.song.title}`}
      class={`items-center justify-center rounded-full hover:bg-muted active:bg-muted ${wideLayout() ? "size-7" : "size-12"}`}
      onSelect={(id) => {
        if (id === "playNext") player.moveInQueue(props.index, nextPlace());
        else if (id === "up") player.moveInQueue(props.index, props.index - 1);
        else if (id === "down") player.moveInQueue(props.index, props.index + 1);
        else player.removeAt(props.index);
      }}
    >
      <Icon name="Ellipsis" size={18} color="muted-foreground" />
    </Dropdown>
  );
}

/** The queue, with the current song marked; tap to jump, hold and drag to move, the rest in each row's menu. */
export function QueueView(props: { onClose?: () => void; large?: boolean }) {
  const player = usePlayer();
  const gap = () => (props.large ? 4 : 0);
  /** Room for the cover or, with large system text, the two lines beside it. */
  const rowHeight = () => 16 + gap() + Math.ceil(Math.max(props.large ? 48 : 40, 40 * fontScale()));
  return (
    <View class="flex-1">
      <View class={`flex-row items-center gap-2 px-4 ${props.large ? "border-b border-foreground/10 pb-3" : "py-1"}`}>
        <If when={props.large}>
          <Icon name="ListMusic" size={18} color="muted-foreground" />
        </If>
        <Text class={`font-semibold text-foreground ${props.large ? "text-lg" : ""}`}>{t("player.queue")}</Text>
        <Text class="flex-1 text-xs text-muted-foreground">{String(player.queue().length)}</Text>
        <IconButton
          testID="queue-automix"
          icon="Infinity"
          size={18}
          label={t("action.autoMix")}
          active={player.state().radio}
          onPress={() => {
            const current = player.current();
            if (player.state().radio) player.stopRadio();
            else if (current) player.startRadio(current);
          }}
        />
        <If when={player.queue().length}>
          <IconButton testID="queue-clear" icon="Trash2" size={18} label={t("player.clearQueue")} onPress={() => player.clearQueue()} />
        </If>
        <If when={props.onClose}>
          <IconButton testID="queue-panel-close" icon="X" size={16} label={t("action.close")} onPress={() => props.onClose?.()} />
        </If>
      </View>
      <ReorderList
        testID="queue"
        rowID="queue-row"
        items={player.queue()}
        keyOf={(song) => song.id}
        rowHeight={rowHeight()}
        gap={gap()}
        padding={props.large ? { horizontal: 4, top: 12, bottom: 16 } : { horizontal: 12, top: 0, bottom: 16 }}
        onMove={(from, to) => player.moveInQueue(from, to)}
        onPress={(index) => player.jumpTo(index)}
        rowClass={(index) => (index === player.index() ? "bg-foreground/10" : "")}
        footer={() => (
          <If when={player.radioLoading()}>
            <RadioLoading large={props.large} />
          </If>
        )}
        empty={
          <View class="items-center gap-1 p-6">
            <Text class="text-center text-muted-foreground">{t("player.queueEmpty")}</Text>
            <Text class="text-center text-xs text-muted-foreground">{t("player.queueEmptyHint")}</Text>
          </View>
        }
        trailing={(song, index) => (
          <View class="flex-row items-center">
            <QueueMenu song={song} index={index()} />
            <If when={wideLayout()}>
              <Button
                testID={`queue-remove-${index()}`}
                accessibilityLabel={`${t("action.remove")}: ${song.title}`}
                class="size-7 items-center justify-center rounded-full hover:bg-muted active:bg-muted"
                onPress={() => player.removeAt(index())}
              >
                <Icon name="X" size={16} color="foreground" />
              </Button>
            </If>
          </View>
        )}
      >
        {(song, index) => (
          <>
            <View class={`relative ${props.large ? "size-12" : "size-10"}`}>
              <Cover id={song.coverArt} size={96} class="size-full" />
              <If when={index() === player.index()}>
                <View class="absolute inset-0 items-center justify-center rounded-(--radius) bg-black/45">
                  <Icon name="AudioLines" size={16} color="primary" />
                </View>
              </If>
            </View>
            <View class="min-w-0 flex-1">
              <Text
                class={`line-clamp-1 ${props.large ? "text-base font-medium" : ""} ${
                  index() === player.index() ? "text-primary" : "text-foreground"
                }`}
              >
                {song.title}
              </Text>
              <Text class="line-clamp-1 text-xs text-muted-foreground">{song.artist ?? ""}</Text>
            </View>
            <If when={song.duration}>
              <Text class="text-xs text-muted-foreground" style={{ fontVariant: ["tabular-nums"] }}>
                {formatTime(song.duration ?? 0)}
              </Text>
            </If>
          </>
        )}
      </ReorderList>
    </View>
  );
}

type Panel = "cover" | "lyrics" | "queue";

const SLIDE_MS = 420;

/**
 * Linux draws a CSS blur over a full-window image again on every frame it moves, so the open and
 * close slides stutter there: it gets soft glows in the artwork's main color instead, which cost
 * next to nothing to move.
 */
const cheapBackdrop = platform.os === "linux";

/** The artwork, blurred and darkened, behind the full-screen player. */
function NowPlayingBackdrop(props: { coverArt?: string; blur: number; saturate: number; scale: number; dim: string }) {
  if (cheapBackdrop) {
    const color = useCoverColor(() => props.coverArt);
    const glow = () => {
      const rgb = color();
      if (!rgb) return undefined;
      const at = (alpha: number) => `rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, ${alpha})`;
      return [
        `radial-gradient(circle at 20% 15%, ${at(0.85)}, ${at(0)} 70%)`,
        `radial-gradient(circle at 85% 90%, ${at(0.6)}, ${at(0)} 70%)`,
        `linear-gradient(to bottom, ${at(0.35)}, ${at(0.15)})`,
      ].join(", ");
    };
    return (
      <View testID="now-playing-backdrop" class="absolute inset-0" style={{ pointerEvents: "none" }}>
        <View class="absolute inset-0" style={{ backgroundImage: glow() }} />
        <View class={`absolute inset-0 ${props.dim}`} />
      </View>
    );
  }
  const src = () => coverSource(props.coverArt, 120);
  return (
    <If when={src()}>
      <View testID="now-playing-backdrop" class="absolute inset-0" style={{ pointerEvents: "none" }}>
        <Image
          src={src()}
          class="size-full"
          style={{ filter: `blur(${props.blur}px) saturate(${props.saturate}%)`, transform: [{ scale: props.scale }] }}
        />
        <View class={`absolute inset-0 ${props.dim}`} />
      </View>
    </If>
  );
}

/** A dark shade of the artwork's main color, which the "big cover" style fades the artwork into. */
function useCoverShade(coverArt: () => string | undefined) {
  const color = useCoverColor(coverArt);
  return (alpha: number) => {
    const rgb = color() ?? { r: 80, g: 80, b: 80 };
    return `rgba(${Math.round(rgb.r * 0.2)}, ${Math.round(rgb.g * 0.2)}, ${Math.round(rgb.b * 0.2)}, ${alpha})`;
  };
}

/**
 * Fades over the artwork are steep near the edge: the Windows renderer blends in linear light, where
 * a half-opaque shade hides far less than half of the image. Gradients do the fade since masks are
 * not drawn on Windows.
 */
const BOTTOM_FADE = "linear-gradient(to top, rgba(0, 0, 0, 0.55), rgba(0, 0, 0, 0) 30%)";

/**
 * The "big cover" style: the artwork, a square taller than the player. Alone it sits in the middle
 * and fades out in a circle; beside the lyrics or the queue (`aside`) it slides to the left and fades
 * into the shade on the right, where they sit. One image moves between the two, so the change glides.
 */
function BigCover(props: { coverArt?: string; aside: boolean; width: number; height: number }) {
  const shade = useCoverShade(() => props.coverArt);
  const side = () => bigCoverSide(props.height);
  const transform = () => {
    if (!props.aside) return [{ translateX: 0 }, { scale: 1 }];
    return [
      { translateX: Math.round(asideCoverCenter(props.width, props.height) - props.width / 2) },
      { scale: asideCoverSide(props.width, props.height) / side() },
    ];
  };
  /** No glide until the player is measured, so it does not slide in from a zero size. */
  const ready = signal(false);
  effect(() => {
    if (ready() || !props.width || !props.height) return;
    const timer = setTimeout(() => ready.set(true), 50);
    return () => clearTimeout(timer);
  });
  const glide = (property: "transform" | "opacity"): ViewStyle => ({
    transitionProperty: ready() ? property : "none",
    transitionDuration: GLIDE_MS,
    transitionTimingFunction: "cubic-bezier(0.22, 1, 0.36, 1)",
  });
  // A circle's 100% is the square's corner; its sides are at about 71%, where the fade ends.
  const circle = () =>
    `radial-gradient(circle, ${shade(0)} 36%, ${shade(0.6)} 50%, ${shade(0.9)} 61%, ${shade(1)} 70%)`;
  /**
   * Aside, the artwork reaches up to the lyrics and fades out there: solid just before their text
   * (or at the artwork's right edge, if that comes first), so neither the edge nor the artwork
   * shows behind the words. Steep at the end: the Windows renderer's half shade hides little.
   *
   * The fade is the rim of a large circle centered off the player's left, for a gentle curve. Circles
   * placed by pixels are drawn in the middle on Windows, so a square layer carries a centered one.
   */
  const asideFade = (): ViewStyle => {
    const edge = asideCoverCenter(props.width, props.height) * 2 + 4;
    const end = Math.min(edge, props.width / 2 + LYRICS_TEXT_INSET - 12);
    const band = props.width * ASIDE_FADE;
    const radius = props.height * ASIDE_CURVE;
    const center = end - radius;
    /** Half the layer's side: enough to cover the player from the circle's center. */
    const half = Math.ceil(Math.max(props.width - center, center, props.height / 2));
    // A circle's 100% is the square's corner.
    const at = (part: number) => `${(((radius - band * (1 - part)) / (half * Math.SQRT2)) * 100).toFixed(2)}%`;
    return {
      left: Math.round(center - half),
      top: Math.round(props.height / 2 - half),
      width: half * 2,
      height: half * 2,
      backgroundImage:
        `radial-gradient(circle, ${shade(0)} ${at(0)}, ${shade(0.5)} ${at(0.35)}, ` +
        `${shade(0.8)} ${at(0.6)}, ${shade(0.95)} ${at(0.8)}, ${shade(1)} ${at(1)})`,
    };
  };
  return (
    <View testID="now-playing-big-cover" class="absolute inset-0" style={{ pointerEvents: "none", backgroundColor: shade(1) }}>
      <View
        class="absolute"
        style={{
          width: side(),
          height: side(),
          left: (props.width - side()) / 2,
          top: (props.height - side()) / 2,
          transform: transform(),
          ...glide("transform"),
        }}
      >
        <If when={coverSource(props.coverArt, 800)}>
          <Image src={coverSource(props.coverArt, 800)} class="size-full" style={{ objectFit: "cover" }} />
        </If>
        {/* A little past the image, whose own edge would otherwise show as a bright line. */}
        <View
          class="absolute"
          style={{
            top: -4,
            right: -4,
            bottom: -4,
            left: -4,
            backgroundImage: circle(),
            opacity: props.aside ? 0 : 1,
            ...glide("opacity"),
          }}
        />
      </View>
      <View
        testID="now-playing-cover-aside"
        class="absolute inset-0 overflow-hidden"
        style={{ opacity: props.aside ? 1 : 0, ...glide("opacity") }}
      >
        <View class="absolute" style={asideFade()} />
      </View>
      <View class="absolute inset-0" style={{ backgroundImage: BOTTOM_FADE }} />
    </View>
  );
}

/** The framed artwork of the classic styles: in the "tilt" style it leans under the pointer. */
function FramedCover(props: { id?: string }) {
  return (
    <If when={nowPlayingStyle() === "tilt"} else={<Cover id={props.id} size={800} class="size-full rounded-xl shadow-2xl" />}>
      <TiltCover testID="now-playing-tilt" id={props.id} size={800} class="size-full" coverClass="rounded-xl shadow-2xl" />
    </If>
  );
}

/** How long the big cover takes to move between the middle and the left, in ms. */
const GLIDE_MS = 650;
/** How wide the big cover's fade is aside, as a part of the player's width. */
const ASIDE_FADE = 0.26;
/** The radius of that fade's curve, as a multiple of the player's height: larger is straighter. */
const ASIDE_CURVE = 1.3;
/** How far right of the player's middle the lyrics' text starts, in px (measured on Windows). */
const LYRICS_TEXT_INSET = 26;

/** The big cover's side in the middle: a square taller than the player. */
const bigCoverSide = (height: number) => Math.round(height * 1.3);
/**
 * Beside the lyrics or the queue, the big cover keeps its size (it only slides), growing only in a
 * window so wide that it would not reach past the left 55%.
 */
const asideCoverSide = (width: number, height: number) => Math.max(width * 0.55, bigCoverSide(height));
/** Where the middle of the big cover sits aside: its left edge a few px past the window's, so the image's own edge never shows. */
const asideCoverCenter = (width: number, height: number) => asideCoverSide(width, height) / 2 - 4;

/** What the desktop full-screen player shows beside the artwork. */
export const nowPlayingPanel = signal<Panel>("cover");

/** The full screen player. */
export function NowPlaying() {
  const player = usePlayer();
  const panel = signal<Panel>("cover");
  /** The seek bar's value while a finger drags it. */
  const scrub = signal<number | null>(null);

  let wasOpen = false;
  let wasLyrics = false;
  effect(() => {
    const open = player.nowPlayingOpen();
    const wantLyrics = player.lyricsOpen();
    if (open && (!wasOpen || (wantLyrics && !wasLyrics))) {
      // Untracked: the panel follows what was opened, and the user picks it after.
      untracked(() => panel.set(wantLyrics ? "lyrics" : "cover"));
    }
    wasOpen = open;
    wasLyrics = wantLyrics;
  });

  const duration = () => player.duration() || player.current()?.duration || 0;
  const togglePanel = (next: Panel) => {
    const nextPanel = panel() === next ? "cover" : next;
    player.setLyricsOpen(nextPanel === "lyrics");
    panel.set(nextPanel);
  };

  const song = () => player.current();
  const playing = () => player.playing();
  const position = () => scrub() ?? player.position();
  const subtitle = () => [song()?.artist, song()?.album].filter(Boolean).join(" · ");
  const ease = "cubic-bezier(0.22, 1, 0.36, 1)";

  /** Small artwork and title above the lyrics or the queue, in place of the big artwork. */
  const MiniHeader = () => (
    <Button class="flex-row items-center gap-3 py-1" onPress={() => togglePanel(panel())}>
      <Cover id={song()?.coverArt} size={160} class="size-14 rounded-lg" />
      <View class="min-w-0 flex-1">
        <Text class="line-clamp-1 text-base font-semibold text-foreground">{song()?.title ?? ""}</Text>
        <Text class="line-clamp-1 text-sm text-muted-foreground">{subtitle()}</Text>
      </View>
      <If when={song()}>
        <LikeButton song={song()!} size={18} />
      </If>
    </Button>
  );

  return (
    <Dialog
      testID="now-playing"
      open={player.nowPlayingOpen() && !wideLayout()}
      animation="slide"
      accessibilityLabel={t("player.nowPlaying")}
      onOpenChange={(event) => {
        player.setNowPlayingOpen(event.open);
        if (!event.open) player.setLyricsOpen(false);
      }}
      class="size-full"
    >
      <TitleBarGap />
      <View class="overflow-hidden bg-background" style={belowTitleBar()}>
      {/* The artwork, blurred and darkened, behind everything. */}
      <NowPlayingBackdrop coverArt={song()?.coverArt} blur={70} saturate={150} scale={1.5} dim="bg-black/50" />

      <View class="flex-1 px-6 pt-[calc(env(safe-area-inset-top)+0.25rem)] pb-[calc(env(safe-area-inset-bottom)+1.25rem)]">
        <View class="flex-row items-center">
          <IconButton icon="ChevronDown" size={20} label={t("action.close")} onPress={() => player.setNowPlayingOpen(false)} />
        </View>

        <View class="min-h-0 flex-1 pt-4">
          <If when={panel() === "cover"}>
            <FitSquare max={416}>
              {(side) => (
              /* Full size while playing, a little smaller while paused. */
              <View
                style={{
                  width: side,
                  height: side,
                  transform: [{ scale: playing() ? 1 : 0.86 }],
                  boxShadow: [{ x: 0, y: playing() ? 24 : 12, blur: playing() ? 48 : 24, spread: -12, color: "oklch(0 0 0 / 60%)" }],
                  transitionProperty: "transform, box-shadow",
                  transitionDuration: 500,
                  transitionTimingFunction: ease,
                  borderRadius: 16,
                }}
              >
                <Cover id={song()?.coverArt} size={800} class="size-full rounded-2xl" />
              </View>
              )}
            </FitSquare>
          </If>
          <If when={panel() !== "cover"}>
            <View class="min-h-0 flex-1 gap-3">
              <MiniHeader />
              <View class="min-h-0 flex-1 -mx-6">
                <If when={panel() === "lyrics"}>
                  <LyricsView />
                </If>
                <If when={panel() === "queue"}>
                  <QueueView />
                </If>
              </View>
            </View>
          </If>
        </View>

        <View class="gap-5 pt-5">
          <If when={panel() === "cover"}>
            <View class="flex-row items-center gap-3">
              <View class="min-w-0 flex-1 gap-0.5">
                <Text class="line-clamp-1 text-xl font-bold text-foreground">{song()?.title ?? ""}</Text>
                <If
                  when={song()?.artistId}
                  else={<Text class="line-clamp-1 text-base text-muted-foreground">{song()?.artist ?? ""}</Text>}
                >
                  <Button
                    class="self-start"
                    onPress={() => {
                      player.setNowPlayingOpen(false);
                      openArtist(song()!.artistId!, song()?.artist ?? "");
                    }}
                  >
                    <Text class="line-clamp-1 text-base text-muted-foreground">{song()?.artist ?? ""}</Text>
                  </Button>
                </If>
              </View>
              <If when={song()}>
                <LikeButton song={song()!} size={20} />
              </If>
            </View>
          </If>

          <View class="gap-1.5">
            <RangeSlider
              testID="seek"
              accessibilityLabel={t("player.nowPlaying")}
              max={Math.max(duration(), 1)}
              value={position()}
              onChange={(value) => scrub.set(value)}
              onChangeEnd={(value) => {
                player.seek(value);
                scrub.set(null);
              }}
            />
            <View class="flex-row justify-between">
              <Text class="text-xs text-muted-foreground" style={{ fontVariant: ["tabular-nums"] }}>
                {formatTime(position())}
              </Text>
              <Text class="text-xs text-muted-foreground" style={{ fontVariant: ["tabular-nums"] }}>
                {`-${formatTime(Math.max(0, duration() - position()))}`}
              </Text>
            </View>
          </View>

          <View class="flex-row items-center justify-between">
            <IconButton
              icon="Shuffle"
              size={17}
              label={t("action.shuffle")}
              active={player.state().shuffle}
              onPress={() => player.toggleShuffle()}
            />
            <Button
              accessibilityLabel={t("action.previous")}
              class="size-12 items-center justify-center rounded-full active:scale-90 active:bg-foreground/10"
              onPress={() => player.previous()}
            >
              <Icon name="SkipBack" size={22} filled color="foreground" />
            </Button>
            <Button
              testID="now-playing-toggle"
              accessibilityLabel={playing() ? t("action.pause") : t("action.play")}
              class="size-15 items-center justify-center rounded-full bg-foreground active:scale-95"
              style={{ boxShadow: [{ x: 0, y: 8, blur: 24, spread: -8, color: "oklch(0 0 0 / 50%)" }] }}
              onPress={() => player.toggle()}
            >
              <Icon
                name={playing() ? "Pause" : "Play"}
                size={24}
                color="background"
                filled
                class={playing() ? undefined : "ml-0.5"}
              />
            </Button>
            <Button
              accessibilityLabel={t("action.next")}
              class="size-12 items-center justify-center rounded-full active:scale-90 active:bg-foreground/10"
              onPress={() => player.next()}
            >
              <Icon name="SkipForward" size={22} filled color="foreground" />
            </Button>
            <IconButton
              icon={player.state().repeat === "one" ? "Repeat1" : "Repeat"}
              size={17}
              label={t("action.repeat")}
              active={player.state().repeat !== "off"}
              onPress={() => player.cycleRepeat()}
            />
          </View>

          <View class="flex-row items-center justify-between px-2">
            <IconButton
              testID="now-playing-lyrics"
              icon="MicVocal"
              size={17}
              label={t("player.lyrics")}
              active={panel() === "lyrics"}
              onPress={() => togglePanel("lyrics")}
            />
            <SleepTimerControl />
            <EqualizerControl />
            <IconButton
              testID="now-playing-queue"
              icon="ListMusic"
              size={17}
              label={t("player.queue")}
              active={panel() === "queue"}
              onPress={() => togglePanel("queue")}
            />
            <If when={song()} else={<View class="size-12" />}>
              <View class="size-12 items-center justify-center">
                <TrackMenu song={song()!} onPlay={() => player.play()} size={17} />
              </View>
            </If>
          </View>
        </View>
      </View>
      </View>
    </Dialog>
  );
}

/**
 * Desktop full-screen player: fills the space between the window header and the player bar
 * (which keeps the transport controls), with the artwork and title centered.
 */
export function NowPlayingPane(props: { bottomInset?: number }) {
  const player = usePlayer();
  const panel = nowPlayingPanel;

  effect(() => {
    const open = player.nowPlayingOpen();
    const lyrics = player.lyricsOpen();
    const next = !open ? "cover" : lyrics ? "lyrics" : panel() === "lyrics" ? "cover" : undefined;
    // Untracked: the panel follows the player's open state, and the user picks it after.
    if (next) untracked(() => panel.set(next));
  });

  const togglePanel = (next: Panel) => {
    const nextPanel = panel() === next ? "cover" : next;
    player.setLyricsOpen(nextPanel === "lyrics");
    panel.set(nextPanel);
  };
  const close = () => {
    player.setNowPlayingOpen(false);
    player.setLyricsOpen(false);
  };
  const bigCover = () => nowPlayingStyle() === "cover";
  /** The tilt style: the artwork alone, larger, with no title under it. */
  const tilt = () => nowPlayingStyle() === "tilt";
  /** The big-cover style with lyrics or the queue open: the artwork fills the left side. */
  const wall = () => bigCover() && panel() !== "cover";
  /**
   * `backed`: over the big cover, on a plate that fits the text so it reads on any artwork: frosted
   * glass in the Liquid Glass style, a soft dark one otherwise.
   */
  const title = (box: string, align: string, backed = false) => (
    <View
      class={`gap-1.5 ${
        backed ? `max-w-full overflow-hidden rounded-2xl px-5 py-3 ${isGlass() ? "border" : "bg-black/45"}` : "w-full"
      } ${box}`}
      style={backed ? glassPanelStyle() : undefined}
    >
      <Text class={`line-clamp-1 text-3xl font-bold text-foreground ${align}`}>{player.current()?.title ?? ""}</Text>
      <Text class={`line-clamp-1 text-base text-muted-foreground ${align}`}>
        {[player.current()?.artist, player.current()?.album].filter(Boolean).join(" · ")}
      </Text>
    </View>
  );

  // Slide up on open, down on close: stay mounted until the closing slide ends.
  const { mounted, shown } = presence(() => player.nowPlayingOpen(), SLIDE_MS);
  const height = signal(0);
  const width = signal(0);
  /** The content area's width and the big-cover title's, to slide the title between middle and left. */
  const areaWidth = signal(0);
  const titleWidth = signal(0);
  /** The big-cover title's left edge: centered under the artwork, in the middle or aside. */
  const titleLeft = () => {
    // Aside: halfway between the window's left edge and where the lyrics' text starts.
    const center = wall() ? (width() / 2 + LYRICS_TEXT_INSET) / 2 : areaWidth() / 2;
    return Math.max(16, center - titleWidth() / 2);
  };
  const offset = () => height() || windowSize().height;

  return (
    <If when={mounted() && player.current()}>
      <View
        testID="now-playing"
        accessibilityLabel={t("player.nowPlaying")}
        class="absolute inset-0 z-[5] overflow-hidden bg-background"
        onLayout={({ bounds }) => {
          height.set(Math.round(bounds.size.height));
          width.set(Math.round(bounds.size.width));
        }}
        style={{
          transform: [{ translateY: shown() ? 0 : offset() }],
          pointerEvents: shown() ? "auto" : "none",
          transitionProperty: "transform",
          transitionDuration: SLIDE_MS,
          transitionTimingFunction: shown() ? "cubic-bezier(0.22, 1, 0.36, 1)" : "cubic-bezier(0.4, 0, 1, 1)",
        }}
      >
        <NowPlayingBackdrop coverArt={player.current()?.coverArt} blur={80} saturate={140} scale={1.4} dim="bg-black/55" />
        <If when={bigCover()}>
          <BigCover coverArt={player.current()?.coverArt} aside={panel() !== "cover"} width={width()} height={height()} />
        </If>

        <View class="flex-1" style={{ paddingBottom: props.bottomInset ?? 0 }}>
          <View class="flex-row justify-end px-3 pt-3">
            <IconButton testID="now-playing-close" icon="ChevronDown" size={22} label={t("action.close")} onPress={close} />
          </View>

          <View
            class="min-h-0 flex-1 items-center justify-center px-8"
            onLayout={({ bounds }) => areaWidth.set(Math.round(bounds.size.width))}
          >
            <If when={panel() === "cover" && bigCover()}>
              <View class="min-h-0 w-full flex-1" />
            </If>
            <If when={panel() === "cover" && !bigCover()}>
              <Animate
                motion={enterFrom({ scale: 0.94 })}
                replayOn={() => player.current()?.id}
                class="min-h-0 w-full flex-1 items-center justify-center gap-6 pb-4"
              >
                <FitSquare max={tilt() ? 720 : 416} reserve={tilt() ? 0 : 110}>
                  {(side) => (
                    <View class="w-full items-center gap-6">
                      <View style={{ width: side, height: side }}>
                        <FramedCover id={player.current()?.coverArt} />
                      </View>
                      <If when={!tilt()}>{title("max-w-[40rem] items-center", "text-center")}</If>
                    </View>
                  )}
                </FitSquare>
              </Animate>
            </If>
            <If when={panel() !== "cover"}>
              <View class="min-h-0 w-full flex-1 flex-row">
                <If
                  when={wall()}
                  else={
                    <View class="min-w-0 flex-1 items-center justify-center gap-6 px-6 pb-4">
                      <FitSquare max={tilt() ? 640 : 416} reserve={tilt() ? 0 : 110}>
                        {(side) => (
                          <View class="w-full items-center gap-6">
                            <View style={{ width: side, height: side }}>
                              <FramedCover id={player.current()?.coverArt} />
                            </View>
                            <If when={!tilt()}>{title("max-w-[30rem] items-center", "text-center")}</If>
                          </View>
                        )}
                      </FitSquare>
                    </View>
                  }
                >
                  {/* The artwork is the wall behind this side, with the title gliding over it. */}
                  <View class="min-w-0 flex-1" />
                </If>
                <View class="min-w-0 flex-1 px-6">
                  <If when={panel() === "lyrics"}>
                    <Animate motion={enterFrom({ x: 40 })} class="min-h-0 w-full flex-1">
                      <LyricsView large />
                    </Animate>
                  </If>
                  <If when={panel() === "queue"}>
                    <Animate motion={enterFrom({ x: 40 })} class="min-h-0 w-full max-w-[42rem] flex-1 pt-6 pb-4">
                      <QueueView large onClose={() => togglePanel("queue")} />
                    </Animate>
                  </If>
                </View>
              </View>
            </If>
            <If when={bigCover() && bigCoverTitle()}>
              {/* One title that moves with the artwork: under it in the middle, at its foot aside. */}
              <View
                testID="now-playing-big-title"
                class="absolute bottom-6"
                onLayout={({ bounds }) => titleWidth.set(Math.round(bounds.size.width))}
                style={{
                  left: 0,
                  transform: [{ translateX: Math.round(titleLeft()) }],
                  transitionProperty: titleWidth() ? "transform" : "none",
                  transitionDuration: GLIDE_MS,
                  transitionTimingFunction: "cubic-bezier(0.22, 1, 0.36, 1)",
                }}
              >
                {title("max-w-[30rem] items-center", "text-center", true)}
              </View>
            </If>
          </View>

          <View class="flex-row items-center justify-end gap-1 px-3 pb-3">
            <EqualizerControl />
            <IconButton
              testID="now-playing-lyrics"
              icon="MicVocal"
              size={18}
              label={t("player.lyrics")}
              active={panel() === "lyrics"}
              onPress={() => togglePanel("lyrics")}
            />
            <IconButton
              testID="now-playing-queue"
              icon="ListMusic"
              size={18}
              label={t("player.queue")}
              active={panel() === "queue"}
              onPress={() => togglePanel("queue")}
            />
          </View>
        </View>
      </View>
    </If>
  );
}
