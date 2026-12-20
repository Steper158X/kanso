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
export function Cover(props: { id?: string; size?: number; class?: string; testID?: string }) {
  /** A local copy that failed to load: use the server's. */
  const localFailed = signal<string | null>(null);
  const source = () => coverSource(props.id, props.size ?? 300, localFailed());
  return (
    <View testID={props.testID} class={`relative overflow-hidden rounded-(--radius) bg-muted ${props.class ?? ""}`} style={glassCoverStyle()}>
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

/** The most a tilting cover leans, in degrees. */
const TILT_MAX = 9;

/**
 * Artwork that leans under the pointer, as a card does where a finger presses it: the side the
 * pointer is over sinks back, and a soft light follows it. It settles flat when the pointer leaves.
 * `class` sizes the card; `coverClass` rounds and shades the artwork inside it.
 */
export function TiltCover(props: { id?: string; size?: number; class?: string; coverClass?: string; testID?: string }) {
  const box = signal({ width: 0, height: 0 });
  /** Where the pointer is, from -1 to 1 across and down the card; `null` while it is elsewhere. */
  const pointer = signal<{ x: number; y: number } | null>(null);
  const follow = (position: { x: number; y: number }) => {
    const { width, height } = box();
    if (!width || !height) return;
    const clamp = (value: number) => Math.max(-1, Math.min(1, value));
    pointer.set({ x: clamp((position.x / width) * 2 - 1), y: clamp((position.y / height) * 2 - 1) });
  };
  const at = () => pointer() ?? { x: 0, y: 0 };
  return (
    <View
      testID={props.testID}
      class={`relative ${props.class ?? ""}`}
      onLayout={({ bounds }) => box.set({ width: bounds.size.width, height: bounds.size.height })}
      onMouseMove={(event) => follow(event.position)}
      onMouseLeave={() => pointer.set(null)}
      style={{
        transform: [
          { perspective: 900 },
          { rotateX: `${(-at().y * TILT_MAX).toFixed(2)}deg` },
          { rotateY: `${(at().x * TILT_MAX).toFixed(2)}deg` },
          { scale: pointer() ? 1.02 : 1 },
        ],
        transitionProperty: "transform",
        // Quick while following the pointer, slower to settle back.
        transitionDuration: pointer() ? 120 : 500,
        transitionTimingFunction: "cubic-bezier(0.22, 1, 0.36, 1)",
      }}
    >
      <Cover id={props.id} size={props.size} class={`size-full ${props.coverClass ?? ""}`} />
      <View
        testID={props.testID ? `${props.testID}-light` : undefined}
        class="absolute inset-0 rounded-xl"
        style={{
          pointerEvents: "none",
          backgroundImage: `radial-gradient(circle at ${Math.round((at().x + 1) * 50)}% ${Math.round((at().y + 1) * 50)}%, rgba(255, 255, 255, 0.22), rgba(255, 255, 255, 0) 60%)`,
          opacity: pointer() ? 1 : 0,
          transitionProperty: "opacity",
          transitionDuration: 300,
        }}
      />
    </View>
  );
}
