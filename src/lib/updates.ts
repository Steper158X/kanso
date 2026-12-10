/**
 * App updates through `nsh/updater` (StepUnder used Tauri's updater). The
 * source is `nsh.json`'s `"updater"`: the GitHub releases of
 * Steper158X/kanso, whose `latest.json` is signed with the key in
 * `"publicKey"` (built by `.github/workflows/release.yml` or
 * `scripts/release.ps1`). That reads `releases/latest`, which GitHub never
 * points at a pre-release: the "prerelease" channel is a copy of the newest
 * manifest, full release or pre-release, that `release.ps1` keeps on the
 * `prerelease-channel` release. NSH's own prompt asks the user: on the desktop it
 * downloads in the background, then offers Install and Relaunch or Install on
 * Quit; on Android it opens the release's APK.
 */
import { checkForUpdate, promptForUpdate, shellInfo, type AppUpdate } from "nsh/updater";
import { intlLocale } from "../i18n";
import { autoUpdate, updateChannel } from "../state/settings";

/** Wait after startup so the check never slows the first screen. */
const STARTUP_DELAY = 5000;
/** A music app stays open for days: look again this often while it runs. */
const RECHECK_INTERVAL = 6 * 60 * 60 * 1000;

/** The installed app's version; "dev" in a development run. */
export function appVersion() {
  return shellInfo().version ?? "dev";
}

/** The `nsh.json` channel the user chose; none is the full releases. */
function channel() {
  return updateChannel() === "prerelease" ? "prerelease" : null;
}

/** The user asked: they hear every outcome, "up to date" included. */
export function checkForUpdates() {
  return promptForUpdate({ channel: channel(), locale: intlLocale() });
}

export interface BackgroundCheckDeps {
  enabled: () => boolean;
  check: () => Promise<AppUpdate | null>;
  prompt: () => Promise<void>;
}

/**
 * A quiet check: offers each new version at most once per run, so "Remind Me
 * Later" is not asked again every few hours. No network, no release yet or a
 * bad manifest are not the user's concern: it tries again next time.
 */
export function createBackgroundCheck(deps: BackgroundCheckDeps) {
  let offered: string | undefined;
  return async () => {
    if (!deps.enabled()) return;
    let update: AppUpdate | null;
    try {
      update = await deps.check();
    } catch {
      return;
    }
    if (!update || update.version === offered) return;
    offered = update.version;
    await deps.prompt();
  };
}

const backgroundCheck = createBackgroundCheck({
  enabled: autoUpdate,
  check: () => checkForUpdate({ channel: channel(), locale: intlLocale() }),
  prompt: () => promptForUpdate({ quiet: true, channel: channel(), locale: intlLocale() }),
});
let recheck: ReturnType<typeof setInterval> | undefined;

/** A quiet check now: after the user picks another channel. */
export function checkForUpdatesQuietly() {
  void backgroundCheck();
}

/** The startup check, then one every few hours, when the setting allows. */
export function checkForUpdatesLater() {
  setTimeout(() => {
    void backgroundCheck();
    recheck ??= setInterval(() => void backgroundCheck(), RECHECK_INTERVAL);
  }, STARTUP_DELAY);
}
