import { signal } from "nsh";

export type SettingsSection = "appearance" | "playback" | "downloads" | "cache" | "lyrics" | "servers" | "about";

// Null means closed. Without a section, phones show the menu and desktops show Appearance.
export const settingsDialog = signal<{ section?: SettingsSection } | null>(null);

export function openSettings(section?: SettingsSection) {
  settingsDialog.set({ section });
}

export function closeSettings() {
  settingsDialog.set(null);
}
