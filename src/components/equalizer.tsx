import { Scroll, signal, Text, View } from "nsh";
import { Dialog } from "nsh/base";
import { t } from "../i18n";
import { glassPopoverStyle, isGlass } from "../lib/glass";
import { equalizerInfo } from "../state/equalizer";
import { EQUALIZER_PRESET_IDS, equalizerEnabled, equalizerPreset } from "../state/settings";
import { Button } from "./button";
import { Toggle } from "./controls";
import { EqualizerGraph } from "./equalizer-graph";
import { Icon } from "./icon";
import { belowTitleBar, centerBelowTitleBar, TitleBarGap } from "./title-bar";

/** The equalizer's switch, bands and presets: in the settings, and in the full-screen player's popup. */
export function EqualizerPanel() {
  return (
    <View testID="equalizer">
      <View class="flex-row items-center gap-3 px-3 py-3">
        <View class="flex-1 gap-0.5">
          <Text class="text-foreground">{t("settings.equalizer")}</Text>
          <Text class="text-xs text-muted-foreground">{t("settings.equalizerHint")}</Text>
        </View>
        <Toggle
          testID="equalizer-toggle"
          checked={equalizerEnabled()}
          accessibilityLabel={t("settings.equalizer")}
          onChange={(checked) => equalizerEnabled.set(checked)}
        />
      </View>
      <View class="px-1 pt-1 pb-2">
        <EqualizerGraph />
      </View>
      <View class="gap-2 px-3 py-3">
        <View class="flex-row items-center gap-3">
          <Text class="flex-1 text-foreground">{t("settings.equalizerPresets")}</Text>
          <Button
            testID="equalizer-reset"
            disabled={!equalizerEnabled() || equalizerPreset() === "flat"}
            class="rounded-(--radius) px-2 py-1 hover:bg-muted active:bg-muted disabled:opacity-40"
            onPress={() => equalizerPreset.set("flat")}
          >
            <Text class="text-xs font-medium text-muted-foreground">{t("settings.reset")}</Text>
          </Button>
        </View>
        <View class="flex-row flex-wrap gap-2">
          <Each of={EQUALIZER_PRESET_IDS}>
            {(preset) => {
              const selected = () => equalizerPreset() === preset();
              return (
                <Button
                  testID={`equalizer-preset-${preset()}`}
                  selected={selected()}
                  disabled={!equalizerEnabled()}
                  class={`rounded-full border px-3 py-1.5 disabled:opacity-50 ${
                    selected() ? "border-primary bg-primary" : "border-input hover:bg-muted active:bg-muted"
                  }`}
                  onPress={() => equalizerPreset.set(preset())}
                >
                  <Text class={`text-sm ${selected() ? "font-medium text-primary-foreground" : "text-foreground"}`}>
                    {t(`settings.equalizer.${preset()}`)}
                  </Text>
                </Button>
              );
            }}
          </Each>
        </View>
      </View>
    </View>
  );
}

/** The full-screen player's shortcut to the equalizer; nothing where the device has none. */
export function EqualizerControl() {
  const open = signal(false);
  return (
    <If when={equalizerInfo()}>
      <Button
        testID="player-equalizer"
        selected={equalizerEnabled()}
        accessibilityLabel={t("settings.equalizer")}
        class={`rounded-md p-1.5 hover:bg-muted/70 active:bg-muted ${equalizerEnabled() ? "bg-primary/10" : ""}`}
        onPress={() => open.set(true)}
      >
        <Icon name="SlidersVertical" size={17} color={equalizerEnabled() ? "primary" : "muted-foreground"} />
      </Button>

      <Dialog
        open={open()}
        animation="fade"
        accessibilityLabel={t("settings.equalizer")}
        onOpenChange={(event) => open.set(event.open)}
        class="size-full items-center justify-center p-4"
        style={centerBelowTitleBar(16)}
      >
        <TitleBarGap />
        <View class="bg-black/50" style={belowTitleBar()} focusable={false} onPress={() => open.set(false)} />
        <View
          testID="equalizer-dialog"
          class={`max-h-full w-full max-w-md overflow-hidden rounded-xl border border-border ${isGlass() ? "" : "bg-popover"}`}
          style={glassPopoverStyle()}
        >
          <View class="shrink-0 flex-row items-center gap-2 px-5 pt-4 pb-1">
            <Text class="flex-1 text-lg font-semibold text-popover-foreground">{t("settings.equalizer")}</Text>
            <Button
              testID="equalizer-close"
              accessibilityLabel={t("action.close")}
              class="rounded-(--radius) p-1.5 hover:bg-muted active:bg-muted"
              onPress={() => open.set(false)}
            >
              <Icon name="X" size={18} color="muted-foreground" />
            </Button>
          </View>
          <Scroll class="min-h-0 shrink" contentClass="px-2 pb-3">
            <EqualizerPanel />
          </Scroll>
        </View>
      </Dialog>
    </If>
  );
}
