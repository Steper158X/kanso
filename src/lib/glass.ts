import {
  colorScheme,
  platform,
  type BoxShadowLayer,
  type MacOSProps,
  type ViewStyle,
  type WindowsProps,
} from "nsh";
import {
  ACCENT_HUES,
  isMonoAccent,
  accent,
  glassBlur,
  glassBrightness,
  glassBrightnessLight,
  glassSupported,
  panelsLayout,
  uiStyle,
} from "../state/settings";

/** Whether the Liquid Glass display style is currently active. */
export const isGlass = () => glassSupported() && uiStyle() === "glass";

/** Whether the resolved appearance is dark. */
export const isDark = () => colorScheme() === "dark";

/**
 * Page root background class: transparent in Liquid Glass so the ambient backdrop shows through,
 * and in the panels layout, where the panel around the page has the background.
 */
export const pageBgClass = () => (isGlass() || panelsLayout() ? "" : "bg-background");

interface GlassPalette {
  tint: string;
  tintLight: string;
  tintStrong: string;
  line: string;
  rim: string;
  rimSoft: string;
  shade: string;
  /** The opaque popover surface, for menus when nothing blurs behind them. */
  solid: string;
}

function palette(dark: boolean): GlassPalette {
  if (dark) {
    return {
      tint: "oklch(0.22 0.01 286 / 42%)",
      tintLight: "oklch(0.22 0.01 286 / 26%)",
      tintStrong: "oklch(0.22 0.01 286 / 70%)",
      line: "oklch(1 0 0 / 13%)",
      rim: "oklch(1 0 0 / 22%)",
      rimSoft: "oklch(1 0 0 / 8%)",
      shade: "oklch(0 0 0 / 40%)",
      solid: "oklch(0.21 0.007 286)",
    };
  }
  return {
    tint: "oklch(1 0 0 / 55%)",
    tintLight: "oklch(1 0 0 / 34%)",
    tintStrong: "oklch(1 0 0 / 78%)",
    line: "oklch(1 0 0 / 60%)",
    rim: "oklch(1 0 0 / 85%)",
    rimSoft: "oklch(1 0 0 / 28%)",
    shade: "oklch(0.2 0.02 286 / 14%)",
    solid: "oklch(1 0 0)",
  };
}

function backdropFilter(): string | undefined {
  const blur = glassBlur();
  if (blur <= 0 || platform.os === "linux") return undefined;
  return `blur(${blur}px) saturate(180%)`;
}

/**
 * Ambient multi-glow canvas behind the entire app in Liquid Glass mode,
 * derived from the active accent hue and background brightness.
 */
export function glassCanvasStyle(): ViewStyle | undefined {
  if (!isGlass()) return undefined;
  const hue = ACCENT_HUES[accent()];
  const hueB = (hue + 70) % 360;
  const hueC = (hue - 60 + 360) % 360;
  const dark = isDark();
  /** Chroma scale: the mono accent glows in plain gray. */
  const c = isMonoAccent() ? 0 : 1;

  let glowA: string;
  let glowB: string;
  let glowC: string;

  if (dark) {
    const level = glassBrightness() / 100;
    const lA = (0.22 + 0.2 * level).toFixed(3);
    const lB = (0.19 + 0.2 * level).toFixed(3);
    const lC = (0.18 + 0.2 * level).toFixed(3);
    const aA = Math.round(level * 100);
    const aBC = Math.round(level * 67);
    glowA = `oklch(${lA} ${0.1 * c} ${hue} / ${aA}%)`;
    glowB = `oklch(${lB} ${0.08 * c} ${hueB} / ${aBC}%)`;
    glowC = `oklch(${lC} ${0.07 * c} ${hueC} / ${aBC}%)`;
  } else {
    glowA = `oklch(0.8 ${0.14 * c} ${hue} / 55%)`;
    glowB = `oklch(0.82 ${0.12 * c} ${hueB} / 45%)`;
    glowC = `oklch(0.8 ${0.12 * c} ${hueC} / 40%)`;
  }

  return {
    backgroundImage: [
      `radial-gradient(circle at 0% 0%, ${glowA}, transparent 65%)`,
      `radial-gradient(circle at 100% 25%, ${glowB}, transparent 65%)`,
      `radial-gradient(circle at 45% 110%, ${glowC}, transparent 65%)`,
    ].join(", "),
  };
}

/** Opacity for the blurred playing-track artwork layer behind the glass. */
export function glassBackdropOpacity(): number {
  return isDark() ? (glassBrightness() / 100) * 0.5 : 1;
}

/** Light-mode veil over the blurred artwork so dark covers stay airy. */
export function glassBackdropVeilStyle(): ViewStyle | undefined {
  if (!isGlass() || isDark()) return undefined;
  return {
    backgroundColor: `oklch(1 0 0 / ${glassBrightnessLight()}%)`,
  };
}

/**
 * Edge chrome: title bar, page header, tab bar, docked player bar.
 * Set `lighter: true` for the top window header spanning edge-to-edge.
 */
export function glassBarStyle(options?: { lighter?: boolean }): ViewStyle | undefined {
  if (!isGlass()) return undefined;
  const p = palette(isDark());
  const shadow: BoxShadowLayer[] = [
    { x: 0, y: 1, blur: 0, color: p.rim, inset: true },
    { x: 0, y: -1, blur: 0, color: p.rimSoft, inset: true },
  ];
  return {
    backgroundColor: options?.lighter ? p.tintLight : p.tint,
    borderColor: p.line,
    backdropFilter: backdropFilter(),
    glassEffect: "regular",
    boxShadow: shadow,
  };
}

/** Floating detached sidebar panel (`.glass-bar.glass-inset` in StepUnder). */
export function glassSidebarStyle(bottomSpace = 0): ViewStyle | undefined {
  const bar = glassBarStyle();
  if (!bar) return undefined;
  return {
    ...bar,
    marginTop: 8,
    marginLeft: 8,
    marginRight: 8,
    marginBottom: Math.max(8, bottomSpace),
    borderWidth: 1,
    borderRadius: 20,
  };
}

/**
 * The panels layout's large panels. No backdrop blur: what is behind them is the ambient canvas,
 * already blurred, and blurring it again under a panel this large costs a lot for nothing.
 */
export function glassShellPanelStyle(): ViewStyle | undefined {
  if (!isGlass()) return undefined;
  const p = palette(isDark());
  return { backgroundColor: p.tint, borderColor: p.line, borderWidth: 1 };
}

/** Cards, settings groups, modal shells, floating panels. */
export function glassPanelStyle(): ViewStyle | undefined {
  if (!isGlass()) return undefined;
  const p = palette(isDark());
  const shadow: BoxShadowLayer[] = [
    { x: 0, y: 1, blur: 1, color: p.rim, inset: true },
    { x: 0, y: -1, blur: 1, color: p.rimSoft, inset: true },
    { x: 0, y: 12, blur: 40, spread: -8, color: p.shade },
  ];
  return {
    backgroundColor: p.tint,
    borderColor: p.line,
    backdropFilter: backdropFilter(),
    glassEffect: "regular",
    boxShadow: shadow,
  };
}

/** Popovers, dialogs, select menus, toasts (denser tint for legibility). */
export function glassPopoverStyle(): ViewStyle | undefined {
  if (!isGlass()) return undefined;
  const p = palette(isDark());
  const shadow: BoxShadowLayer[] = [
    { x: 0, y: 1, blur: 1, color: p.rim, inset: true },
    { x: 0, y: 16, blur: 48, spread: -10, color: p.shade },
  ];
  return {
    backgroundColor: p.tintStrong,
    borderColor: p.line,
    backdropFilter: backdropFilter(),
    glassEffect: "regular",
    boxShadow: shadow,
  };
}

/**
 * Dropdown, context and select menus: frosted glass with the dense popover tint
 * so items stay readable. With nothing to blur (blur set to 0, or a platform
 * without backdrop blur) the menu falls back to the opaque popover surface.
 */
export function glassMenuStyle(): ViewStyle | undefined {
  if (!isGlass()) return undefined;
  const p = palette(isDark());
  const filter = backdropFilter();
  return {
    backgroundColor: filter ? p.tintStrong : p.solid,
    borderColor: p.line,
    backdropFilter: filter,
    glassEffect: filter ? "regular" : undefined,
    boxShadow: [
      { x: 0, y: 1, blur: 1, color: p.rim, inset: true },
      { x: 0, y: 16, blur: 48, spread: -10, color: p.shade },
    ],
  };
}

/**
 * A menu popup on the desktops is a window of its own, so its `backdropFilter` has
 * nothing of the app behind it to blur. These give that window the system's blur of
 * what is behind it (Acrylic on Windows 11, the menu material on macOS) under the
 * translucent tint of `glassMenuStyle`. Pass them as `popupWindows` / `popupMacos`.
 */
export function glassMenuWindows(): WindowsProps | undefined {
  if (!isGlass() || !backdropFilter() || platform.os !== "windows") return undefined;
  return { backdrop: { material: "blur" } };
}

export function glassMenuMacos(): MacOSProps | undefined {
  if (!isGlass() || !backdropFilter() || platform.os !== "macos") return undefined;
  return { backdrop: { material: "menu", blending: "behindWindow" } };
}

/** Primary translucent glass button (e.g. player bar play/pause). */
export function glassPrimaryButtonStyle(): ViewStyle | undefined {
  if (!isGlass()) return undefined;
  const hue = ACCENT_HUES[accent()];
  const dark = isDark();
  return {
    backgroundColor: isMonoAccent()
      ? dark
        ? "oklch(0.97 0.002 286 / 82%)"
        : "oklch(0.16 0.006 286 / 82%)"
      : dark
        ? `oklch(0.7 0.17 ${hue} / 78%)`
        : `oklch(0.55 0.22 ${hue} / 82%)`,
    backdropFilter: platform.os === "linux" ? undefined : "blur(12px) saturate(180%)",
    glassEffect: "clear",
    boxShadow: [
      { x: 0, y: 1, blur: 1, color: "oklch(1 0 0 / 45%)", inset: true },
      { x: 0, y: 6, blur: 16, spread: -6, color: "oklch(0 0 0 / 45%)" },
    ],
  };
}

/** Subtle outer shadow on album/artist covers in Liquid Glass mode. */
export function glassCoverStyle(): ViewStyle | undefined {
  if (!isGlass()) return undefined;
  const p = palette(isDark());
  return {
    boxShadow: [{ x: 0, y: 6, blur: 20, spread: -12, color: p.shade }],
  };
}

/** Curved specular glass sheen overlay drawn on top of covers in Liquid Glass mode. */
export function glassCoverSheenStyle(): ViewStyle | undefined {
  if (!isGlass()) return undefined;
  return {
    pointerEvents: "none",
    backgroundImage: [
      "radial-gradient(circle at 18% 0%, oklch(1 0 0 / 38%) 0%, oklch(1 0 0 / 10%) 38%, transparent 60%)",
      "radial-gradient(circle at 70% 108%, oklch(1 0 0 / 18%) 0%, transparent 70%)",
    ].join(", "),
    boxShadow: [
      { x: 0, y: 0, blur: 0, spread: 1, color: "oklch(1 0 0 / 26%)", inset: true },
      { x: 0, y: 1.5, blur: 0, color: "oklch(1 0 0 / 55%)", inset: true },
      { x: 0, y: -1, blur: 0, color: "oklch(1 0 0 / 18%)", inset: true },
    ],
  };
}
