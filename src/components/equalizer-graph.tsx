import { Canvas, signal, Text, token, View } from "nsh";
import { Slider } from "nsh/base";
import { curveThrough, gainPosition, scaleGains } from "../lib/equalizer-curve";
import { EQUALIZER_STEP, equalizerGains, equalizerInfo, setEqualizerBand } from "../state/equalizer";
import { equalizerEnabled } from "../state/settings";

/** Above and below the scale, so that a handle at either end stays inside the graph. */
const EDGE = 12;
/** Bands at least this wide get larger handles and text. */
const ROOMY_BAND = 40;

/** What screen readers say for a band. */
function frequencyLabel(hz: number) {
  return hz < 1000 ? `${Math.round(hz)} Hz` : `${Math.round(hz / 100) / 10} kHz`;
}

/** The same under its slider, short enough for ten of them on a phone. */
function shortFrequency(hz: number) {
  return hz < 1000 ? `${Math.round(hz)}` : `${Math.round(hz / 100) / 10}k`;
}

function signedGain(gain: number) {
  return `${gain > 0 ? "+" : gain < 0 ? "−" : ""}${Math.abs(gain)}`;
}

/** A theme color (`#rrggbbaa`) at `opacity`. */
function faded(name: "primary" | "muted-foreground", opacity: number) {
  const alpha = Math.round(opacity * 255).toString(16).padStart(2, "0");
  return `${String(token(name)).slice(0, 7)}${alpha}`;
}

/** The bands as a graph: a vertical slider each, and the curve their handles are on. Grey while the equalizer is off. */
export function EqualizerGraph() {
  const width = signal(0);
  const bands = () => equalizerInfo()?.bands ?? [];
  const min = () => equalizerInfo()?.min ?? -12;
  const max = () => equalizerInfo()?.max ?? 12;
  const roomy = () => width() / Math.max(1, bands().length) >= ROOMY_BAND;
  const height = () => (roomy() ? 244 : 212);
  const color = () => (equalizerEnabled() ? "primary" : "muted-foreground");
  const textSize = () => (roomy() ? "text-xs" : "text-[10px]");
  const textScale = () => (roomy() ? 1.3 : 1);
  /** The height of `gain` in a graph `of` points high. */
  const y = (gain: number, of = height()) => EDGE + gainPosition(gain, min(), max()) * (of - 2 * EDGE);

  return (
    <View
      testID="equalizer-graph"
      class={`w-full max-w-[720px] gap-1 self-center ${equalizerEnabled() ? "" : "opacity-50"}`}
    >
      <View class="flex-row items-center">
        <Text
          class={`w-8 pr-2 text-right text-muted-foreground ${textSize()}`}
          maxFontSizeMultiplier={textScale()}
          accessibilityElementsHidden
        >
          dB
        </Text>
        <Each of={bands()}>
          {(_, index) => {
            const gain = () => equalizerGains()[index()] ?? 0;
            // "−11.5" beside "+11.5" leaves no gap on a phone: there only cuts have a sign.
            return (
              <Text
                testID={`equalizer-gain-${index()}`}
                accessibilityLabel={`${signedGain(gain())} dB`}
                class={`min-w-0 flex-1 whitespace-nowrap text-center text-foreground ${roomy() ? "font-medium" : ""} ${textSize()}`}
                style={{ fontVariant: ["tabular-nums"] }}
                maxFontSizeMultiplier={textScale()}
              >
                {roomy() ? signedGain(gain()) : signedGain(gain()).replace("+", "")}
              </Text>
            );
          }}
        </Each>
      </View>

      <View class="flex-row" style={{ height: height() }}>
        <View class="w-8" accessibilityElementsHidden>
          <Each of={scaleGains(min(), max())}>
            {(gain) => (
              <View class="absolute right-2 left-0 h-4 justify-center" style={{ top: y(gain()) - 8 }}>
                <Text
                  class="whitespace-nowrap text-right text-[10px] text-muted-foreground"
                  style={{ fontVariant: ["tabular-nums"] }}
                  maxFontSizeMultiplier={1}
                >
                  {signedGain(gain())}
                </Text>
              </View>
            )}
          </Each>
        </View>
        <View class="min-w-0 flex-1" onLayout={({ bounds }) => width.set(bounds.size.width)}>
          <Canvas
            class="absolute inset-0"
            style={{ pointerEvents: "none" }}
            accessibilityElementsHidden
            draw={(cx, area) => {
              cx.lineWidth = 1;
              cx.setLineDash([4, 4]);
              for (const gain of scaleGains(min(), max())) {
                const at = Math.round(y(gain, area.height)) + 0.5;
                cx.strokeStyle = faded("muted-foreground", gain === 0 ? 0.5 : 0.25);
                cx.beginPath();
                cx.moveTo(0, at);
                cx.lineTo(area.width, at);
                cx.stroke();
              }
            }}
          />
          <Canvas
            testID="equalizer-curve"
            class="absolute inset-0"
            style={{ pointerEvents: "none" }}
            accessibilityElementsHidden
            draw={(cx, area) => {
              const gains = equalizerGains();
              if (gains.length === 0) return;
              const band = area.width / gains.length;
              const points = gains.map((gain, i) => ({ x: (i + 0.5) * band, y: y(gain, area.height) }));
              const curve = curveThrough(points);
              const line = () => {
                cx.beginPath();
                // Level from the outer handles to the sides.
                cx.moveTo(0, points[0].y);
                cx.lineTo(points[0].x, points[0].y);
                for (const { c1, c2, to } of curve) cx.bezierCurveTo(c1.x, c1.y, c2.x, c2.y, to.x, to.y);
                cx.lineTo(area.width, points[points.length - 1].y);
              };
              const bottom = area.height - EDGE;
              const fill = cx.createLinearGradient(0, Math.min(...points.map((point) => point.y)), 0, bottom);
              fill.addColorStop(0, faded(color(), 0.38));
              fill.addColorStop(1, faded(color(), 0));
              line();
              cx.lineTo(area.width, bottom);
              cx.lineTo(0, bottom);
              cx.closePath();
              cx.fillStyle = fill;
              cx.fill();
              line();
              cx.strokeStyle = faded(color(), 1);
              cx.lineWidth = 2.5;
              cx.lineJoin = "round";
              cx.stroke();
            }}
          />
          <View class="absolute inset-0 flex-row">
            <Each of={bands()}>
              {(band, index) => (
                <Slider
                  testID={`equalizer-band-${index()}`}
                  accessibilityLabel={frequencyLabel(band())}
                  axis="vertical"
                  class="h-full min-w-0 flex-1 items-center"
                  trackClass="h-full w-full max-w-12 cursor-pointer items-center disabled:cursor-default"
                  trackStyle={{ paddingVertical: EDGE }}
                  indicatorClass="h-full w-1 rounded-full bg-input"
                  rangeClass="rounded-full"
                  rangeStyle={{
                    backgroundImage: `linear-gradient(to bottom, ${faded(color(), 1)}, ${faded(color(), 0.35)})`,
                  }}
                  thumbClass={`cursor-pointer rounded-full border-2 border-transparent shadow-sm focus-visible:border-foreground active:scale-110 disabled:cursor-default ${
                    roomy() ? "size-5" : "size-4"
                  }`}
                  thumbStyle={{ backgroundColor: faded(color(), 1) }}
                  disabled={!equalizerEnabled()}
                  min={min()}
                  max={max()}
                  step={EQUALIZER_STEP}
                  value={equalizerGains()[index()] ?? 0}
                  onChange={(event) => setEqualizerBand(index(), event.value as number, false)}
                  onChangeEnd={(event) => setEqualizerBand(index(), event.value as number)}
                />
              )}
            </Each>
          </View>
        </View>
      </View>

      <View class="flex-row items-center" accessibilityElementsHidden>
        <Text class={`w-8 pr-2 text-right text-muted-foreground ${textSize()}`} maxFontSizeMultiplier={textScale()}>
          Hz
        </Text>
        <Each of={bands()}>
          {(band, index) => (
            <Text
              testID={`equalizer-frequency-${index()}`}
              class={`min-w-0 flex-1 whitespace-nowrap text-center text-muted-foreground ${textSize()}`}
              style={{ fontVariant: ["tabular-nums"] }}
              maxFontSizeMultiplier={textScale()}
            >
              {shortFrequency(band())}
            </Text>
          )}
        </Each>
      </View>
    </View>
  );
}
