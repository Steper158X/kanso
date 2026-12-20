import { computed, effect, List, openUrl, signal, Text, untracked, View } from "nsh";
import { Input } from "nsh/base";
import { Button } from "../components/button";
import { EmptyState, ErrorState, Loading, pageInsetClass, PageTitle, rowInsetClass, type OwnTitle } from "../components/common";
import { Icon } from "../components/icon";
import { floatingScrollInset } from "../components/player-bar";
import { PopupDialog } from "../components/title-bar";
import { t, type MessageKey } from "../i18n";
import { glassPopoverStyle, isGlass, pageBgClass } from "../lib/glass";
import { keyed } from "../lib/keyed";
import { subsonicErrorKey } from "../lib/subsonic";
import type { InternetRadioStation } from "../lib/types";
import { usePlayer } from "../player/store";
import { useServers } from "../state/servers";
import { stationFormProblem, useStations } from "../state/stations";

/** "radio.example.com" from a homepage URL, for the line under a station's name. */
function hostOf(url: string): string {
  try {
    return new URL(url).host.replace(/^www\./, "");
  } catch {
    return url;
  }
}

function StationRow(props: { station: InternetRadioStation }) {
  const player = usePlayer();
  const stations = useStations();
  const playing = () => player.isCurrentStation(props.station.id);
  return (
    <View
      testID={`station-${props.station.id}`}
      role="button"
      accessibilityLabel={props.station.name}
      class={`mx-2 cursor-pointer flex-row items-center gap-3 rounded-(--radius) py-2 ${rowInsetClass()} hover:bg-muted/60 ${
        playing() ? "bg-primary/8" : ""
      }`}
      onPress={() => player.playStation(props.station)}
    >
      <View class="size-11 items-center justify-center rounded-(--radius) bg-muted">
        <Icon name={playing() && player.playing() ? "AudioLines" : "Radio"} size={20} color={playing() ? "primary" : "muted-foreground"} />
      </View>
      <View class="min-w-0 flex-1 gap-0.5">
        <Text class={`line-clamp-1 text-sm font-medium ${playing() ? "text-primary" : "text-foreground"}`}>{props.station.name}</Text>
        <If when={props.station.homePageUrl}>
          <Button
            testID={`station-home-${props.station.id}`}
            accessibilityLabel={t("stations.openHomepage")}
            class="min-w-0 flex-row items-center gap-1 self-start"
            onPress={() => void openUrl(props.station.homePageUrl!)}
          >
            <Text class="line-clamp-1 text-xs text-muted-foreground hover:text-foreground">{hostOf(props.station.homePageUrl!)}</Text>
            <Icon name="ExternalLink" size={11} color="muted-foreground" />
          </Button>
        </If>
      </View>
      <If when={stations.isAdmin()}>
        <Button
          testID={`station-edit-${props.station.id}`}
          accessibilityLabel={t("stations.edit")}
          class="rounded-md p-1.5 hover:bg-muted/70 active:bg-muted"
          onPress={() => stations.openEdit(props.station)}
        >
          <Icon name="Pencil" size={16} color="muted-foreground" />
        </Button>
        <Button
          testID={`station-delete-${props.station.id}`}
          accessibilityLabel={t("stations.delete")}
          class="rounded-md p-1.5 hover:bg-muted/70 active:bg-muted"
          onPress={() => stations.openDelete(props.station)}
        >
          <Icon name="Trash2" size={16} color="muted-foreground" />
        </Button>
      </If>
    </View>
  );
}

/** The internet radio stations of the server; tap one to listen. */
export function RadioPage(props: { ownTitle?: OwnTitle }) {
  const servers = useServers();
  const stations = useStations();
  effect(() => {
    // Untracked: reloading writes the list's state.
    if (servers.client()) untracked(() => void stations.reload());
  });
  const addButton = (
    <If when={stations.isAdmin()}>
      <Button
        testID="station-add"
        class="flex-row items-center gap-2 rounded-lg bg-primary px-4 py-2 hover:bg-primary/90 active:bg-primary/80"
        onPress={() => stations.openCreate()}
      >
        <Icon name="Plus" size={16} color="primary-foreground" />
        <Text class="text-sm font-medium text-primary-foreground">{t("stations.add")}</Text>
      </Button>
    </If>
  );
  return (
    <View class={`flex-1 ${pageBgClass()}`}>
      <If when={!stations.error()} else={<ErrorState error={stations.error()} onRetry={() => stations.reload()} />}>
        <List
          testID="stations"
          each={stations.stations()}
          keyExtractor={(station) => station.id}
          class="flex-1"
          contentInset={floatingScrollInset()}
          scrollbarInset={floatingScrollInset()}
          header={
            <If when={props.ownTitle} else={<View class={`flex-row justify-end pt-3 pb-3 ${pageInsetClass()}`}>{addButton}</View>}>
              <PageTitle title={t("nav.radio")} onBack={props.ownTitle?.onBack}>
                {addButton}
              </PageTitle>
            </If>
          }
          empty={
            stations.loading() ? (
              <Loading />
            ) : (
              <EmptyState icon="Radio" title={t("stations.empty")} description={t("stations.emptyHint")} />
            )
          }
        >
          {(station) => <StationRow station={station()} />}
        </List>
      </If>
      <StationDialogs />
    </View>
  );
}

function DialogActions(props: { confirm: string; busy: boolean; destructive?: boolean; onConfirm: () => void }) {
  const stations = useStations();
  return (
    <View class="flex-row justify-end gap-2 pt-2">
      <Button class="rounded-(--radius) px-4 py-2 active:bg-muted" onPress={() => stations.closeDialog()}>
        <Text class="text-foreground">{t("action.cancel")}</Text>
      </Button>
      <Button
        testID="station-confirm"
        busy={props.busy}
        class={`rounded-(--radius) px-4 py-2 ${props.destructive ? "bg-destructive" : "bg-primary"}`}
        onPress={() => props.onConfirm()}
      >
        <Text class={props.destructive ? "text-white" : "text-primary-foreground"}>{props.confirm}</Text>
      </Button>
    </View>
  );
}

const panelClass = () => `max-h-[80%] max-w-md gap-3 rounded-xl border border-border p-5 ${isGlass() ? "" : "bg-popover"}`;

/** A refused change, said once in the dialog that asked for it. */
const errorText = (error: unknown) => t(subsonicErrorKey(error) as MessageKey);

function StationForm() {
  const stations = useStations();
  const current = () => {
    const dialog = stations.dialog();
    return dialog.kind === "form" ? dialog : undefined;
  };
  // The dialog open now, or the last one while it fades out.
  let last: ReturnType<typeof current>;
  const opened = computed(() => (last = current() ?? last));
  const name = keyed(opened, (dialog) => dialog?.station?.name ?? "");
  const streamUrl = keyed(opened, (dialog) => dialog?.station?.streamUrl ?? "");
  const homePageUrl = keyed(opened, (dialog) => dialog?.station?.homePageUrl ?? "");
  const error = keyed(opened, () => "");
  const busy = signal(false);
  const editing = () => Boolean(current()?.station);

  async function submit() {
    if (busy()) return;
    const input = { name: name(), streamUrl: streamUrl(), homePageUrl: homePageUrl() };
    const problem = stationFormProblem(input);
    if (problem) {
      error.set(t(problem));
      return;
    }
    busy.set(true);
    error.set("");
    try {
      await stations.save(input);
    } catch (e) {
      error.set(errorText(e));
    } finally {
      busy.set(false);
    }
  }

  const field = "rounded-(--radius) border border-input px-3 py-2 text-foreground placeholder:text-muted-foreground";
  return (
    <PopupDialog
      testID="station-form"
      open={Boolean(current())}
      label={t(editing() ? "stations.form.editTitle" : "stations.form.addTitle")}
      onClose={() => stations.closeDialog()}
      class={panelClass()}
      style={glassPopoverStyle()}
    >
      <Text class="text-lg font-semibold text-popover-foreground">
        {t(editing() ? "stations.form.editTitle" : "stations.form.addTitle")}
      </Text>
      <Text class="text-sm font-medium text-foreground">{t("stations.form.name")}</Text>
      <Input
        testID="station-name"
        value={name()}
        placeholder={t("stations.form.namePlaceholder")}
        class={field}
        onChange={({ value }) => name.set(value)}
      />
      <Text class="text-sm font-medium text-foreground">{t("stations.form.streamUrl")}</Text>
      <Input
        testID="station-stream"
        value={streamUrl()}
        placeholder="https://"
        class={field}
        onChange={({ value }) => streamUrl.set(value)}
      />
      <Text class="text-sm font-medium text-foreground">{t("stations.form.homepage")}</Text>
      <Input
        testID="station-homepage"
        value={homePageUrl()}
        placeholder={t("stations.form.homepagePlaceholder")}
        class={field}
        onChange={({ value }) => homePageUrl.set(value)}
        onSubmit={() => void submit()}
      />
      <If when={error()}>
        <Text testID="station-error" class="text-sm text-destructive">{error()}</Text>
      </If>
      <DialogActions confirm={t(editing() ? "action.save" : "action.add")} busy={busy()} onConfirm={() => void submit()} />
    </PopupDialog>
  );
}

function StationDelete() {
  const stations = useStations();
  const current = () => {
    const dialog = stations.dialog();
    return dialog.kind === "delete" ? dialog : undefined;
  };
  let last: ReturnType<typeof current>;
  const opened = computed(() => (last = current() ?? last));
  const error = keyed(opened, () => "");
  const busy = signal(false);
  return (
    <PopupDialog
      testID="station-delete"
      role="alertdialog"
      open={Boolean(current())}
      label={t("stations.deleteTitle")}
      onClose={() => stations.closeDialog()}
      class={panelClass()}
      style={glassPopoverStyle()}
    >
      <Text class="text-lg font-semibold text-popover-foreground">{t("stations.deleteTitle")}</Text>
      <Text class="text-sm text-muted-foreground">
        {t("stations.deleteDescription", { name: opened()?.station.name ?? "" })}
      </Text>
      <If when={error()}>
        <Text testID="station-error" class="text-sm text-destructive">{error()}</Text>
      </If>
      <DialogActions
        confirm={t("action.delete")}
        destructive
        busy={busy()}
        onConfirm={() => {
          if (busy()) return;
          busy.set(true);
          error.set("");
          void stations
            .confirmDelete()
            .catch((e) => error.set(errorText(e)))
            .finally(() => busy.set(false));
        }}
      />
    </PopupDialog>
  );
}

function StationDialogs() {
  return (
    <>
      <StationForm />
      <StationDelete />
    </>
  );
}
