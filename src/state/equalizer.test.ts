import { expect, test } from "nsh/test";
import { readSetting, writeSetting } from "../lib/storage";
import {
  EQUALIZER_PRESETS,
  equalizerGains,
  equalizerInfo,
  equalizerStarting,
  equalizerVolume,
  initEqualizer,
  onEqualizerVolume,
  presetGains,
  setEqualizerBand,
} from "./equalizer";
import { equalizerCustom, equalizerEnabled, equalizerPreset, initSettings } from "./settings";

const TEN = { bands: [31, 62, 125, 250, 500, 1000, 2000, 4000, 8000, 16000], min: -12, max: 12 };
const PHONE = { bands: [60, 230, 910, 3600, 14000], min: -15, max: 15 };
const settled = () => new Promise((resolve) => setTimeout(resolve, 0));

test("the equalizer is off and flat by default, and repairs garbled settings", async () => {
  await initSettings();
  expect(equalizerEnabled()).toBe(false);
  expect(equalizerPreset()).toBe("flat");
  await writeSetting("equalizer", "yes");
  await writeSetting("equalizerPreset", "loud");
  await writeSetting("equalizerCustom", [1, "2"]);
  await initSettings();
  expect(equalizerEnabled()).toBe(false);
  expect(equalizerPreset()).toBe("flat");
  expect(equalizerCustom()).toEqual([]);
});

test("presets keep their curve on ten bands and follow it on a device's own", () => {
  for (const [name, curve] of Object.entries(EQUALIZER_PRESETS)) {
    const preset = name as keyof typeof EQUALIZER_PRESETS;
    expect(presetGains(preset, TEN)).toEqual([...curve]);
    const phone = presetGains(preset, PHONE);
    expect(phone.length).toBe(5);
    for (const gain of phone) {
      expect(gain % 0.5 === 0).toBe(true);
      expect(gain >= Math.min(...curve) - 0.25 && gain <= Math.max(...curve) + 0.25).toBe(true);
    }
  }
  expect(presetGains("flat", PHONE)).toEqual([0, 0, 0, 0, 0]);
  const bass = presetGains("bass", PHONE);
  expect(bass[0]).toBe(5.5);
  expect(bass[4]).toBe(0);
  // A device that reaches less far.
  expect(Math.max(...presetGains("bass", { ...TEN, min: -3, max: 3 }))).toBe(3);
});

test("no equalizer: nothing is sent and nothing shows", async () => {
  let sent = 0;
  await initEqualizer({ info: async () => null, set: async () => (sent++, 0) });
  expect(equalizerInfo()).toBeNull();
  expect(equalizerGains()).toEqual([]);
  expect(sent).toBe(0);
  expect(equalizerStarting()).toBeNull();
});

test("a moved band makes the curve custom, which is kept beside the presets", async () => {
  const sent: { enabled: boolean; gains: number[] }[] = [];
  let heard = 0;
  const stop = onEqualizerVolume(() => void (heard += 1));
  const starting = initEqualizer({
    info: async () => PHONE,
    // What Android answers: the room the highest boost needs.
    set: async (enabled, gains) => {
      sent.push({ enabled, gains });
      return enabled ? Math.max(0, ...gains) : 0;
    },
  });
  expect(equalizerStarting()).not.toBeNull();
  await starting;
  expect(sent[0]).toEqual({ enabled: false, gains: [0, 0, 0, 0, 0] });
  expect(equalizerVolume()).toBe(1);

  equalizerEnabled.set(true);
  equalizerPreset.set("bass");
  const bass = equalizerGains();
  setEqualizerBand(2, 6, false);
  await settled();
  expect(equalizerPreset()).toBe("custom");
  expect(equalizerGains()).toEqual(bass.map((gain, i) => (i === 2 ? 6 : gain)));
  expect(sent[sent.length - 1]).toEqual({ enabled: true, gains: equalizerGains() });
  // Not saved while the slider is held.
  expect(await readSetting("equalizerPreset", "none")).toBe("bass");
  setEqualizerBand(2, 6);
  await settled();
  expect(await readSetting("equalizerPreset", "none")).toBe("custom");
  expect(await readSetting("equalizerCustom", [])).toEqual(equalizerGains());
  expect(Math.abs(equalizerVolume() - 10 ** (-6 / 20)) < 1e-9).toBe(true);
  expect(heard > 0).toBe(true);

  const custom = equalizerGains();
  equalizerPreset.set("rock");
  expect(equalizerGains()).not.toEqual(custom);
  equalizerPreset.set("custom");
  expect(equalizerGains()).toEqual(custom);

  // As after a restart.
  await settled();
  equalizerCustom.set([], false);
  equalizerEnabled.set(false, false);
  await initSettings();
  expect(equalizerEnabled()).toBe(true);
  expect(equalizerGains()).toEqual(custom);

  equalizerEnabled.set(false);
  await settled();
  expect(sent[sent.length - 1].enabled).toBe(false);
  expect(equalizerVolume()).toBe(1);
  stop();
});
