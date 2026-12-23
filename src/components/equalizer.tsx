import { Scroll, signal, Text, View } from "nsh";
import { Dialog } from "nsh/base";
import { t } from "../i18n";
import { glassPopoverStyle, isGlass } from "../lib/glass";
import { EQUALIZER_STEP, equalizerGains, equalizerInfo, setEqualizerBand } from "../state/equalizer";
import { EQUALIZER_PRESET_IDS, equalizerEnabled, equalizerPreset } from "../state/settings";
import { Button } from "./button";
import { RangeSlider, Toggle } from "./controls";
import { Icon } from "./icon";
import { belowTitleBar, centerBelowTitleBar, TitleBarGap } from "./title-bar";

function frequencyLabel(hz: number) {
  return hz < 1000 ? `${Math.round(hz)} Hz` : `${Math.round(hz / 100) / 10} kHz`;
}

function gainLabel(gain: number) {
  return `${gain > 0 ? "+" : gain < 0 ? "−" : ""}${Math.abs(gain)} dB`;
}

/** The equalizer's switch, presets and bands: in the settings, and in the full-screen player's popup. */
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
      <If when={equalizerEnabled()}>
        <View class="gap-2 px-3 py-3">
          <View class="flex-row items-center gap-3">
            <Text class="flex-1 text-foreground">{t("settings.equalizerPresets")}</Text>
            <Button
              testID="equalizer-reset"
              disabled={equalizerPreset() === "flat"}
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
                    class={`rounded-full border px-3 py-1.5 ${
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
        <View class="gap-1 px-3 py-3">
          <Each of={equalizerInfo()?.bands ?? []}>
            {(band, index) => {
              const gain = () => equalizerGains()[index()] ?? 0;
              return (
                <View class="flex-row items-center gap-3">
                  <Text class="w-16 text-xs text-muted-foreground" style={{ fontVariant: ["tabular-nums"] }}>
                    {frequencyLabel(band())}
                  </Text>
                  <RangeSlider
                    testID={`equalizer-band-${index()}`}
                    accessibilityLabel={frequencyLabel(band())}
                    class="min-w-0 flex-1"
                    min={equalizerInfo()?.min}
                    max={equalizerInfo()?.max ?? 12}
                    step={EQUALIZER_STEP}
                    value={gain()}
                    onChange={(value) => setEqualizerBand(index(), value, false)}
                    onChangeEnd={(value) => setEqualizerBand(index(), value)}
                  />
                  <Text
                    testID={`equalizer-gain-${index()}`}
                    class="w-16 text-right text-xs text-foreground"
                    style={{ fontVariant: ["tabular-nums"] }}
                  >
                    {gainLabel(gain())}
                  </Text>
                </View>
              );
            }}
          </Each>
        </View>
      </If>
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
