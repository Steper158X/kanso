import { computed, effect, signal } from "nsh";
import { View, Text } from "nsh";
import { Dialog, Input } from "nsh/base";
import { Button } from "./button";
import { Segmented } from "./common";
import { Icon } from "./icon";
import { intlLocale, t } from "../i18n";
import { formatTime } from "../lib/format";
import { glassPopoverStyle, isGlass } from "../lib/glass";
import { nextSleepTime, type SleepTimeDraft } from "../player/sleep-timer";
import { usePlayer } from "../player/store";
import { belowTitleBar, centerBelowTitleBar, TitleBarGap } from "./title-bar";

const SLEEP_PRESETS = [15, 30, 45, 60] as const;

/** Sleep timer button and dialog for pausing playback after a preset or at a local clock time. */
export function SleepTimerControl() {
  const player = usePlayer();
  const open = signal(false);
  const now = signal(Date.now());
  const draft = signal<SleepTimeDraft>({ hour: "", minute: "", period: "AM" });
  const attempted = signal(false);
  const preset = signal<(typeof SLEEP_PRESETS)[number] | null>(null);

  const active = () => player.sleepDeadline() !== null;
  const remaining = () => formatTime(Math.max(0, Math.ceil(((player.sleepDeadline() ?? now()) - now()) / 1000)));
  const dayMinute = computed(() => Math.floor(now() / 60_000));
  const target = computed(() => nextSleepTime(draft(), dayMinute() * 60_000));
  const invalid = () => preset() === null && attempted() && target().status !== "ready";

  effect(() => {
    if (!open()) return;
    const id = setInterval(() => now.set(Date.now()), 1000);
    return () => clearInterval(id);
  });

  function openDialog(value: boolean) {
    if (value) {
      now.set(Date.now());
      draft.set({ hour: "", minute: "", period: "AM" });
      preset.set(null);
      attempted.set(false);
    }
    open.set(value);
  }

  function updateDraft(patch: Partial<SleepTimeDraft>) {
    preset.set(null);
    draft.update((prev) => ({ ...prev, ...patch }));
  }

  function submit() {
    const current = Date.now();
    now.set(current);
    const minutes = preset();
    if (minutes !== null) {
      player.startSleepTimerAt(current + minutes * 60_000);
      return;
    }
    const result = nextSleepTime(draft(), current);
    attempted.set(result.status !== "ready");
    if (result.status !== "ready") return;
    player.startSleepTimerAt(result.deadline);
  }

  function hint() {
    if (preset() !== null) return t("player.sleepTimerLocalTime");
    const result = target();
    if (result.status === "ready") {
      if (result.day === "today") return t("player.sleepTimerToday");
      if (result.day === "tomorrow") return t("player.sleepTimerTomorrow");
      const date = new Date(result.deadline).toLocaleDateString(intlLocale(), { weekday: "long" });
      return t("player.sleepTimerLater", { date });
    }
    if (result.status === "unavailable") return t("player.sleepTimerUnavailable");
    return t(attempted() ? "player.sleepTimerInvalid" : "player.sleepTimerLocalTime");
  }

  return (
    <>
      <Button
        testID="player-sleep-timer"
        selected={active()}
        accessibilityLabel={t(active() ? "player.sleepTimerActive" : "player.sleepTimer")}
        class={`rounded-md p-1.5 hover:bg-muted/70 active:bg-muted ${active() ? "bg-primary/10" : ""}`}
        onPress={() => openDialog(true)}
      >
        <Icon name="Timer" size={17} color={active() ? "primary" : "muted-foreground"} />
      </Button>

      <Dialog
        open={open()}
        animation="fade"
        accessibilityLabel={t("player.sleepTimer")}
        onOpenChange={(event) => openDialog(event.open)}
        class="size-full items-center justify-center p-4"
        style={centerBelowTitleBar(16)}
      >
        <TitleBarGap />
        <View
          testID="sleep-timer-backdrop"
          class="bg-black/50"
          style={belowTitleBar()}
          focusable={false}
          onPress={() => openDialog(false)}
        />
        <View
          testID="sleep-timer-dialog"
          class={`w-full max-w-sm gap-4 rounded-xl border border-border p-5 ${isGlass() ? "" : "bg-popover"}`}
          style={glassPopoverStyle()}
        >
        <View class="flex-row items-center gap-2">
          <Text class="flex-1 text-lg font-semibold text-popover-foreground">{t("player.sleepTimer")}</Text>
          <Button
            testID="sleep-timer-close"
            accessibilityLabel={t("action.close")}
            class="rounded-(--radius) p-1.5 hover:bg-muted active:bg-muted"
            onPress={() => openDialog(false)}
          >
            <Icon name="X" size={18} color="muted-foreground" />
          </Button>
        </View>

        <If when={active()}>
          <View class="flex-row items-center justify-between gap-3 rounded-lg border border-primary/20 bg-primary/10 p-3">
            <View class="gap-0.5">
              <Text class="text-xs font-medium text-muted-foreground">{t("player.sleepTimerRemaining")}</Text>
              <Text class="text-2xl font-semibold text-primary" style={{ fontVariant: ["tabular-nums"] }}>
                {remaining()}
              </Text>
            </View>
            <Button
              testID="sleep-timer-cancel"
              class="rounded-(--radius) border border-border bg-background px-3 py-1.5 hover:bg-muted active:bg-muted"
              onPress={() => player.cancelSleepTimer()}
            >
              <Text class="text-sm font-medium text-foreground">{t("player.sleepTimerCancel")}</Text>
            </Button>
          </View>
        </If>

        <View class="gap-2">
          <Text class="text-sm font-medium text-popover-foreground">{t("player.sleepTimerPresets")}</Text>
          <View class="gap-2">
            <View class="flex-row gap-2">
              <Each of={SLEEP_PRESETS.slice(0, 2)}>
                {(minutes) => {
                  const selected = () => preset() === minutes();
                  return (
                    <Button
                      testID={`sleep-preset-${minutes()}`}
                      selected={selected()}
                      class={`flex-1 items-center justify-center rounded-(--radius) border px-3 py-2 ${
                        selected() ? "border-primary bg-primary" : "border-input hover:bg-muted active:bg-muted"
                      }`}
                      onPress={() => {
                        preset.set(minutes());
                        attempted.set(false);
                      }}
                    >
                      <Text class={`text-sm font-medium ${selected() ? "text-primary-foreground" : "text-foreground"}`}>
                        {t("player.sleepTimerMinutes", { minutes: minutes() })}
                      </Text>
                    </Button>
                  );
                }}
              </Each>
            </View>
            <View class="flex-row gap-2">
              <Each of={SLEEP_PRESETS.slice(2, 4)}>
                {(minutes) => {
                  const selected = () => preset() === minutes();
                  return (
                    <Button
                      testID={`sleep-preset-${minutes()}`}
                      selected={selected()}
                      class={`flex-1 items-center justify-center rounded-(--radius) border px-3 py-2 ${
                        selected() ? "border-primary bg-primary" : "border-input hover:bg-muted active:bg-muted"
                      }`}
                      onPress={() => {
                        preset.set(minutes());
                        attempted.set(false);
                      }}
                    >
                      <Text class={`text-sm font-medium ${selected() ? "text-primary-foreground" : "text-foreground"}`}>
                        {t("player.sleepTimerMinutes", { minutes: minutes() })}
                      </Text>
                    </Button>
                  );
                }}
              </Each>
            </View>
          </View>
        </View>

        <View class="gap-2 border-t border-border pt-3">
          <Text class="text-sm font-medium text-popover-foreground">{t("player.sleepTimerCustom")}</Text>
          <View class="flex-row items-end gap-2">
            <View class="min-w-0 flex-1 gap-1">
              <Text class="text-xs font-medium text-muted-foreground">{t("player.sleepTimerHour")}</Text>
              <Input
                value={draft().hour}
                placeholder="12"
                keyboardType="number-pad"
                class="h-10 rounded-(--radius) border border-input bg-background px-2 text-center text-foreground placeholder:text-muted-foreground"
                onChange={({ value }) => updateDraft({ hour: value })}
                onSubmit={() => submit()}
              />
            </View>
            <View class="min-w-0 flex-1 gap-1">
              <Text class="text-xs font-medium text-muted-foreground">{t("player.sleepTimerMinute")}</Text>
              <Input
                value={draft().minute}
                placeholder="00"
                keyboardType="number-pad"
                class="h-10 rounded-(--radius) border border-input bg-background px-2 text-center text-foreground placeholder:text-muted-foreground"
                onChange={({ value }) => updateDraft({ minute: value })}
                onSubmit={() => submit()}
              />
            </View>
            <View class="gap-1">
              <Text class="text-xs font-medium text-muted-foreground">AM / PM</Text>
              <Segmented<"AM" | "PM">
                value={draft().period}
                onChange={(period) => updateDraft({ period })}
                options={[
                  { value: "AM", label: "AM" },
                  { value: "PM", label: "PM" },
                ]}
              />
            </View>
          </View>
          <Text class={`text-xs ${invalid() ? "text-destructive" : "text-muted-foreground"}`}>{hint()}</Text>
        </View>

        <Button
          testID="sleep-timer-set"
          class="items-center justify-center rounded-(--radius) bg-primary px-4 py-2.5 hover:opacity-95 active:bg-primary/90"
          onPress={() => submit()}
        >
          <Text class="text-sm font-medium text-primary-foreground">{t("player.sleepTimerSet")}</Text>
        </Button>
        </View>
      </Dialog>
    </>
  );
}
