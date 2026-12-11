import { horizontalSizeClass, platform, windowSize } from "nsh";

/**
 * Windows at least this wide get the desktop layout (sidebar, wide headers, docked player bar);
 * narrower ones get the phone layout. nsh's own size class switches at 600pt, which squeezes the
 * desktop layout into windows barely wider than a phone.
 */
export const WIDE_LAYOUT_MIN_WIDTH = 840;

/** Whether the window gets the desktop layout. iOS keeps UIKit's size class (iPad split view, Slide Over). */
export const wideLayout = (): boolean =>
  platform.os === "ios" ? horizontalSizeClass() === "regular" : windowSize().width >= WIDE_LAYOUT_MIN_WIDTH;
