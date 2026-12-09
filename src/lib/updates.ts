/**
 * App updates through `nsh/updater` (StepUnder used Tauri's updater). The
 * source is `nsh.json`'s `"updater"`: the GitHub releases of
 * Steper158X/kanso, whose `latest.json` is signed with the key in
 * `"publicKey"` (see `scripts/release.ps1`). NSH's own prompt asks the user:
 * on the desktop it downloads and installs; on Android it opens the link.
 */
import { promptForUpdate, shellInfo } from "nsh/updater";
import { intlLocale } from "../i18n";
import { autoUpdate } from "../state/settings";

/** Wait after startup so the check never slows the first screen. */
const STARTUP_DELAY = 5000;

/** The installed app's version; "dev" in a development run. */
export function appVersion() {
  return shellInfo().version ?? "dev";
}

/** The user asked: they hear every outcome, "up to date" included. */
export function checkForUpdates() {
  return promptForUpdate({ locale: intlLocale() });
}

/** The startup check, when the setting allows: quiet unless there is an update. */
export function checkForUpdatesLater() {
  setTimeout(() => {
    if (autoUpdate()) void promptForUpdate({ quiet: true, locale: intlLocale() });
  }, STARTUP_DELAY);
}
