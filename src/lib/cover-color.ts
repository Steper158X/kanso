import { CoverColors, type Rgb } from "kanso-native";

/** Each cover's main color, by cover id: a cover's color does not change, so it is read once. */
const colors = new Map<string, Promise<Rgb | null>>();

/**
 * The main color of cover `id`, read from `src` (a small copy of it is plenty), `null` when it
 * cannot be read. A failed read is forgotten, so the next page tries again.
 */
export function coverColor(id: string, src: string): Promise<Rgb | null> {
  let color = colors.get(id);
  if (!color) {
    color = fetch(src)
      .then((response) => {
        if (!response.ok) throw new Error(`cover ${response.status}`);
        return response.arrayBuffer();
      })
      .then((buffer) => CoverColors.dominant(new Uint8Array(buffer)))
      .catch(() => null)
      .then((rgb) => {
        if (!rgb) colors.delete(id);
        return rgb;
      });
    colors.set(id, color);
  }
  return color;
}
