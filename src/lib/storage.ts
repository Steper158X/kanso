import { Storage } from "nsh";

/**
 * Settings kept on the device as JSON, in nsh's `Storage` (a JSON file in the
 * app's data folder; `localStorage` on the web). StepUnder used Tauri's
 * plugin-store; the keys are the same, under a `kanso:` prefix.
 */
const storageKey = (key: string) => `kanso:${key}`;

/** A persisted setting, or `fallback` when it is unset or unreadable. */
export async function readSetting<T>(key: string, fallback: T): Promise<T> {
  try {
    const raw = await Storage.getItem(storageKey(key));
    if (raw === null) return fallback;
    const value = JSON.parse(raw) as T | null;
    return value === undefined || value === null ? fallback : value;
  } catch (error) {
    console.error(`Failed to read setting "${key}"`, error);
    return fallback;
  }
}

/** Persists a setting; `undefined` removes it. */
export async function writeSetting(key: string, value: unknown): Promise<void> {
  try {
    if (value === undefined) await Storage.removeItem(storageKey(key));
    else await Storage.setItem(storageKey(key), JSON.stringify(value));
  } catch (error) {
    console.error(`Failed to write setting "${key}"`, error);
  }
}
