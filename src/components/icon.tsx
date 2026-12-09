import { Canvas, Path2D, token } from "nsh";
import { ICON_PATHS, type IconName } from "./icon-paths";

export type { IconName };

const compiled = new Map<IconName, Path2D[]>();
function paths(name: IconName) {
  let list = compiled.get(name);
  if (!list) {
    list = ICON_PATHS[name].map((d) => new Path2D(d));
    compiled.set(name, list);
  }
  return list;
}

/**
 * A lucide icon (StepUnder used lucide-solid), drawn on a `Canvas` from the
 * paths in `icon-paths.ts`. `color` is a theme token name or a CSS color.
 */
export function Icon(props: {
  name: IconName;
  size?: number;
  color?: string;
  /** Fill the shapes too (a filled heart or star). */
  filled?: boolean;
  class?: string;
}) {
  const size = () => props.size ?? 20;
  const color = () => {
    const value = props.color ?? "foreground";
    return value.startsWith("#") || value.includes("(") ? value : String(token(value as never));
  };
  return (
    <Canvas
      class={props.class}
      style={{ width: size(), height: size() }}
      draw={(cx, area) => {
        const scale = Math.min(area.width, area.height) / 24;
        cx.scale(scale, scale);
        cx.lineWidth = 2;
        cx.lineCap = "round";
        cx.lineJoin = "round";
        cx.strokeStyle = color();
        cx.fillStyle = color();
        for (const path of paths(props.name)) {
          if (props.filled) cx.fill(path);
          cx.stroke(path);
        }
      }}
    />
  );
}

/** An icon as an SVG document, for the system menus on Android (`MenuButtonItem.svg`). */
export function iconSvg(name: IconName) {
  const shapes = ICON_PATHS[name].map((d) => `<path d="${d}"/>`).join("");
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="black" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${shapes}</svg>`;
}
