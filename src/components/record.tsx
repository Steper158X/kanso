import { Canvas } from "nsh";
import { isDark } from "../lib/glass";

const GROOVES = 9;

/** A record whose label is the red dot of the Kanso mark. Drawn as large as it is laid out. */
export function RecordPicture(props: { size: number }) {
  return (
    <Canvas
      style={{ width: props.size, height: props.size }}
      draw={(cx, area) => {
        const center = area.width / 2;
        const circle = (radius: number) => {
          cx.beginPath();
          cx.arc(center, center, radius * center, 0, Math.PI * 2);
        };
        cx.fillStyle = isDark() ? "#0c0c0e" : "#1b1b1e";
        circle(1);
        cx.fill();
        cx.strokeStyle = "rgba(255, 255, 255, 0.07)";
        cx.lineWidth = 1;
        for (let i = 0; i < GROOVES; i++) {
          circle(0.44 + (i * 0.52) / (GROOVES - 1));
          cx.stroke();
        }
        cx.fillStyle = isDark() ? "#d4604e" : "#bd5141";
        circle(0.33);
        cx.fill();
        cx.fillStyle = isDark() ? "#0c0c0e" : "#1b1b1e";
        circle(0.035);
        cx.fill();
      }}
    />
  );
}
