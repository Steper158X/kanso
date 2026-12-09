import { locale as deviceLocale, signal } from "nsh";
import { readSetting, writeSetting } from "../lib/storage";
import { en } from "./locales/en";

export type Locale = "th" | "en" | "zh" | "es" | "pt" | "de" | "fr";

export type MessageKey = keyof typeof en;

/**
 * A translation that may leave keys out. Any key that is missing (or an empty
 * string) falls back to English in `t()`, so new strings can be added to `en`
 * without breaking languages that have not been translated yet.
 */
export type PartialMessages = Partial<Record<MessageKey, string>>;

// English is the fallback for every key, so it is always loaded. Other
// languages load on demand, so only the chosen one costs parse time and heap.
const loaders: Record<Exclude<Locale, "en">, () => Promise<PartialMessages>> = {
  th: () => import("./locales/th").then((m) => m.th),
  zh: () => import("./locales/zh").then((m) => m.zh),
  es: () => import("./locales/es").then((m) => m.es),
  pt: () => import("./locales/pt").then((m) => m.pt),
  de: () => import("./locales/de").then((m) => m.de),
  fr: () => import("./locales/fr").then((m) => m.fr),
};

const dictionaries: Partial<Record<Locale, PartialMessages>> = { en };

async function loadDictionary(value: Locale): Promise<void> {
  if (value !== "en" && !dictionaries[value]) {
    dictionaries[value] = await loaders[value]();
  }
}

const current = signal<Locale>("en");

/** The app's language (reactive). */
export const locale = () => current();

export const LOCALE_OPTIONS: Array<{ value: Locale; label: string }> = [
  { value: "en", label: "English" },
  { value: "th", label: "ไทย" },
  { value: "zh", label: "简体中文" },
  { value: "es", label: "Español" },
  { value: "pt", label: "Português" },
  { value: "de", label: "Deutsch" },
  { value: "fr", label: "Français" },
];

const INTL_LOCALES: Record<Locale, string> = {
  en: "en-US",
  th: "th-TH",
  zh: "zh-CN",
  es: "es-ES",
  pt: "pt-BR",
  de: "de-DE",
  fr: "fr-FR",
};

/** BCP 47 tag for Intl / toLocale* formatting of the given app locale. */
export function intlLocale(value: Locale = locale()): string {
  return INTL_LOCALES[value] ?? "en-US";
}

export function isLocale(value: unknown): value is Locale {
  return typeof value === "string" && value in INTL_LOCALES;
}

/** The app locale for a device's BCP 47 tag (`"th-TH"` → `"th"`), else English. */
export function localeFromTag(tag: string | undefined): Locale {
  const language = tag?.split(/[-_]/)[0]?.toLowerCase();
  return isLocale(language) ? language : "en";
}

export function t(
  key: MessageKey,
  params?: Record<string, string | number>,
): string {
  // Missing or empty translation → English → the raw key as a last resort.
  let text: string = dictionaries[locale()]?.[key] || en[key] || key;
  if (params) {
    for (const [name, value] of Object.entries(params)) {
      text = text.split(`{${name}}`).join(String(value));
    }
  }
  return text;
}

/** Loads the saved language, or the device's on first launch. */
export async function initI18n(): Promise<void> {
  const saved = await readSetting<Locale | null>("locale", null);
  await applyLocale(isLocale(saved) ? saved : localeFromTag(deviceLocale()));
}

let requested: Locale = "en";

async function applyLocale(next: Locale): Promise<void> {
  requested = next;
  await loadDictionary(next).catch(() => undefined);
  // A later pick wins over one whose dictionary finished loading late.
  if (requested !== next) return;
  current.set(next);
}

export async function setLocale(next: Locale): Promise<void> {
  await Promise.all([applyLocale(next), writeSetting("locale", next)]);
}
