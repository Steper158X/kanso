import type { SubsonicClient } from "../lib/subsonic";
import type { Song } from "../lib/types";

/** How many songs a radio asks Navidrome for at a time. */
export const RADIO_BATCH = 30;
/** Songs a radio keeps behind the current one; older ones are dropped. */
export const RADIO_HISTORY_LIMIT = 50;
/** Fewer new songs than this and the radio also tries the broader sources. */
const RADIO_MIN = 10;
/** A radio source slower than this is skipped so the queue fills quickly. */
const RADIO_SOURCE_TIMEOUT = 8000;

type RadioClient = Pick<
  SubsonicClient,
  "getSimilarSongs" | "getSimilarSongs2" | "getTopSongs" | "getSongsByGenre" | "getRandomSongs"
>;

export function shuffled<T>(items: T[]): T[] {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("Timed out")), ms);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error) => {
        clearTimeout(timer);
        reject(error);
      },
    );
  });
}

/**
 * Asks Navidrome for songs like the seed, from the closest match outwards:
 * similar songs, similar artists, the artist's top songs, the same genre
 * and finally random songs. Similarity needs an external agent (Last.fm)
 * that often knows nothing about a song, so the later sources keep the
 * radio from running dry. Anything in `exclude` is dropped so the radio
 * does not repeat itself.
 */
export async function fetchRadioSongs(
  client: RadioClient,
  seed: Song,
  exclude: Set<string>,
  timeoutMs = RADIO_SOURCE_TIMEOUT,
): Promise<Song[]> {
  const sources: Array<[string, () => Promise<Song[]>]> = [
    ["getSimilarSongs", () => client.getSimilarSongs(seed.id, RADIO_BATCH)],
    ["getSimilarSongs2", async () => (seed.artistId ? client.getSimilarSongs2(seed.artistId, RADIO_BATCH) : [])],
    ["getTopSongs", async () => (seed.artist ? client.getTopSongs(seed.artist, RADIO_BATCH) : [])],
    ["getSongsByGenre", async () => (seed.genre ? shuffled(await client.getSongsByGenre(seed.genre, 200)) : [])],
    ["getRandomSongs", () => client.getRandomSongs(RADIO_BATCH)],
  ];

  // Ask every source at once; a slow similarity lookup on the server must
  // not hold up the broader sources behind it.
  const pending = sources.map(([name, load]) => [name, withTimeout(load(), timeoutMs)] as const);
  for (const [, promise] of pending) promise.catch(() => undefined);

  const seen = new Set(exclude);
  const found: Song[] = [];
  for (const [name, promise] of pending) {
    if (found.length >= RADIO_MIN) break;
    let songs: Song[] = [];
    try {
      songs = await promise;
    } catch (error) {
      console.warn(`Radio: ${name} failed`, error);
    }
    for (const song of songs) {
      if (!song?.id || seen.has(song.id)) continue;
      seen.add(song.id);
      found.push(song);
      if (found.length >= RADIO_BATCH) break;
    }
  }
  return found;
}
