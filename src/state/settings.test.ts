import { expect, test } from "nsh/test";
import { readSetting, writeSetting } from "../lib/storage";
import {
  accent,
  appLayout,
  downloadConcurrency,
  glassBlur,
  initSettings,
  MAX_GLASS_BLUR,
  scrobble,
  setPlayerLayout,
  theme,
  toggleSidebar,
  sidebarCollapsed,
} from "./settings";

test("loads saved values and repairs garbled ones", async () => {
  await writeSetting("theme", "light");
  await writeSetting("accent", "not-a-colour");
  await writeSetting("scrobble", false);
  await writeSetting("glassBlur", 999);
  await writeSetting("downloadConcurrency", "3");
  await initSettings();
  expect(theme()).toBe("light");
  expect(accent()).toBe("purple");
  expect(scrobble()).toBe(false);
  expect(glassBlur()).toBe(MAX_GLASS_BLUR);
  expect(downloadConcurrency()).toBe(3);
});

test("setters persist unless asked not to", async () => {
  glassBlur.set(10, false);
  expect(glassBlur()).toBe(10);
  expect(await readSetting("glassBlur", 0)).toBe(999);
  glassBlur.set(12);
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(await readSetting("glassBlur", 0)).toBe(12);
  downloadConcurrency.set(99);
  expect(downloadConcurrency()).toBe(5);
  const before = sidebarCollapsed();
  toggleSidebar();
  expect(sidebarCollapsed()).toBe(!before);
  setPlayerLayout("floating");
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(await readSetting("playerLayout", "docked")).toBe("floating");
  setPlayerLayout("docked");
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(await readSetting("playerLayout", "docked")).toBe("docked");
});

test("the app layout defaults to classic, saves, and repairs a garbled value", async () => {
  await writeSetting("appLayout", "sideways");
  await initSettings();
  expect(appLayout()).toBe("classic");
  appLayout.set("panels");
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(await readSetting("appLayout", "classic")).toBe("panels");
  appLayout.set("classic");
});
