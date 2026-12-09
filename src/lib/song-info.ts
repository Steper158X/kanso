// The song info dialog's rows, from StepUnder's components/song-info-dialog.tsx.
import { intlLocale, t, type MessageKey } from "../i18n";
import { formatBytes, formatTime } from "./format";
import type { Song } from "./types";


export type RawSong = Song & Record<string, any>;

export interface InfoRow {
  label: string;
  value: string;
}

export function names(value: unknown): string {
  if (!Array.isArray(value)) return "";
  return value
    .map((item) => (typeof item === "string" ? item : item?.name))
    .filter(Boolean)
    .join(", ");
}

export function formatDateTime(value?: string): string {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleString(intlLocale(), {
    dateStyle: "medium",
    timeStyle: "short",
  });
}

export function text(value: unknown): string {
  if (value === undefined || value === null || value === "") return "";
  return String(value);
}

/** Fields shown with their own label; everything else lands in "More details". */
const KNOWN_KEYS = new Set([
  "id",
  "title",
  "artist",
  "artists",
  "displayArtist",
  "album",
  "albumArtists",
  "displayAlbumArtist",
  "track",
  "discNumber",
  "year",
  "genre",
  "genres",
  "duration",
  "suffix",
  "contentType",
  "bitRate",
  "samplingRate",
  "bitDepth",
  "channelCount",
  "size",
  "bpm",
  "playCount",
  "played",
  "created",
  "path",
  "comment",
  // Internal ids and flags with no meaning to the listener.
  "coverArt",
  "albumId",
  "artistId",
  "parent",
  "isDir",
  "isVideo",
  "type",
  "mediaType",
  "starred",
]);

export function knownRows(song: RawSong): InfoRow[] {
  const row = (key: MessageKey, value: string): InfoRow => ({
    label: t(key),
    value,
  });
  const format = [song.suffix?.toUpperCase(), song.contentType]
    .filter(Boolean)
    .join(" · ");
  const disc = song.discNumber ? String(song.discNumber) : "";
  return [
    row("info.title", text(song.title)),
    row("info.artist", text(song.displayArtist) || names(song.artists) || text(song.artist)),
    row("info.album", text(song.album)),
    row("info.albumArtist", text(song.displayAlbumArtist) || names(song.albumArtists)),
    row("info.track", text(song.track)),
    row("info.disc", disc),
    row("info.year", song.year ? String(song.year) : ""),
    row("info.genre", names(song.genres) || text(song.genre)),
    row("info.duration", song.duration ? formatTime(song.duration) : ""),
    row("info.format", format),
    row("info.bitRate", song.bitRate ? `${song.bitRate} kbps` : ""),
    row(
      "info.sampleRate",
      song.samplingRate ? `${(song.samplingRate / 1000).toFixed(1)} kHz` : "",
    ),
    row("info.bitDepth", song.bitDepth ? `${song.bitDepth}-bit` : ""),
    row("info.channels", text(song.channelCount)),
    row("info.size", formatBytes(song.size)),
    row("info.bpm", song.bpm ? String(song.bpm) : ""),
    row("info.playCount", text(song.playCount ?? 0)),
    row("info.lastPlayed", formatDateTime(song.played)),
    row("info.added", formatDateTime(song.created)),
    row("info.comment", text(song.comment)),
    row("info.path", text(song.path)),
    row("info.id", text(song.id)),
  ].filter((item) => item.value);
}

/** Any other field the server sent, flattened one level deep. */
export function extraRows(song: RawSong): InfoRow[] {
  const rows: InfoRow[] = [];
  for (const [key, value] of Object.entries(song)) {
    if (KNOWN_KEYS.has(key) || value === null || value === undefined) continue;
    if (Array.isArray(value)) {
      const joined = names(value);
      if (joined) rows.push({ label: key, value: joined });
    } else if (typeof value === "object") {
      for (const [inner, innerValue] of Object.entries(value)) {
        if (innerValue !== null && typeof innerValue !== "object") {
          rows.push({ label: `${key}.${inner}`, value: String(innerValue) });
        }
      }
    } else if (value !== "") {
      rows.push({ label: key, value: String(value) });
    }
  }
  return rows;
}
