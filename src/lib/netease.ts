import { parseLrc } from "./lrc";
import type { LyricLine, LyricWord, Lyrics, Song } from "./types";

/** NetEase Cloud Music's web API: unofficial, no key, word timings (yrc) for many songs. */
const API = "https://music.163.com/api";
/** How far a result's duration may be from the song's, in seconds. */
const DURATION_SLACK = 3;
/** Credit lines (lyricist, composer, …) NetEase puts at the top of its LRC. */
const CREDIT = /^(作词|作曲|编曲|制作人|监制|混音|母带|录音|和声|出品|发行|词|曲)\s*[:：]/;

export type NeteaseFetch = (url: string) => Promise<Pick<Response, "ok" | "status" | "json">>;

interface NeteaseSong {
  id: number;
  name?: string;
  duration?: number;
  artists?: { name?: string }[];
}

/**
 * Parses yrc: `[lineStartMs,lineDurationMs]` then `(wordStartMs,wordDurationMs,0)word`
 * for each word. The JSON lines among them are credits, skipped.
 */
export function parseYrc(text: string): Lyrics | null {
  const lines: LyricLine[] = [];
  for (const raw of text.split(/\r?\n/)) {
    const head = /^\[(\d+),\d+\]/.exec(raw);
    if (!head) continue;
    const words: LyricWord[] = [];
    for (const word of raw.slice(head[0].length).matchAll(/\((\d+),\d+,\d+\)([^(]*)/g)) {
      const previous = words[words.length - 1];
      // A gap mark (a "word" of only spaces) belongs to the word before it.
      if (!word[2].trim()) {
        if (previous) words[words.length - 1] = { ...previous, text: previous.text + word[2] };
      } else {
        words.push({ start: Number(word[1]) / 1000, text: word[2] });
      }
    }
    const value = words.map((word) => word.text).join("").trim();
    if (!value) continue;
    words[0] = { ...words[0], text: words[0].text.trimStart() };
    const last = words.length - 1;
    words[last] = { ...words[last], text: words[last].text.trimEnd() };
    lines.push({ start: Number(head[1]) / 1000, value, words });
  }
  return lines.length ? { synced: true, lines: lines.sort((a, b) => a.start! - b.start!) } : null;
}

const normalize = (text: string) => text.toLowerCase().replace(/[\s\p{P}\p{S}]/gu, "");

/** The first result with the song's title and length, one by the same artist first. */
function bestMatch(results: NeteaseSong[], song: Song): NeteaseSong | undefined {
  const title = normalize(song.title);
  const artist = normalize(song.artist ?? "");
  const candidates = results.filter((result) => {
    const name = normalize(result.name ?? "");
    const sameTitle = name === title || name.startsWith(title) || title.startsWith(name);
    const sameLength =
      !song.duration || !result.duration || Math.abs(result.duration / 1000 - song.duration) <= DURATION_SLACK;
    return name && sameTitle && sameLength;
  });
  const byArtist = (result: NeteaseSong) =>
    artist && result.artists?.some((each) => normalize(each.name ?? "") === artist) ? 0 : 1;
  return candidates.sort((a, b) => byArtist(a) - byArtist(b))[0];
}

/**
 * The song's lyrics from NetEase Cloud Music: word timings when it has them,
 * else its LRC. Null when nothing matches; throws when a request fails, so a
 * failure is not remembered as "no lyrics".
 */
export async function fetchNetease(song: Song, get: NeteaseFetch = fetch): Promise<Lyrics | null> {
  const title = song.title.trim();
  if (!title) return null;
  const query = new URLSearchParams({ s: `${song.artist ?? ""} ${title}`.trim(), type: "1", limit: "10" });
  const search = await get(`${API}/search/get?${query}`);
  if (!search.ok) throw new Error(`NetEase answered ${search.status}`);
  const results: unknown = (await search.json())?.result?.songs;
  const match = Array.isArray(results) ? bestMatch(results, song) : undefined;
  if (!match) return null;

  const found = await get(`${API}/song/lyric/v1?${new URLSearchParams({ id: String(match.id), lv: "1", yv: "1" })}`);
  if (!found.ok) throw new Error(`NetEase answered ${found.status}`);
  const body = await found.json();
  const yrc = typeof body?.yrc?.lyric === "string" ? parseYrc(body.yrc.lyric) : null;
  if (yrc) return yrc;
  const lrc = typeof body?.lrc?.lyric === "string" ? parseLrc(body.lrc.lyric) : null;
  if (!lrc) return null;
  const lines = lrc.lines.filter((line) => !CREDIT.test(line.value));
  return lines.length ? { ...lrc, lines } : null;
}
