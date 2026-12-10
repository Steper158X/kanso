import type { Theme } from "nsh";

/**
 * StepUnder's palette (styles/app.css), its `--brand-h` filled in with the
 * accent's hue. The sidebar tokens follow the card and accent ones;
 * `fontSans` (a family list) is the app's default font, the system's without.
 * In `"glass"` style, surface-adjacent tokens (`accent`, `secondary`, `muted`,
 * `border`, `input`) become translucent so they layer cleanly over frosted glass.
 * `mono` drops the hue: the primary turns black in light mode and white in dark mode.
 */
export function buildTheme(
  hue: number,
  fontSans?: string | null,
  style: "standard" | "glass" = "standard",
  mono = false,
): Theme {
  const glass = style === "glass";
  const light: Record<string, string> = {
    "background": "oklch(0.99 0.002 286)",
    "foreground": "oklch(0.16 0.006 286)",
    "card": "oklch(1 0 0)",
    "card-foreground": "oklch(0.16 0.006 286)",
    "popover": "oklch(1 0 0)",
    "popover-foreground": "oklch(0.16 0.006 286)",
    "primary": `oklch(0.55 0.22 ${hue})`,
    "primary-foreground": "oklch(0.985 0 0)",
    "secondary": glass ? "oklch(0.2 0.01 286 / 6%)" : "oklch(0.965 0.002 286)",
    "secondary-foreground": "oklch(0.21 0.006 286)",
    "muted": glass ? "oklch(0.2 0.01 286 / 6%)" : "oklch(0.965 0.002 286)",
    "muted-foreground": "oklch(0.53 0.014 286)",
    "accent": glass ? "oklch(0.2 0.01 286 / 7%)" : "oklch(0.955 0.005 286)",
    "accent-foreground": "oklch(0.21 0.006 286)",
    "destructive": "oklch(0.58 0.23 27)",
    "destructive-foreground": "oklch(0.985 0 0)",
    "border": glass ? "oklch(0.2 0.01 286 / 10%)" : "oklch(0.91 0.004 286)",
    "input": glass ? "oklch(0.2 0.01 286 / 12%)" : "oklch(0.91 0.004 286)",
    "ring": `oklch(0.62 0.19 ${hue})`,
  };
  const dark: Record<string, string> = {
    "background": "oklch(0.145 0.005 286)",
    "foreground": "oklch(0.97 0.002 286)",
    "card": "oklch(0.19 0.006 286)",
    "card-foreground": "oklch(0.97 0.002 286)",
    "popover": "oklch(0.21 0.007 286)",
    "popover-foreground": "oklch(0.97 0.002 286)",
    "primary": `oklch(0.7 0.17 ${hue})`,
    "primary-foreground": `oklch(0.15 0.02 ${hue})`,
    "secondary": glass ? "oklch(1 0 0 / 9%)" : "oklch(0.27 0.007 286)",
    "secondary-foreground": "oklch(0.97 0.002 286)",
    "muted": glass ? "oklch(1 0 0 / 7%)" : "oklch(0.26 0.007 286)",
    "muted-foreground": "oklch(0.71 0.014 286)",
    "accent": glass ? "oklch(1 0 0 / 10%)" : "oklch(0.29 0.01 286)",
    "accent-foreground": "oklch(0.97 0.002 286)",
    "destructive": "oklch(0.66 0.2 25)",
    "destructive-foreground": "oklch(0.15 0.01 25)",
    "border": glass ? "oklch(1 0 0 / 12%)" : "oklch(1 0 0 / 11%)",
    "input": glass ? "oklch(1 0 0 / 16%)" : "oklch(1 0 0 / 15%)",
    "ring": `oklch(0.62 0.16 ${hue})`,
  };
  if (mono) {
    light["primary"] = "oklch(0.16 0.006 286)";
    light["primary-foreground"] = "oklch(0.985 0 0)";
    light["ring"] = "oklch(0.55 0.01 286)";
    dark["primary"] = "oklch(0.97 0.002 286)";
    dark["primary-foreground"] = "oklch(0.16 0.006 286)";
    dark["ring"] = "oklch(0.7 0.01 286)";
  }
  for (const scheme of [light, dark]) {
    scheme["sidebar"] = scheme["card"];
    scheme["sidebar-foreground"] = scheme["card-foreground"];
    scheme["sidebar-accent"] = scheme["accent"];
    scheme["sidebar-accent-foreground"] = scheme["accent-foreground"];
    scheme["sidebar-primary"] = scheme["primary"];
    scheme["sidebar-primary-foreground"] = scheme["primary-foreground"];
    scheme["sidebar-border"] = scheme["border"];
    scheme["sidebar-ring"] = scheme["ring"];
  }
  const shared: Record<string, string> = { radius: "0.65rem" };
  if (fontSans) shared["font-sans"] = fontSans;
  return { cssVars: { theme: shared, light, dark } };
}
