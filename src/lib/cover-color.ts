import { readFile } from "fs/promises";
import { CoverColors, type Rgb } from "kanso-native";
import { computed, network, resource } from "nsh";
import { useCoverCache, type CoverCache } from "../state/cover-cache";
import { useDownloads } from "../state/downloads";

type CoverRequest = Parameters<CoverCache["readBytes"]>[0];

/**
 * The bytes a cover's color is read from: the copy saved beside a downloaded
 * song first (it works offline), else the cover cache or the server. Read
 * from disk, never through `fetch`: NSH's `fetch` does not open `file:` URLs.
 */
export async function coverBytes(
  request: CoverRequest,
  downloadedPath: string | null,
  cache: Pick<CoverCache, "readBytes">,
  read: (path: string) => Promise<Uint8Array> = (path) => readFile(path),
): Promise<Uint8Array | null> {
  if (downloadedPath) {
    const bytes = await read(downloadedPath).catch(() => null);
    if (bytes?.length) return bytes;
  }
  return cache.readBytes(request);
}

const colors = new Map<string, Promise<Rgb | null>>();

/**
 * The main color of the cover `load` reads, by `key` (a cover cache key, so a
 * server, its user, the cover and its size): read once, a failure forgotten
 * so the next visit tries again.
 */
export function coverColor(key: string, load: () => Promise<Uint8Array | null>): Promise<Rgb | null> {
  let color = colors.get(key);
  if (!color) {
    color = Promise.resolve()
      .then(load)
      .then((bytes) => bytes?.length ? CoverColors.dominant(bytes) : null)
      .catch(() => null)
      .then((rgb) => {
        if (!rgb) colors.delete(key);
        return rgb;
      });
    colors.set(key, color);
  }
  return color;
}

export function useCoverColor(coverArt: () => string | undefined) {
  const cache = useCoverCache();
  const downloads = useDownloads();
  const source = computed(() => {
    const id = coverArt();
    if (!id) return null;
    const request = cache.request(id, 64);
    if (!request) return null;
    return { request, path: downloads.localCoverPathFor(id, request.serverId), online: network().online };
  });
  const color = resource(source, async ({ request, path }) => ({
    key: request.key,
    rgb: await coverColor(request.key, () => coverBytes(request, path, cache)),
  }));
  return () => {
    const result = color();
    return result && result.key === source()?.request.key ? result.rgb : undefined;
  };
}
