import { platform } from "nsh";
import { isAvailable } from "nsh/desktop";

// Windows draws its own caption buttons over this app header, keeping Snap and resize behavior.
export const integratedTitleBar = platform.os === "windows" && isAvailable && platform.idiom !== "terminal"
  ? { style: "hidden" as const, height: 44 }
  : undefined;

/** Height of the app-drawn window header that modals should leave uncovered (0 when the system draws it). */
export const titleBarHeight = () => integratedTitleBar?.height ?? 0;
