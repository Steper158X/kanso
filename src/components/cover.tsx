import { Image, network, signal, View } from "nsh";
import { glassCoverSheenStyle, glassCoverStyle, isGlass } from "../lib/glass";
import { Icon } from "./icon";
import { SAVED_COVER_SIZE, useDownloads } from "../state/downloads";
import { useCoverCache } from "../state/cover-cache";
import { useServers } from "../state/servers";

/**
 * Where to load a cover from: the copy saved with a download when it is large
 * enough or the device is offline, else the disk cache (`state/cover-cache`),
 * else the server. `skipLocal` is a local copy that failed to load.
 */
export function coverSource(id: string | undefined, size: number, skipLocal?: string | null) {
  if (!id) return undefined;
  const local = useDownloads().localCoverFor(id);
  const client = useServers().client();
  if (local && local !== skipLocal && (size <= SAVED_COVER_SIZE || !client || !network().online)) return local;
  const cached = useCoverCache().lookup(id, size);
  if (cached && cached !== skipLocal) return cached;
  return client ? client.coverSrc(id, size) : local && local !== skipLocal ? local : undefined;
}

/** Album or song artwork: from `coverSource`, or a placeholder. */
export function Cover(props: { id?: string; size?: number; class?: string }) {
  /** A local copy that failed to load: use the server's. */
  const localFailed = signal<string | null>(null);
  const source = () => coverSource(props.id, props.size ?? 300, localFailed());
  return (
    <View class={`relative overflow-hidden rounded-(--radius) bg-muted ${props.class ?? ""}`} style={glassCoverStyle()}>
      <If when={source()} else={<View class="flex-1 items-center justify-center"><Icon name="Music" size={22} color="muted-foreground" /></View>}>
        <Image
          src={source()}
          class="size-full"
          onError={() => {
            const failed = source();
            if (!failed?.startsWith("file:")) return;
            useCoverCache().forget(failed);
            localFailed.set(failed);
          }}
        />
      </If>
      <If when={isGlass()}>
        <View class="absolute inset-0" style={glassCoverSheenStyle()} />
      </If>
    </View>
  );
}
