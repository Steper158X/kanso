import { computed, effect, signal, untracked } from "nsh";
import { Equalizer, type EqualizerInfo } from "kanso-native";
import { equalizerCustom, equalizerEnabled, equalizerPreset, type EqualizerPreset } from "./settings";

/**
 * The equalizer (`Equalizer` of `ext/kanso-native`): which bands this device has, the curve picked
 * in the settings, and handing it to the native side, which filters what the player plays.
 */

/** The centers the presets are written for, in Hz. */
const PRESET_BANDS = [31, 62, 125, 250, 500, 1000, 2000, 4000, 8000, 16000];

/** Gains in dB at `PRESET_BANDS`. */
export const EQUALIZER_PRESETS: Record<Exclude<EqualizerPreset, "custom">, readonly number[]> = {
  flat: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  bass: [6, 5.5, 4.5, 2.5, 0.5, 0, 0, 0, 0, 0],
  treble: [0, 0, 0, 0, 0, 0.5, 2, 4, 5.5, 6],
  vocal: [-3, -2.5, -1.5, 0.5, 2.5, 3.5, 3.5, 2.5, 0.5, -1],
  rock: [4.5, 3.5, 2, 0.5, -1, -0.5, 1, 2.5, 3.5, 4],
  pop: [-1, 0, 1.5, 2.5, 3, 2.5, 1, 0, -0.5, -1],
  jazz: [3, 2.5, 1, 1.5, -1, -1, 0, 1.5, 2.5, 3],
  classical: [3.5, 3, 2, 1, -0.5, -0.5, 0, 1.5, 2.5, 3],
  electronic: [5, 4.5, 2, 0, -1.5, 0.5, 1, 1.5, 3.5, 4.5],
};

/** Sliders and presets move in half decibels. */
export const EQUALIZER_STEP = 0.5;

/** A preset at a device's own bands, read off the curve between the ones it was written for. */
export function presetGains(preset: Exclude<EqualizerPreset, "custom">, device: EqualizerInfo): number[] {
  const curve = EQUALIZER_PRESETS[preset];
  return device.bands.map((band) => {
    const above = PRESET_BANDS.findIndex((center) => center >= band);
    let gain: number;
    if (above === 0) gain = curve[0];
    else if (above < 0) gain = curve[curve.length - 1];
    else {
      const [low, high] = [PRESET_BANDS[above - 1], PRESET_BANDS[above]];
      gain = curve[above - 1] + ((curve[above] - curve[above - 1]) * Math.log(band / low)) / Math.log(high / low);
    }
    const stepped = Math.round(gain / EQUALIZER_STEP) * EQUALIZER_STEP;
    return Math.min(device.max, Math.max(device.min, stepped)) || 0;
  });
}

const info = signal<EqualizerInfo | null>(null);
/** The device's equalizer; `null` where there is none, and then nothing of it shows. */
export const equalizerInfo = () => info();

/** The gain of each of the device's bands, in dB. */
export const equalizerGains = computed<number[]>(() => {
  const device = info();
  if (!device) return [];
  const preset = equalizerPreset();
  if (preset !== "custom") return presetGains(preset, device);
  const custom = equalizerCustom();
  return device.bands.map((_, i) => Math.min(device.max, Math.max(device.min, custom[i] ?? 0)));
});

/** Moves one band, which makes the curve the custom one; `save: false` while it is dragged. */
export function setEqualizerBand(band: number, gain: number, save = true) {
  equalizerCustom.set(equalizerGains().map((value, i) => (i === band ? gain : value)), save);
  equalizerPreset.set("custom", save);
}

// ----------------------------------------------------------------- player

let starting: Promise<void> | null = null;
let volume = 1;
const volumeListeners = new Set<() => void>();

/** How much of the volume is left when boosts need the rest (Android; the others see to it themselves). */
export const equalizerVolume = () => volume;

/** Calls `listener` when `equalizerVolume` changes, until the returned function is called. */
export function onEqualizerVolume(listener: () => void) {
  volumeListeners.add(listener);
  return () => void volumeListeners.delete(listener);
}

/** Resolves once players made now go through the equalizer; `null` when they already do. */
export const equalizerStarting = () => starting;

/** Tells the equalizer that a player starts. */
export function attachEqualizer() {
  if (untracked(info)) void Equalizer.attach();
}

/** Sets the device's equalizer up and keeps it at the picked curve. Once, after the settings loaded. */
export function initEqualizer(equalizer: Pick<typeof Equalizer, "info" | "set"> = Equalizer): Promise<void> {
  let sent = 0;
  const send = async (enabled: boolean, gains: number[]) => {
    const id = ++sent;
    const room = await equalizer.set(enabled, gains);
    if (id !== sent) return;
    const next = 10 ** (-room / 20);
    if (next === volume) return;
    volume = next;
    for (const listener of volumeListeners) listener();
  };
  starting = (async () => {
    try {
      const device = await equalizer.info();
      if (!device) return;
      info.set(device);
      await send(untracked(equalizerEnabled), untracked(equalizerGains));
      effect(() => void send(equalizerEnabled(), equalizerGains()));
    } catch (error) {
      console.warn("Equalizer unavailable", error);
    } finally {
      starting = null;
    }
  })();
  return starting;
}
