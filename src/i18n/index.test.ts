import { expect, test } from "nsh/test";
import { intlLocale, locale, localeFromTag, setLocale, t } from "./index";

test("translates with params and falls back to English", async () => {
  expect(locale()).toBe("en");
  expect(t("app.name")).toBe("Kanso");
  expect(t("rating.stars", { count: 3 })).toBe("3 stars");
  await setLocale("th");
  expect(locale()).toBe("th");
  expect(intlLocale()).toBe("th-TH");
  expect(t("app.tagline")).toBe("เพลงของคุณ เซิร์ฟเวอร์ของคุณ");
  await setLocale("en");
});

test("maps device tags to app locales", () => {
  expect(localeFromTag("th-TH")).toBe("th");
  expect(localeFromTag("pt_BR")).toBe("pt");
  expect(localeFromTag("ja-JP")).toBe("en");
  expect(localeFromTag(undefined)).toBe("en");
});
