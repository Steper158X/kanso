import { registerFont } from "nsh";
import interUrl from "../../assets/fonts/Inter.ttf?url";
import promptBold from "../../assets/fonts/Prompt-Bold.ttf?url";
import promptMedium from "../../assets/fonts/Prompt-Medium.ttf?url";
import promptRegular from "../../assets/fonts/Prompt-Regular.ttf?url";
import promptSemiBold from "../../assets/fonts/Prompt-SemiBold.ttf?url";
import sarabunBold from "../../assets/fonts/Sarabun-Bold.ttf?url";
import sarabunMedium from "../../assets/fonts/Sarabun-Medium.ttf?url";
import sarabunRegular from "../../assets/fonts/Sarabun-Regular.ttf?url";
import sarabunSemiBold from "../../assets/fonts/Sarabun-SemiBold.ttf?url";
import type { Font } from "../state/settings";

/**
 * The fonts StepUnder offered (it loaded them from Google Fonts), shipped
 * with the app here (`assets/fonts`, OFL) so they work offline, and
 * registered only once picked. `system` is the platform's own.
 */
const FILES: Record<Exclude<Font, "system">, { family: string; files: string[]; fallback: string }> = {
  sarabun: { family: "Sarabun", files: [sarabunRegular, sarabunMedium, sarabunSemiBold, sarabunBold], fallback: "sans-serif" },
  // Inter has no Thai: Thai text falls back to the system's.
  inter: { family: "Inter", files: [interUrl], fallback: '"Leelawadee UI", "Noto Sans Thai", sans-serif' },
  prompt: { family: "Prompt", files: [promptRegular, promptMedium, promptSemiBold, promptBold], fallback: "sans-serif" },
};

const loaded = new Map<Font, Promise<string | null>>();

/** The family list for the theme's `font-sans`, once the font is registered; `null`: the system's. */
export function loadFont(font: Font): Promise<string | null> {
  if (font === "system") return Promise.resolve(null);
  let pending = loaded.get(font);
  if (!pending) {
    const spec = FILES[font];
    pending = Promise.all(spec.files.map((file) => registerFont(file)))
      .then(([first]) => `"${first?.family ?? spec.family}", ${spec.fallback}`)
      .catch((error) => {
        console.error(`Failed to load the font ${font}`, error);
        loaded.delete(font);
        return null;
      });
    loaded.set(font, pending);
  }
  return pending;
}
