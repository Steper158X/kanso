import { platform, safeArea } from "nsh";

/**
 * Android draws the app edge to edge, so anything nsh puts at the bottom of the screen (the
 * sheets of menus and selects on touch screens) or a full-window modal reaches under the system's
 * navigation bar unless it keeps clear of it itself.
 */
const ANDROID = platform.os === "android";

/** Bottom padding for a popup class that is a sheet on Android: it clears the navigation bar. */
export const sheetBottomClass = ANDROID ? "pb-[calc(env(safe-area-inset-bottom)+0.5rem)]" : "";

/** The status and navigation bars' heights a full-window modal keeps clear of on Android (0 elsewhere). */
export function systemBarInsets(): { top: number; bottom: number } {
  if (!ANDROID) return { top: 0, bottom: 0 };
  const edges = safeArea();
  return { top: edges.top, bottom: edges.bottom };
}
