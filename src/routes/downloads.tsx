import { List, Text, View } from "nsh";
import { Button } from "../components/button";
import { EmptyState, pageWide } from "../components/common";
import { Icon } from "../components/icon";
import { floatingScrollInset } from "../components/player-bar";
import { TrackRow } from "../components/track-row";
import { t } from "../i18n";
import { formatBytes } from "../lib/format";
import { pageBgClass } from "../lib/glass";
import { usePlayer } from "../player/store";
import { useDownloads } from "../state/downloads";
import { useServers } from "../state/servers";

/** Songs saved on this device for the active server, and the ones on their way. */
export function DownloadsPage() {
  const downloads = useDownloads();
  const servers = useServers();
  const player = usePlayer();
  const entries = () => downloads.entries().filter((entry) => entry.serverId === servers.activeId());
  const songs = () => entries().map((entry) => entry.song);
  const size = () => entries().reduce((sum, entry) => sum + entry.size, 0);
  const jobs = () => downloads.jobs().filter((job) => job.serverId === servers.activeId());

  return (
    <View class={`flex-1 ${pageBgClass()}`}>
      <If
        when={downloads.available()}
        else={<EmptyState icon="Download" title={t("downloads.desktopOnly")} />}
      >
        <List
          testID="downloads"
          each={songs()}
          keyExtractor={(song) => song.id}
          class="flex-1"
          // Rows pad themselves by 8, so their text lines up with the page title's.
          contentClass={`pb-4 ${pageWide() ? "px-6" : "px-2"}`}
          contentInset={floatingScrollInset()}
          scrollbarInset={floatingScrollInset()}
          header={
            <View class="gap-2 px-2 py-3">
              <Text class="text-sm text-muted-foreground">
                {t("downloads.summary", { count: entries().length, size: formatBytes(size()) })}
              </Text>
              <If when={jobs().length}>
                <View class="gap-1 rounded-(--radius) border border-border p-2">
                  <Text class="text-sm font-medium text-foreground">
                    {t("downloads.inProgress", { count: jobs().length })}
                  </Text>
                  <Each of={jobs()}>
                    {(job) => (
                      <View class="flex-row items-center gap-2">
                        <Text class="flex-1 line-clamp-1 text-sm text-foreground">{job().song.title}</Text>
                        <Text class={`text-xs ${job().state === "error" ? "text-destructive" : "text-muted-foreground"}`}>
                          {t(
                            job().state === "error"
                              ? "download.failed"
                              : job().state === "queued"
                                ? "download.queued"
                                : "download.downloading",
                          )}
                        </Text>
                        <Button
                          accessibilityLabel={t(job().state === "error" ? "download.retry" : "download.cancel")}
                          class="p-1"
                          onPress={() =>
                            job().state === "error" ? downloads.retry([job().song]) : downloads.cancel([job().song])
                          }
                        >
                          <Icon name={job().state === "error" ? "RotateCw" : "X"} size={16} color="muted-foreground" />
                        </Button>
                      </View>
                    )}
                  </Each>
                </View>
              </If>
            </View>
          }
          empty={<EmptyState icon="Download" title={t("downloads.empty")} />}
        >
          {(song, index) => (
            <TrackRow song={song()} index={index()} cover onPlay={() => player.playNow(songs(), index(), t("nav.downloads"))} />
          )}
        </List>
      </If>
    </View>
  );
}
