import { signal, Text, View } from "nsh";
import { Button } from "./button";
import { t } from "../i18n";
import { formatTime } from "../lib/format";
import type { Song } from "../lib/types";
import { usePlayer } from "../player/store";
import { useDownloads } from "../state/downloads";
import { Cover } from "./cover";
import { Icon } from "./icon";
import { ContextDropdown } from "./dropdown";
import { toggleStar, TrackMenu, trackMenu } from "./track-menu";

/** The song's artists as one line, as StepUnder's phones showed them. */
export function artistLine(song: Song) {
  const names = (song.artists ?? []).map((artist) => artist.name).filter(Boolean);
  return names.length ? names.join(", ") : (song.artist ?? t("common.unknownArtist"));
}

export function LikeButton(props: { song: Song; size?: number }) {
  const player = usePlayer();
  const busy = signal(false);
  const starred = () => player.isStarred(props.song);
  return (
    <Button
      testID={`like-${props.song.id}`}
      accessibilityLabel={t(starred() ? "action.unlike" : "action.like")}
      selected={starred()}
      busy={busy()}
      class="rounded-(--radius) p-2 active:bg-muted"
      onPress={() => {
        busy.set(true);
        void toggleStar(props.song).finally(() => busy.set(false));
      }}
    >
      <Icon name="Heart" size={props.size ?? 16} filled={starred()} color={starred() ? "primary" : "muted-foreground"} />
    </Button>
  );
}

/**
 * One song in a list: number or cover, title and artists, the heart, the
 * menu and the length. A press plays it (`onPlay`).
 */
export function TrackRow(props: {
  song: Song;
  index: number;
  onPlay: () => void;
  /** Album artwork instead of the track number (playlists, search, favorites). */
  cover?: boolean;
  onRemove?: () => void;
  inAlbum?: boolean;
}) {
  const player = usePlayer();
  const downloads = useDownloads();
  const current = () => player.isCurrent(props.song.id);
  const menu = trackMenu(props);
  return (
    <ContextDropdown entries={menu.entries} onSelect={menu.select}>
    <View
      testID={`track-${props.song.id}`}
      class={`flex-row items-center gap-1 rounded-(--radius) pr-1 transition-colors duration-150 hover:bg-foreground/6 ${
        current() ? "bg-primary/8" : ""
      }`}
    >
      <Button
        testID={`song-${props.song.id}`}
        class="flex-1 flex-row items-center gap-3 rounded-(--radius) px-2 py-2 active:bg-foreground/10"
        onPress={() => props.onPlay()}
      >
        <If
          when={props.cover}
          else={
            <View class="w-6 items-end">
              <If
                when={current()}
                else={
                  <Text class="text-sm text-muted-foreground">{String(props.song.track ?? props.index + 1)}</Text>
                }
              >
                <Icon name="AudioLines" size={16} color="primary" />
              </If>
            </View>
          }
        >
          <Cover id={props.song.coverArt} size={96} class="size-11 rounded-md" />
        </If>
        <View class="flex-1">
          <Text class={`line-clamp-1 ${current() ? "text-primary" : "text-foreground"}`}>{props.song.title}</Text>
          <View class="flex-row items-center gap-1">
            <If when={downloads.status(props.song)?.state === "done"}>
              <Icon name="ArrowDownToLine" size={12} color="primary" />
            </If>
            <Text class="flex-1 line-clamp-1 text-xs text-muted-foreground">{artistLine(props.song)}</Text>
          </View>
        </View>
        <Text class="text-xs text-muted-foreground">{formatTime(props.song.duration)}</Text>
      </Button>
      <LikeButton song={props.song} />
      <TrackMenu song={props.song} onPlay={props.onPlay} onRemove={props.onRemove} inAlbum={props.inAlbum} />
    </View>
    </ContextDropdown>
  );
}
