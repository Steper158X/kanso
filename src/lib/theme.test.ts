import { expect, test } from "nsh/test";
import { buildTheme } from "./theme";

test("fills the accent hue into both appearances", () => {
  const theme = buildTheme(150);
  expect(theme.cssVars.light?.primary).toBe("oklch(0.55 0.22 150)");
  expect(theme.cssVars.dark?.primary).toBe("oklch(0.7 0.17 150)");
  expect(theme.cssVars.dark?.["sidebar-accent"]).toBe(theme.cssVars.dark?.accent);
});

test("sets the default font only when one is picked", () => {
  expect(buildTheme(150).cssVars.theme?.["font-sans"]).toBeUndefined();
  expect(buildTheme(150, '"Sarabun", sans-serif').cssVars.theme?.["font-sans"]).toBe('"Sarabun", sans-serif');
});

test("uses translucent surface tokens in Liquid Glass style", () => {
  const standard = buildTheme(293, null, "standard");
  const glass = buildTheme(293, null, "glass");
  expect(glass.cssVars.light?.muted).toContain("/");
  expect(glass.cssVars.dark?.muted).toContain("/");
  expect(glass.cssVars.light?.border).not.toBe(standard.cssVars.light?.border);
  expect(glass.cssVars.dark?.["sidebar-accent"]).toBe(glass.cssVars.dark?.accent);
});

test("mono accent turns the primary black in light mode and white in dark mode", () => {
  const theme = buildTheme(286, null, "standard", true);
  expect(theme.cssVars.light?.primary).toBe("oklch(0.16 0.006 286)");
  expect(theme.cssVars.dark?.primary).toBe("oklch(0.97 0.002 286)");
  expect(theme.cssVars.dark?.["sidebar-primary"]).toBe(theme.cssVars.dark?.primary);
});
