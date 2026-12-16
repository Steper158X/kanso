/**
 * A public URL of an album's cover, for places that show it to other people
 * (Discord). The server's own cover URL carries the user's login token, so it
 * never leaves the app: the cover is looked up by album instead.
 *
 * First the Cover Art Archive (coverartarchive.org), by the album's
 * MusicBrainz release ID when the server reports one: the exact release.
 * Else the iTunes Search API (itunes.apple.com), by artist and album name.
 * Neither needs a key.
 */

export type CoverFetch = (url: string) => Promise<Pick<Response, "ok" | "status" | "json">>;

export interface CoverQuery {
  artist?: string;
  album?: string;
  /** The album's MusicBrainz release ID. */
  musicBrainzId?: string;
}

const CAA = "https://coverartarchive.org/release";
const ITUNES = "https://itunes.apple.com/search";
const MBID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The release's front cover on the Cover Art Archive; null when it has none. */
async function coverArtArchive(mbid: string, get: CoverFetch): Promise<string | null> {
  const id = mbid.trim().toLowerCase();
  if (!MBID.test(id)) return null;
  const found = await get(`${CAA}/${id}`);
  if (!found.ok) return null;
  const body = (await found.json()) as { images?: { front?: boolean }[] } | null;
  if (!body?.images?.some((image) => image.front)) return null;
  // A stable URL that redirects to the 500 px thumbnail.
  return `${CAA}/${id}/front-500`;
}

/** Lowercase letters and digits only, an edition note ("(Deluxe)", "- EP") taken off. */
export function normalizeName(name: string): string {
  return name
    .toLowerCase()
    .normalize("NFKC")
    .replace(/\s*[([][^)\]]*[)\]]\s*$/u, "")
    .replace(/\s+-\s+(single|ep)$/u, "")
    .replace(/[^\p{L}\p{N}]+/gu, "");
}

interface ItunesAlbum {
  artistName?: string;
  collectionName?: string;
  artworkUrl100?: string;
}

/** The album's artwork on iTunes, matched by artist and name; null when none matches. */
async function itunes(artist: string, album: string, get: CoverFetch): Promise<string | null> {
  const wantArtist = normalizeName(artist);
  const wantAlbum = normalizeName(album);
  if (!wantArtist || !wantAlbum) return null;
  const params = new URLSearchParams({ term: `${artist} ${album}`, media: "music", entity: "album", limit: "10" });
  const found = await get(`${ITUNES}?${params}`);
  if (!found.ok) return null;
  const body = (await found.json()) as { results?: ItunesAlbum[] } | null;
  const match = (body?.results ?? []).find((result) => {
    const name = normalizeName(result.collectionName ?? "");
    const by = normalizeName(result.artistName ?? "");
    return name === wantAlbum && (by === wantArtist || by.includes(wantArtist) || wantArtist.includes(by));
  });
  const art = match?.artworkUrl100;
  if (!art?.startsWith("https://")) return null;
  return art.replace(/\/\d+x\d+bb\.(jpg|png)$/u, "/600x600bb.$1");
}

/**
 * The album's public cover URL, or null when neither source has it. A failed
 * request counts as "none": the caller shows no cover and goes on.
 */
export async function findPublicCover(query: CoverQuery, get: CoverFetch = fetch): Promise<string | null> {
  try {
    if (query.musicBrainzId) {
      const cover = await coverArtArchive(query.musicBrainzId, get);
      if (cover) return cover;
    }
    if (query.artist && query.album) return await itunes(query.artist, query.album, get);
  } catch {
    // Offline or a bad answer: no cover.
  }
  return null;
}
