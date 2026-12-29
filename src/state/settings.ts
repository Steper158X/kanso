import { platform, setColorScheme, setTheme, signal, type Accessor } from "nsh";
import { wideLayout } from "../lib/layout";
import { loadFont } from "../lib/fonts";
import { buildTheme } from "../lib/theme";
import { readSetting, writeSetting } from "../lib/storage";

/**
 * Persisted user settings. StepUnder wrote ~40 signal/setter pairs and applied
 * looks through the DOM (CSS variables, `<html data-*>`); here every setting
 * comes from `setting()`, and only the theme is applied (nsh's
 * `setColorScheme`). Accent, font, cover shape and glass values are kept for
 * the UI to read once Phase 4 styles it.
 *
 * Dropped from StepUnder (no nsh equivalent): the mpv engine and its audio
 * device, the browser audio device and the Windows window materials (Mica/Acrylic, window opacity).
 */

export type Theme = "dark" | "light" | "system";
export type StreamFormat = "raw" | "mp3" | "aac" | "opus" | "flac";

/** Fonts StepUnder offered (`lib/fonts.ts` registers them). */
export const FONTS = ["system", "sarabun", "inter", "prompt"] as const;
export type Font = (typeof FONTS)[number];

export type Accent = "purple" | "blue" | "teal" | "green" | "orange" | "red" | "pink" | "mono";

/** OKLCH hue for each accent (StepUnder's `--brand-h`). `mono` is colorless: black in light mode, white in dark mode. */
export const ACCENT_HUES: Record<Accent, number> = {
  purple: 293,
  blue: 260,
  teal: 190,
  green: 150,
  orange: 50,
  red: 25,
  pink: 350,
  mono: 286,
};

/** Whether `value` (the current accent by default) is the colorless black-and-white one. */
export const isMonoAccent = (value: Accent = accent()) => value === "mono";

/** How wide windows are arranged: the sidebar beside full-height pages, or an icon rail beside rounded panels. */
export type AppLayout = "classic" | "panels";
/** The first-run popup of display settings: not due yet, waiting to be answered, or answered. */
export type Welcome = "new" | "pending" | "done";
/** Player bar style: attached to the bottom edge, or a floating card. */
export type PlayerLayout = "docked" | "floating";
/** Corners of album and playlist artwork: rounded, or square. */
export type CoverShape = "rounded" | "square";
/** Size of track rows that show album artwork. */
export type TrackSize = "small" | "medium" | "large";
/** Surface style: solid panels, or translucent "liquid glass" panels. */
export type UiStyle = "standard" | "glass";
/** Whether Liquid Glass is available on this platform (disabled on Linux while GTK 4 lacks backdrop blur). */
export const glassSupported = () => platform.os !== "linux";
/**
 * How the desktop full-screen player shows the artwork: framed beside the lyrics, framed and leaning
 * under the pointer, or filling the left side.
 */
export type NowPlayingStyle = "classic" | "tilt" | "cover";
/**
 * How lyrics show: as static text without effects (no highlight, auto-scroll or transitions), the
 * sung line lit as a whole, or karaoke, lighting each word as it is sung. Each needs the timing it
 * shows: karaoke without word timings lights whole lines, and unsynced lyrics are static.
 */
export type LyricsMode = "static" | "line" | "karaoke";
export const LYRICS_MODES: readonly LyricsMode[] = ["static", "line", "karaoke"];
/** Blur of synced lyric lines around the one being sung. */
export type LyricsBlur = "off" | "soft" | "strong";
export const EQUALIZER_PRESET_IDS = [
  "flat", "bass", "treble", "vocal", "rock", "pop", "jazz", "classical", "electronic", "custom",
] as const;
export type EqualizerPreset = (typeof EQUALIZER_PRESET_IDS)[number];
/** How the albums page loads more: numbered pages, or appending on scroll. */
export type AlbumPaging = "pages" | "scroll";
/** Which releases the updater offers: full releases only, or pre-releases too. */
export type UpdateChannel = "stable" | "prerelease";
/** Folder layout for downloaded files, inside the download folder. */
export type DownloadLayout = "artist-album" | "album" | "flat";

/** Blur of the furthest lyric lines, in px. */
export const LYRICS_BLUR_MAX: Record<LyricsBlur, number> = { off: 0, soft: 3, strong: 6 };

export const DEFAULT_LYRICS_MODE: LyricsMode = "karaoke";
export const DEFAULT_GLASS_BRIGHTNESS = 30;
export const DEFAULT_GLASS_BRIGHTNESS_LIGHT = 70;
export const DEFAULT_GLASS_BLUR = 45;
export const MAX_GLASS_BLUR = 60;
export const DEFAULT_DOWNLOAD_CONCURRENCY = 3;
export const MAX_DOWNLOAD_CONCURRENCY = 5;
export const COVER_CACHE_SIZES_MB = [128, 256, 512, 1024, 2048, 5120];
export const DEFAULT_COVER_CACHE_MAX_MB = 512;
export const COVER_CACHE_DAYS = [1, 7, 14, 30, 90, 0];
export const DEFAULT_COVER_CACHE_MAX_DAYS = 14;

// ------------------------------------------------------------ validators

type Parse<T> = (saved: unknown, fallback: T) => T;

const oneOf =
  <T>(values: readonly T[]): Parse<T> =>
  (saved, fallback) =>
    values.includes(saved as T) ? (saved as T) : fallback;

/** `true` only when saved as `true`. */
const optIn: Parse<boolean> = (saved) => saved === true;
/** `false` only when saved as `false`. */
const optOut: Parse<boolean> = (saved) => saved !== false;

const number: Parse<number> = (saved, fallback) =>
  typeof saved === "number" && Number.isFinite(saved) ? saved : fallback;

/** A saved min..max number, or the fallback when it is missing or garbled. */
const clamped =
  (min: number, max: number): Parse<number> =>
  (saved, fallback) =>
    typeof saved === "number" && Number.isFinite(saved)
      ? Math.min(max, Math.max(min, saved))
      : fallback;

const text: Parse<string> = (saved, fallback) => (typeof saved === "string" ? saved : fallback);

/** A saved list of numbers, or the fallback when any of it is garbled. */
const numbers: Parse<number[]> = (saved, fallback) =>
  Array.isArray(saved) && saved.every((value) => typeof value === "number" && Number.isFinite(value)) ? saved : fallback;

// --------------------------------------------------------------- registry

interface Setting<T> {
  /** The current value (reactive). */
  (): T;
  /** Sets it; `save: false` while a slider is still dragging. */
  set(value: T, save?: boolean): void;
}

const loaders: Array<() => Promise<void>> = [];

function setting<T>(key: string, fallback: T, parse: Parse<T>, onChange?: (value: T) => void) {
  const value = signal(fallback);
  const accessor = (() => value()) as Setting<T>;
  accessor.set = (next: T, save = true) => {
    const parsed = parse(next, fallback);
    value.set(parsed);
    onChange?.(parsed);
    if (save) void writeSetting(key, parsed);
  };
  loaders.push(async () => {
    const parsed = parse(await readSetting<unknown>(key, fallback), fallback);
    value.set(parsed);
    onChange?.(parsed);
  });
  return accessor;
}

// --------------------------------------------------------------- settings

export const theme = setting<Theme>("theme", "dark", oneOf(["dark", "light", "system"] as const), (value) =>
  setColorScheme(value),
);
/** Saved, so closing the app with the popup open shows it again next time. */
export const welcome = setting<Welcome>("welcome", "new", oneOf(["new", "pending", "done"] as const));
export const scrobble = setting("scrobble", true, optOut);
/** Save the play queue on the server and continue one saved by another device. */
export const queueSync = setting("queueSync", true, optOut);
/** Show the song playing on the user's Discord profile (desktop only). */
export const discordPresence = setting("discordPresence", false, optIn);
/** Look up a public album cover for Discord. Sends the artist and album out, so opt-in. */
export const discordCover = setting("discordCover", false, optIn);
export const maxBitRate = setting("maxBitRate", 0, number);
export const streamFormat = setting<StreamFormat>("streamFormat", "raw", oneOf(["raw", "mp3", "aac", "opus", "flac"] as const));
export const equalizerEnabled = setting("equalizer", false, optIn);
export const equalizerPreset = setting<EqualizerPreset>("equalizerPreset", "flat", oneOf(EQUALIZER_PRESET_IDS));
/** The user's own curve: a gain in dB for each of the device's bands. */
export const equalizerCustom = setting<number[]>("equalizerCustom", [], numbers);
let fontSans: string | null = null;
let fontRequest = 0;
const applyLook = () => setTheme(buildTheme(ACCENT_HUES[accent()], fontSans, uiStyle(), isMonoAccent()));
export const font = setting<Font>("font", "system", oneOf(FONTS), (value) => {
  const request = ++fontRequest;
  void loadFont(value).then((family) => {
    // A later pick wins over a slower earlier one.
    if (request !== fontRequest) return;
    fontSans = family;
    applyLook();
  });
});
export const accent = setting<Accent>("accent", "purple", oneOf(Object.keys(ACCENT_HUES) as Accent[]), () => applyLook());
export const appLayout = setting<AppLayout>("appLayout", "classic", oneOf(["classic", "panels"] as const));
const savedPlayerLayout = setting<PlayerLayout>("playerLayout", "docked", oneOf(["docked", "floating"] as const));
export const uiStyle = setting<UiStyle>(
  "uiStyle",
  "standard",
  (saved, fallback) => (glassSupported() ? oneOf(["standard", "glass"] as const)(saved, fallback) : "standard"),
  () => applyLook(),
);
export const coverShape = setting<CoverShape>("coverShape", "rounded", oneOf(["rounded", "square"] as const));
export const trackSize = setting<TrackSize>("trackSize", "small", oneOf(["small", "medium", "large"] as const));
export const albumPaging = setting<AlbumPaging>("albumPaging", "pages", oneOf(["pages", "scroll"] as const));
export const sidebarCollapsed = setting("sidebarCollapsed", false, optIn);
/** The panels layout's menu: icons with their names beside them, instead of the rail with small names below. */
export const railExpanded = setting("railExpanded", false, optIn);
/** Wider windows: hide the player bar while the queue is empty. */
export const autoHidePlayer = setting("autoHidePlayer", true, optOut);
export const glassBrightness = setting("glassBrightness", DEFAULT_GLASS_BRIGHTNESS, clamped(0, 100));
export const glassBrightnessLight = setting("glassBrightnessLight", DEFAULT_GLASS_BRIGHTNESS_LIGHT, clamped(0, 100));
export const glassBlur = setting("glassBlur", DEFAULT_GLASS_BLUR, clamped(0, MAX_GLASS_BLUR));
export const autoUpdate = setting("autoUpdate", true, optOut);
export const updateChannel = setting<UpdateChannel>("updateChannel", "stable", oneOf(["stable", "prerelease"] as const));
/** Look up lyrics on LRCLIB when the server has none or none with word timings. Sends the song out, so opt-in. */
export const lrclibLyrics = setting("lrclibLyrics", false, optIn);
/** Then on NetEase Cloud Music, an unofficial API with more word timings. Opt-in for the same reason. */
export const neteaseLyrics = setting("neteaseLyrics", false, optIn);
/** Show a small reading line (romaji, pinyin, …) under each lyric line. */
export const phoneticLyrics = setting("phoneticLyrics", false, optIn);
/** A saved `"off"`, the static mode's first name, reads as static. */
export const lyricsMode = setting<LyricsMode>("lyricsMode", DEFAULT_LYRICS_MODE, (saved, fallback) =>
  oneOf(LYRICS_MODES)(saved === "off" ? "static" : saved, fallback),
);
export const lyricsBlur = setting<LyricsBlur>("lyricsBlur", "soft", oneOf(["off", "soft", "strong"] as const));
/** Blur more the further a line is from the sung one, instead of evenly. */
export const lyricsBlurSmooth = setting("lyricsBlurSmooth", true, optOut);
/** Keep a lyrics panel in the right column, sharing it with the queue. */
export const sideLyrics = setting("sideLyrics", false, optIn);
/** Accent bar on the left of the lyric line being sung. */
export const lyricsLineMarker = setting("lyricsLineMarker", false, optIn);
export const visualizer = setting("visualizer", false, optIn);
export const nowPlayingStyle = setting<NowPlayingStyle>("nowPlayingStyle", "classic", oneOf(["classic", "tilt", "cover"] as const));
/** Show the song's title and artist over the artwork in the "big cover" style. */
export const bigCoverTitle = setting("bigCoverTitle", false, optIn);
/** Where downloads go; empty means the default folder. */
export const downloadDir = setting("downloadDir", "", text);
/** Play a downloaded copy instead of streaming when one exists. */
export const preferLocal = setting("preferLocal", true, optOut);
export const downloadFormat = setting<StreamFormat>("downloadFormat", "raw", oneOf(["raw", "mp3", "aac", "opus", "flac"] as const));
export const downloadBitRate = setting("downloadBitRate", 0, number);
export const downloadLayout = setting<DownloadLayout>("downloadLayout", "artist-album", oneOf(["artist-album", "album", "flat"] as const));
export const downloadConcurrency = setting("downloadConcurrency", DEFAULT_DOWNLOAD_CONCURRENCY, clamped(1, MAX_DOWNLOAD_CONCURRENCY));
/** Download a song as soon as it is added to favorites. */
export const downloadOnStar = setting("downloadOnStar", false, optIn);
export const coverCacheEnabled = setting("coverCacheEnabled", true, optOut);
export const coverCacheMaxMb = setting("coverCacheMaxMb", DEFAULT_COVER_CACHE_MAX_MB, oneOf(COVER_CACHE_SIZES_MB));
/** Refetch cached covers older than this many days; 0 never refetches. */
export const coverCacheMaxDays = setting("coverCacheMaxDays", DEFAULT_COVER_CACHE_MAX_DAYS, oneOf(COVER_CACHE_DAYS));

/** Whether the window shows the panels layout: chosen in Settings, on wide windows only. */
export const panelsLayout: Accessor<boolean> = () => wideLayout() && appLayout() === "panels";

/**
 * Phones (compact width) and the panels layout always use the floating bar; the saved choice
 * applies to wider windows in the classic layout.
 */
export const playerLayout: Accessor<PlayerLayout> = () =>
  wideLayout() && !panelsLayout() ? savedPlayerLayout() : "floating";
export const setPlayerLayout = (value: PlayerLayout) => savedPlayerLayout.set(value);

export function toggleSidebar(): void {
  sidebarCollapsed.set(!sidebarCollapsed());
}

/** Loads every saved setting and applies the theme; call once at startup. */
export async function initSettings(): Promise<void> {
  await Promise.all(loaders.map((load) => load()));
}
