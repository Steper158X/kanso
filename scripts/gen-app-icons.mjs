// node scripts/gen-app-icons.mjs
// Builds every variant of the Kanso mark from assets/logo.svg (the owner's
// design: a K and a red dot on a 100×100 grid) and renders the raster icons:
//   assets/logo-light.svg            the mark for dark backgrounds (light K)
//   assets/icon.svg, assets/icon.png the app icon (Windows, default): the mark on a light rounded tile, 1024 px
//   assets/android/foreground.png    Android adaptive icon foreground, 432 px (xxxhdpi; nsh scales the other densities)
//   assets/android/monochrome.png    Android themed icon, one color on transparent, 432 px
// Rendering uses @resvg/resvg-js, installed on first run into a temp folder.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
import { execSync } from "node:child_process";

const RESVG = "@resvg/resvg-js@2.6.2";
const root = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/(\w:)/, "$1")), "..");
const assets = path.join(root, "assets");

/** The light theme's K color, the dark theme's, the dot's on light and on dark grounds, the tile and Android background. */
const COLORS = { ink: "#252525", inkLight: "#EDEDED", dot: "#bd5141", dotLight: "#d4604e", tile: "#F4F1EC" };

function loadResvg() {
  const dir = path.join(os.tmpdir(), "kanso-icon-tools");
  const req = createRequire(path.join(dir, "package.json"));
  try {
    return req("@resvg/resvg-js");
  } catch {
    fs.mkdirSync(dir, { recursive: true });
    execSync(`npm install --no-audit --no-fund --prefix "${dir}" ${RESVG}`, { stdio: "inherit" });
    return req("@resvg/resvg-js");
  }
}

// The master's geometry.
const master = fs.readFileSync(path.join(assets, "logo.svg"), "utf8");
const d = master.match(/<path[^>]*\sd="([^"]+)"/)[1];
const strokeWidth = Number(master.match(/stroke-width="([\d.]+)"/)[1]);
const [cx, cy, r] = ["cx", "cy", "r"].map((k) => Number(master.match(new RegExp(`<circle[^>]*\\s${k}="([\\d.]+)"`))[1]));

/** The mark's shapes in `ink` and `dot`, centered on (x, y) at `scale` (its 100-unit grid's center is the K's visual center). */
function mark(ink, dot, x = 50, y = 50, scale = 1) {
  // Center of the drawn shapes (stroke caps and dot included): x 19..87, y 14..84.
  const mx = (23 - strokeWidth / 2 + cx + r) / 2;
  const my = (20 - strokeWidth / 2 + 80 + strokeWidth / 2) / 2;
  return `<g transform="translate(${x} ${y}) scale(${scale}) translate(${-mx} ${-my})"><path d="${d}" stroke="${ink}" stroke-width="${strokeWidth}" stroke-linecap="round" fill="none"/><circle cx="${cx}" cy="${cy}" r="${r}" fill="${dot}"/></g>`;
}
const svg = (size, body) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size} ${size}">${body}</svg>\n`;

const files = {
  "logo-light.svg": svg(100, mark(COLORS.inkLight, COLORS.dotLight)),
  // A light rounded tile with a hairline edge: reads on light and dark desktops alike.
  "icon.svg": svg(
    100,
    `<rect width="100" height="100" rx="22" fill="${COLORS.tile}"/><rect x="0.5" y="0.5" width="99" height="99" rx="21.5" fill="none" stroke="#000" stroke-opacity="0.1"/>` +
      mark(COLORS.ink, COLORS.dot, 50, 50, 0.86),
  ),
  // Adaptive icons are 108 dp with a 66 dp safe circle: the mark stays inside it.
  "android/foreground.svg": svg(108, mark(COLORS.ink, COLORS.dot, 54, 54, 0.6)),
  "android/monochrome.svg": svg(108, mark("#fff", "#fff", 54, 54, 0.6)),
};
const renders = { "icon.png": ["icon.svg", 1024], "android/foreground.png": ["android/foreground.svg", 432], "android/monochrome.png": ["android/monochrome.svg", 432] };

fs.mkdirSync(path.join(assets, "android"), { recursive: true });
for (const [name, text] of Object.entries(files)) fs.writeFileSync(path.join(assets, name), text);
const { Resvg } = loadResvg();
for (const [out, [src, size]] of Object.entries(renders)) {
  const png = new Resvg(fs.readFileSync(path.join(assets, src), "utf8"), { fitTo: { mode: "width", value: size } }).render().asPng();
  fs.writeFileSync(path.join(assets, out), png);
  console.log(`${out} ${size}px`);
}
