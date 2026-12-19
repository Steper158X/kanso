import type { StreamOptions } from "../lib/subsonic";
import type { Song } from "../lib/types";

const DSD_SUFFIX = /^\.?(dsf|dff|dsd)$/i;
const DSD_MIME = /^(?:audio|application)\/(?:x-)?(?:dsf|dff|dsd|dsdiff)$/i;
const FLAC_SUFFIX = /^\.?flac$/i;
const FLAC_MIME = /^audio\/(?:x-)?flac$/i;
const COMPATIBILITY_FLAC = { format: "flac" } as const;
/**
 * For a FLAC source. Navidrome hands back the original file when asked for
 * the format it already has, so a FLAC "conversion" of a FLAC is the same
 * bytes that just failed (Windows' player gives up on a FLAC whose metadata,
 * usually cover art, is over about 4 MB). MP3 is a real conversion and opens
 * everywhere.
 */
const COMPATIBILITY_MP3 = { format: "mp3", maxBitRate: 320 } as const;

export interface StreamPlan {
  useLocal: boolean;
  primary: StreamOptions;
  compatibility?: StreamOptions;
}

export function planStream(
  song: Pick<Song, "suffix" | "contentType">,
  engine: "web" | "android" | "mpv",
  preferred: StreamOptions,
  localPath: string | null,
): StreamPlan {
  if (engine === "mpv") return { useLocal: !!localPath, primary: preferred };

  const dsd = DSD_SUFFIX.test(song.suffix?.trim() ?? "") ||
    DSD_MIME.test(song.contentType?.split(";", 1)[0].trim() ?? "");
  const localSuffix = localPath?.split(/[\\/]/).pop()?.match(/\.[^.]+$/)?.[0];
  const localDsd = localSuffix ? DSD_SUFFIX.test(localSuffix) : dsd;
  const flac = FLAC_SUFFIX.test(song.suffix?.trim() ?? "") ||
    FLAC_MIME.test(song.contentType?.split(";", 1)[0].trim() ?? "");
  const primary: StreamOptions = dsd || (localPath && localDsd) ? COMPATIBILITY_FLAC : preferred;
  const limited = (primary.maxBitRate ?? 0) > 0;
  const original = !limited && (!primary.format || primary.format === "raw" || primary.format === "flac");
  let compatibility: StreamOptions | undefined = COMPATIBILITY_FLAC;
  if (flac && !dsd && original) compatibility = COMPATIBILITY_MP3;
  else if (primary.format === "flac" && !limited) compatibility = undefined;
  return { useLocal: !!localPath && !localDsd, primary, compatibility };
}
