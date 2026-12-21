import { Clipboard, openUrl, resource, Scroll, signal, Text, View, type JSX } from "nsh";
import { Input } from "nsh/base";
import { Button } from "./button";
import { t, type MessageKey } from "../i18n";
import { glassPopoverStyle, isGlass } from "../lib/glass";
import { extraRows, knownRows, type InfoRow, type RawSong } from "../lib/song-info";
import { subsonicErrorKey } from "../lib/subsonic";
import type { Song } from "../lib/types";
import { useServers } from "../state/servers";
import { Segmented } from "./common";
import { Check } from "./controls";
import { Cover } from "./cover";
import { PopupDialog } from "./title-bar";

const infoSong = signal<Song | null>(null);
/** What the share dialog makes a link to: song, album or playlist ids, named by `name` under `title`. */
type ShareTarget = { ids: string[]; name: string; title: MessageKey };
const shareTarget = signal<ShareTarget | null>(null);

/** Shows every field the server has for `song`. */
export const openSongInfo = (song: Song) => infoSong.set(song);
/** Makes a public link to `song` (Subsonic `createShare`). */
export const openShare = (song: Song) => shareTarget.set({ ids: [song.id], name: song.title, title: "share.title" });
/** Makes a public link to several items at once (an artist's albums). */
export const openShareItems = (target: ShareTarget) => shareTarget.set(target);

export function Sheet(props: { testID: string; open: boolean; title: string; onClose: () => void; children: JSX.Element }) {
  return (
    <PopupDialog
      testID={props.testID}
      open={props.open}
      label={props.title}
      onClose={() => props.onClose()}
      class={`max-h-[85%] max-w-lg gap-3 rounded-xl border border-border p-5 ${isGlass() ? "" : "bg-popover"}`}
      style={glassPopoverStyle()}
    >
      <View class="flex-row items-center">
        <Text class="flex-1 text-lg font-semibold text-popover-foreground">{props.title}</Text>
        <Button class="rounded-(--radius) px-3 py-1 active:bg-muted" onPress={() => props.onClose()}>
          <Text class="text-sm text-muted-foreground">{t("action.close")}</Text>
        </Button>
      </View>
      {props.children}
    </PopupDialog>
  );
}

export function InfoList(props: { rows: InfoRow[] }) {
  return (
    <View class="gap-1.5">
      <Each of={props.rows}>
        {(row) => (
          <View class="flex-row gap-3">
            <Text class="w-28 text-sm text-muted-foreground">{row().label}</Text>
            <Text class="select-text flex-1 text-sm text-popover-foreground">
              {row().value}
            </Text>
          </View>
        )}
      </Each>
    </View>
  );
}

function SongInfoDialog() {
  const servers = useServers();
  // List rows carry only what their endpoint returned; getSong has every field.
  const full = resource(
    () => infoSong(),
    async (song) => {
      const client = servers.client();
      if (!client) return song as RawSong;
      return client.getSong(song.id).catch(() => song as RawSong);
    },
  );
  const song = () => (full() ?? infoSong() ?? {}) as RawSong;
  return (
    <Sheet testID="song-info" open={Boolean(infoSong())} title={t("action.songInfo")} onClose={() => infoSong.set(null)}>
      <View class="flex-row items-center gap-3">
        <Cover id={song().coverArt} size={120} class="size-14" />
        <View class="flex-1">
          <Text class="line-clamp-2 font-medium text-popover-foreground">{song().title ?? ""}</Text>
          <Text class="line-clamp-1 text-sm text-muted-foreground">{song().artist ?? t("common.unknownArtist")}</Text>
        </View>
      </View>
      <Scroll class="shrink" contentClass="gap-4">
        <InfoList rows={knownRows(song())} />
        <If when={full() && extraRows(song()).length}>
          <Text class="text-sm font-medium text-popover-foreground">{t("info.more")}</Text>
          <InfoList rows={extraRows(song())} />
        </If>
        <If when={full.loading()}>
          <Text class="text-xs text-muted-foreground">{t("common.loading")}</Text>
        </If>
      </Scroll>
    </Sheet>
  );
}

type Preset = "default" | "day" | "week" | "month" | "year";
const PRESET_DAYS: Record<Preset, number> = { default: 0, day: 1, week: 7, month: 30, year: 365 };

function ShareDialog() {
  const servers = useServers();
  const preset = signal<Preset>("default");
  const description = signal("");
  const downloadable = signal(false);
  const busy = signal(false);
  const link = signal("");
  const error = signal("");
  const copied = signal(false);

  function close() {
    shareTarget.set(null);
    preset.set("default");
    description.set("");
    downloadable.set(false);
    link.set("");
    error.set("");
    copied.set(false);
  }

  async function create() {
    const target = shareTarget();
    const client = servers.client();
    if (!target || !client || busy()) return;
    busy.set(true);
    error.set("");
    try {
      const days = PRESET_DAYS[preset()];
      link.set(
        await client.createShare(target.ids, {
          description: description().trim() || undefined,
          expires: days ? new Date(Date.now() + days * 86_400_000) : null,
          downloadable: downloadable(),
        }),
      );
    } catch (e) {
      error.set(t(subsonicErrorKey(e) as MessageKey));
    } finally {
      busy.set(false);
    }
  }

  return (
    <Sheet testID="share" open={Boolean(shareTarget())} title={t(shareTarget()?.title ?? "share.title")} onClose={close}>
      <Text class="line-clamp-1 text-sm text-muted-foreground">{shareTarget()?.name ?? ""}</Text>
      <If
        when={link()}
        else={
          <View class="gap-3">
            <Text class="text-sm font-medium text-popover-foreground">{t("share.expiration")}</Text>
            <Segmented<Preset>
              value={preset()}
              onChange={(value) => preset.set(value)}
              options={(Object.keys(PRESET_DAYS) as Preset[]).map((value) => ({
                value,
                label: t(`share.preset.${value}` as MessageKey),
              }))}
            />
            <Text class="text-sm font-medium text-popover-foreground">{t("share.description")}</Text>
            <Input
              value={description()}
              class="rounded-(--radius) border border-input px-3 py-2 text-foreground placeholder:text-muted-foreground"
              onChange={({ value }) => description.set(value)}
            />
            <View class="flex-row items-center gap-3">
              <Check checked={downloadable()} accessibilityLabel={t("share.downloadable")} onChange={(v) => downloadable.set(v)} />
              <View class="flex-1">
                <Text class="text-popover-foreground">{t("share.downloadable")}</Text>
                <Text class="text-xs text-muted-foreground">{t("share.downloadableHint")}</Text>
              </View>
            </View>
            <If when={error()}>
              <Text class="text-sm text-destructive">{error()}</Text>
            </If>
            <Button
              testID="share-create"
              busy={busy()}
              class="rounded-(--radius) bg-primary px-4 py-2 active:bg-primary/90"
              onPress={() => void create()}
            >
              <Text class="text-center text-primary-foreground">{busy() ? t("share.creating") : t("action.share")}</Text>
            </Button>
          </View>
        }
      >
        <Text class="text-sm font-medium text-popover-foreground">{t("share.link")}</Text>
        <Text testID="share-link" class="select-text rounded-(--radius) border border-input p-3 text-sm text-foreground">
          {link()}
        </Text>
        <View class="flex-row gap-2">
          <Button
            testID="share-copy"
            class="flex-1 rounded-(--radius) bg-primary px-4 py-2"
            onPress={() => void Clipboard.writeText(link()).then(() => copied.set(true))}
          >
            <Text class="text-center text-primary-foreground">{t(copied() ? "share.copied" : "share.copy")}</Text>
          </Button>
          <Button class="flex-1 rounded-(--radius) border border-input px-4 py-2" onPress={() => void openUrl(link())}>
            <Text class="text-center text-foreground">{t("share.open")}</Text>
          </Button>
        </View>
      </If>
    </Sheet>
  );
}

/** The song dialogs the track menus open; mounted once by the app. */
export function SongDialogs() {
  return (
    <>
      <SongInfoDialog />
      <ShareDialog />
    </>
  );
}
