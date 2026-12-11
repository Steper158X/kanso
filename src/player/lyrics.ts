import { addPhonetics } from "../lib/phonetic";
import type { SubsonicClient } from "../lib/subsonic";
import type { LyricLine, Lyrics, Song } from "../lib/types";

const LYRICS_CACHE_LIMIT = 50;
const lyricsCache = new Map<string, Lyrics | null>();
/** Same lyrics with readings filled in, keyed by the source lyrics object. */
const phoneticCache = new WeakMap<Lyrics, Lyrics>();

type LyricsClient = Pick<SubsonicClient, "baseUrl" | "getLyricsBySongId" | "getLyrics">;
/** A lyrics source outside the server, such as LRCLIB; `find` throws when the lookup fails. */
export interface LyricsProvider {
  id: string;
  find: (song: Song) => Promise<Lyrics | null>;
}

/** Word timings beat synced lines, which beat plain text. */
function richness(lyrics: Lyrics | null): number {
  if (!lyrics) return -1;
  return lyrics.lines.some((line) => line.words) ? 2 : lyrics.synced ? 1 : 0;
}

/**
 * A song's lyrics (OpenSubsonic first, then the legacy call), cached per
 * server. Each provider is asked in turn until one has word timings, and the
 * richest lyrics win. A failed lookup is not cached, so the next open tries again.
 */
export async function loadLyrics(
  client: LyricsClient,
  song: Song,
  providers: LyricsProvider[] = [],
): Promise<Lyrics | null> {
  const key = [client.baseUrl, song.id, ...providers.map((provider) => provider.id)].join("|");
  if (lyricsCache.has(key)) {
    // Move it to the back so the cache drops the least recently used.
    const hit = lyricsCache.get(key) ?? null;
    lyricsCache.delete(key);
    lyricsCache.set(key, hit);
    return hit;
  }
  let lyrics =
    (await client.getLyricsBySongId(song.id)) ?? (await client.getLyrics(song.artist ?? "", song.title));
  let failed = false;
  for (const provider of providers) {
    if (richness(lyrics) === 2) break;
    try {
      const found = await provider.find(song);
      if (richness(found) > richness(lyrics)) lyrics = found;
    } catch {
      failed = true;
    }
  }
  if (failed) return lyrics;
  lyricsCache.set(key, lyrics);
  if (lyricsCache.size > LYRICS_CACHE_LIMIT) {
    lyricsCache.delete(lyricsCache.keys().next().value!);
  }
  return lyrics;
}

/** The lyrics with romaji / pinyin / romanized Korean lines added (cached). */
export async function withPhonetics(lyrics: Lyrics): Promise<Lyrics> {
  const cached = phoneticCache.get(lyrics);
  if (cached) return cached;
  const result = await addPhonetics(lyrics);
  phoneticCache.set(lyrics, result);
  return result;
}

/** Index of the synced line being sung at `position`, or -1 before the first. */
export function activeLine(lines: LyricLine[], position: number): number {
  // Lines are in time order up to the first one without a start, so a
  // binary search over that prefix finds the last line already started.
  let low = 0;
  let high = lines.length - 1;
  let active = -1;
  while (low <= high) {
    const mid = (low + high) >> 1;
    const start = lines[mid].start;
    if (start === undefined) {
      high = mid - 1;
    } else if (start > position) {
      high = mid - 1;
    } else {
      active = mid;
      low = mid + 1;
    }
  }
  return active;
}
