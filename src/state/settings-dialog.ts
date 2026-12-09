import { computed, signal } from "nsh";

export type SettingsSection = "appearance" | "playback" | "downloads" | "cache" | "lyrics" | "servers" | "about";

// Null means closed. Without a section, phones show the menu and desktops show Appearance.
export const settingsDialog = signal<{ section?: SettingsSection } | null>(null);

// Derived so that switching sections, which sets a new object above, does not wake what only needs
// to know whether the dialog is open (the Dialog's `open`, which may replay its fade when set again).
export const settingsOpen = computed(() => settingsDialog() !== null);
export const settingsSection = computed(() => settingsDialog()?.section);

export function openSettings(section?: SettingsSection) {
  settingsDialog.set({ section });
}

export function closeSettings() {
  settingsDialog.set(null);
}
