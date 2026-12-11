import { parseLrc, parseLyricsfile } from "./lrc";
import type { Lyrics, Song } from "./types";
import { appVersion } from "./updates";

/** LRCLIB (lrclib.net): a free, open lyrics database that needs no key. */
const API = "https://lrclib.net/api";
/** How far a record's duration may be from the song's, in seconds. */
const DURATION_SLACK = 3;

interface LrclibRecord {
  duration?: number;
  instrumental?: boolean;
  hasWordSync?: boolean;
  plainLyrics?: string | null;
  syncedLyrics?: string | null;
  lyricsfile?: string | null;
}

export type LrclibFetch = (url: string, init: RequestInit) => Promise<Pick<Response, "ok" | "status" | "json">>;

/** The record's best lyrics: word timings, then synced lines, then plain text. */
export function recordLyrics(record: LrclibRecord): Lyrics | null {
  if (record.instrumental) return null;
  return (
    (record.hasWordSync && record.lyricsfile ? parseLyricsfile(record.lyricsfile) : null) ??
    (record.syncedLyrics ? parseLrc(record.syncedLyrics) : null) ??
    (record.plainLyrics ? parseLrc(record.plainLyrics) : null)
  );
}

/** Among search results, the closest in duration, preferring word timings, then synced lines. */
function bestMatch(records: LrclibRecord[], duration?: number): LrclibRecord | undefined {
  const rank = (record: LrclibRecord) => (record.hasWordSync ? 0 : record.syncedLyrics ? 1 : 2);
  return records
    .filter((record) => !record.instrumental && (record.plainLyrics || record.syncedLyrics))
    .filter((record) => !duration || !record.duration || Math.abs(record.duration - duration) <= DURATION_SLACK)
    .sort((a, b) => rank(a) - rank(b))[0];
}

/**
 * The song's lyrics from LRCLIB: an exact match by title, artist, album and
 * duration, else the best search result. Null when LRCLIB has none; throws
 * when the request fails, so a failure is not remembered as "no lyrics".
 */
export async function fetchLrclib(song: Song, get: LrclibFetch = fetch): Promise<Lyrics | null> {
  const title = song.title.trim();
  const artist = song.artist?.trim();
  if (!title || !artist) return null;
  const init = { headers: { "Lrclib-Client": `Kanso ${appVersion()} (https://github.com/Steper158X/kanso)` } };
  const duration = song.duration && song.duration >= 1 && song.duration <= 3600 ? Math.round(song.duration) : undefined;

  const exact = new URLSearchParams({ track_name: title, artist_name: artist });
  if (song.album) exact.set("album_name", song.album);
  if (duration) exact.set("duration", String(duration));
  const found = await get(`${API}/get?${exact}`, init);
  if (found.ok) return recordLyrics(await found.json());
  if (found.status !== 404) throw new Error(`LRCLIB answered ${found.status}`);

  const search = await get(`${API}/search?${new URLSearchParams({ track_name: title, artist_name: artist })}`, init);
  if (!search.ok) throw new Error(`LRCLIB answered ${search.status}`);
  const results: unknown = await search.json();
  const match = Array.isArray(results) ? bestMatch(results, duration) : undefined;
  return match ? recordLyrics(match) : null;
}
