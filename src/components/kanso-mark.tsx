import { Canvas, Path2D, token } from "nsh";
import { isDark } from "../lib/glass";

// The Kanso mark (assets/logo.svg) on its 100×100 grid: a K and a red dot.
const K = new Path2D("M23 20 V80 M39 50 L71 21 M39 50 L71 79");
const DOT = new Path2D("M77 19a5 5 0 1 0 10 0a5 5 0 1 0 -10 0Z");
// The drawn shapes span x 19..87 and y 16..84 (stroke caps included); this is their center.
const CENTER_X = 53;
const CENTER_Y = 50;
const EXTENT = 70;

/**
 * The Kanso mark, drawn as a vector: the K in the theme's text color (dark in
 * the light theme, light in the dark one) and the dot in red, a little
 * brighter on dark grounds.
 */
export function KansoMark(props: { size: number; class?: string; accessibilityLabel?: string }) {
  return (
    <Canvas
      class={props.class}
      style={{ width: props.size, height: props.size }}
      accessibilityLabel={props.accessibilityLabel}
      draw={(cx, area) => {
        const side = Math.min(area.width, area.height);
        const scale = side / EXTENT;
        cx.translate(area.width / 2, area.height / 2);
        cx.scale(scale, scale);
        cx.translate(-CENTER_X, -CENTER_Y);
        cx.lineWidth = 8;
        cx.lineCap = "round";
        cx.strokeStyle = String(token("foreground"));
        cx.stroke(K);
        cx.fillStyle = isDark() ? "#d4604e" : "#bd5141";
        cx.fill(DOT);
      }}
    />
  );
}
