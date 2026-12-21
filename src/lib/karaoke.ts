import type { LyricsMode } from "../state/settings";
import type { LyricLine, LyricWord, Lyrics } from "./types";

/**
 * How lyrics actually show in `mode`: only as far as their timing goes, never with guessed timing.
 * Karaoke needs word timings (Enhanced LRC word stamps, NetEase yrc, …) and shows the sung line lit
 * as a whole without them; line needs line timestamps; unsynced lyrics are always static.
 */
export function lyricsDisplay(lyrics: Lyrics | null | undefined, mode: LyricsMode): LyricsMode {
  if (mode === "static" || !lyrics?.synced || !lyrics.lines.some((line) => line.start !== undefined)) return "static";
  if (mode === "karaoke" && lyrics.lines.some((line) => line.words?.length)) return "karaoke";
  return "line";
}

/** The source's word timings for line `index`, for karaoke to light; none when the line has none. */
export function karaokeWords(lines: LyricLine[], index: number): LyricWord[] | undefined {
  const words = lines[index]?.words;
  return words?.length ? words : undefined;
}
