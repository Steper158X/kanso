import type { SubsonicClient } from "./subsonic";
import type { Artist } from "./types";

/** A biography as plain text, with the "Read more" link it ended on kept apart. */
export interface Biography {
  text: string;
  link?: { label: string; url: string };
}

export interface ArtistInfo {
  biography: Biography | null;
  similarArtists: Artist[];
}

const NAMED_ENTITIES: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
  ndash: "–",
  mdash: "—",
  hellip: "…",
  lsquo: "‘",
  rsquo: "’",
  ldquo: "“",
  rdquo: "”",
  copy: "©",
  reg: "®",
};

function decodeEntities(text: string): string {
  return text.replace(/&(#x[0-9a-f]+|#[0-9]+|[a-z]+);/gi, (entity, code: string) => {
    if (code[0] === "#") {
      const value = code[1] === "x" || code[1] === "X" ? parseInt(code.slice(2), 16) : parseInt(code.slice(1), 10);
      return Number.isFinite(value) && value > 0 && value <= 0x10ffff ? String.fromCodePoint(value) : "";
    }
    return NAMED_ENTITIES[code.toLowerCase()] ?? entity;
  });
}

/** HTML to plain text: blocks and `<br>` become line breaks, every other tag goes. */
function toPlainText(html: string): string {
  const text = html
    .replace(/<!--[\s\S]*?(-->|$)/g, "")
    .replace(/<(script|style|iframe|object|template)\b[\s\S]*?(<\/\1\s*>|$)/gi, "")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|div|li|h[1-6])\s*>/gi, "\n\n")
    .replace(/<\/?[a-z][^>]*>/gi, "")
    // A tag cut off at the end of the text.
    .replace(/<\/?[a-z][^>]*$/i, "")
    .replace(/\r\n?/g, "\n");
  // Escaped markup (`&lt;b&gt;`) would only show as text, but reads better gone.
  return decodeEntities(text)
    .replace(/<\/?[a-z][^>]*>/gi, "")
    .replace(/[ \t\f\v\u00a0]+/g, " ")
    .replace(/ *\n */g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function safeUrl(raw: string): string | undefined {
  try {
    const url = new URL(decodeEntities(raw.trim()));
    return url.protocol === "https:" || url.protocol === "http:" ? url.toString() : undefined;
  } catch {
    return undefined;
  }
}

/** The last `<a href>` when nothing but space or punctuation follows it. */
const TRAILING_LINK = /<a\b[^>]*?\bhref\s*=\s*("([^"]*)"|'([^']*)'|([^\s>]+))[^>]*>((?:(?!<\/?a\b)[\s\S])*?)<\/a\s*>[\s.]*$/i;

/**
 * A server biography (HTML from Last.fm, through Navidrome) as plain text. A
 * trailing link such as "Read more on Last.fm" is kept as `link` when it is
 * http(s); nothing of the HTML is ever rendered. Empty text gives null.
 */
export function parseBiography(html: string | undefined): Biography | null {
  if (!html) return null;
  let body = html;
  let link: Biography["link"];
  const match = TRAILING_LINK.exec(body);
  if (match) {
    const url = safeUrl(match[2] ?? match[3] ?? match[4] ?? "");
    const label = toPlainText(match[5]);
    body = body.slice(0, match.index);
    if (url) link = { label: label || url, url };
  }
  const text = toPlainText(body);
  if (!text) return null;
  return link ? { text, link } : { text };
}

const INFO_CACHE_LIMIT = 50;
const infoCache = new Map<string, ArtistInfo>();

type InfoClient = Pick<SubsonicClient, "baseUrl" | "getArtistInfo2">;

/**
 * An artist's biography and similar artists, cached per server like lyrics. A
 * failed lookup gives nothing and is not cached, so the next visit tries again.
 * Similar artists without an id (not in the library) are left out.
 */
export async function loadArtistInfo(client: InfoClient, artistId: string): Promise<ArtistInfo> {
  const key = `${client.baseUrl}|${artistId}`;
  const hit = infoCache.get(key);
  if (hit) {
    // Move it to the back so the cache drops the least recently used.
    infoCache.delete(key);
    infoCache.set(key, hit);
    return hit;
  }
  let raw: Awaited<ReturnType<InfoClient["getArtistInfo2"]>>;
  try {
    raw = await client.getArtistInfo2(artistId);
  } catch {
    return { biography: null, similarArtists: [] };
  }
  const info: ArtistInfo = {
    biography: parseBiography(raw.biography),
    similarArtists: raw.similarArtists.filter((artist) => artist?.id && artist.id !== artistId && artist.name),
  };
  infoCache.set(key, info);
  if (infoCache.size > INFO_CACHE_LIMIT) infoCache.delete(infoCache.keys().next().value!);
  return info;
}

/** For tests: forget every cached artist. */
export function clearArtistInfoCache() {
  infoCache.clear();
}
