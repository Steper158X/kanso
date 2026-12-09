// node scripts/gen-icons.mjs <StepUnder>/src <StepUnder>/node_modules/lucide-solid/dist/source/icons src/components/icon-paths.ts
// Builds src/components/icon-paths.ts from lucide-solid's icon sources: every
// lucide icon StepUnder imports, each shape turned into one SVG path string.
import fs from "node:fs";
import path from "node:path";
const [, , stepunderSrc, lucideIcons, out] = process.argv;

const used = new Set();
const walk = (dir) => {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full);
    else if (/\.tsx?$/.test(entry.name)) {
      const text = fs.readFileSync(full, "utf8");
      for (const m of text.matchAll(/import\s*\{([^}]*)\}\s*from\s*"lucide-solid"/g)) {
        for (const name of m[1].split(",")) {
          const clean = name.trim().replace(/^type\s+/, "").split(/\s+as\s+/)[0].trim();
          if (clean) used.add(clean);
        }
      }
    }
  }
};
walk(stepunderSrc);

const kebab = (name) => name.replace(/([a-z0-9])([A-Z])/g, "$1-$2").replace(/([A-Za-z])([0-9])/g, "$1-$2").toLowerCase();
const num = (v) => Number(v ?? 0);
function shapeToPath(tag, a) {
  switch (tag) {
    case "path": return a.d;
    case "line": return `M${a.x1} ${a.y1}L${a.x2} ${a.y2}`;
    case "polyline":
    case "polygon": {
      const pts = a.points.trim().split(/[\s,]+/).map(Number);
      let d = `M${pts[0]} ${pts[1]}`;
      for (let i = 2; i < pts.length; i += 2) d += `L${pts[i]} ${pts[i + 1]}`;
      return tag === "polygon" ? d + "Z" : d;
    }
    case "circle": {
      const cx = num(a.cx), cy = num(a.cy), r = num(a.r);
      return `M${cx - r} ${cy}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0Z`;
    }
    case "ellipse": {
      const cx = num(a.cx), cy = num(a.cy), rx = num(a.rx), ry = num(a.ry);
      return `M${cx - rx} ${cy}a${rx} ${ry} 0 1 0 ${2 * rx} 0a${rx} ${ry} 0 1 0 ${-2 * rx} 0Z`;
    }
    case "rect": {
      const x = num(a.x), y = num(a.y), w = num(a.width), h = num(a.height);
      const r = Math.min(num(a.rx ?? a.ry), w / 2, h / 2);
      if (!r) return `M${x} ${y}h${w}v${h}h${-w}Z`;
      return `M${x + r} ${y}h${w - 2 * r}a${r} ${r} 0 0 1 ${r} ${r}v${h - 2 * r}a${r} ${r} 0 0 1 ${-r} ${r}h${-(w - 2 * r)}a${r} ${r} 0 0 1 ${-r} ${-r}v${-(h - 2 * r)}a${r} ${r} 0 0 1 ${r} ${-r}Z`;
    }
    default: throw new Error(`unknown shape ${tag}`);
  }
}

const icons = {};
const missing = [];
for (const name of [...used].sort()) {
  const base = name.replace(/Icon$/, "");
  let file = path.join(lucideIcons, `${kebab(base)}.jsx`);
  if (!fs.existsSync(file)) {
    // aliases live in ../aliases
    const alias = path.join(lucideIcons, "..", "aliases", "aliases", `${kebab(base)}.jsx`);
    if (fs.existsSync(alias)) {
      const target = fs.readFileSync(alias, "utf8").match(/from "\.\.\/\.\.\/icons\/([^"]+)"/);
      if (target) file = path.join(lucideIcons, target[1].replace(/(\.jsx)?$/, ".jsx"));
    }
  }
  if (!fs.existsSync(file)) { missing.push(name); continue; }
  let text = fs.readFileSync(file, "utf8");
  const pattern = /var __iconData = (\{[\s\S]*?\r?\n\});/;
  if (!pattern.test(text)) {
    // A renamed icon re-exports another file.
    const target = text.match(/from "\.\/([^"]+)"/);
    if (target) text = fs.readFileSync(path.join(lucideIcons, target[1].replace(/(\.jsx)?$/, ".jsx")), "utf8");
  }
  const found = text.match(pattern);
  if (!found) { missing.push(name); continue; }
  const data = Function(`return (${found[1]})`)();
  icons[base] = data.node.map(([tag, attrs]) => shapeToPath(tag, attrs));
}

let ts = `// Generated from lucide-solid ${JSON.parse(fs.readFileSync(path.join(lucideIcons, "../../../package.json"), "utf8")).version} (ISC, https://lucide.dev):\n// the icons StepUnder used, each shape as an SVG path on a 24×24 grid, stroked\n// 2 wide with round caps. Regenerate: node scripts/gen-icons.mjs (see its header); do not edit.\n\nexport const ICON_PATHS = {\n`;
for (const [name, paths] of Object.entries(icons)) ts += `  ${name}: ${JSON.stringify(paths)},\n`;
ts += `} as const;\n\nexport type IconName = keyof typeof ICON_PATHS;\n`;
fs.writeFileSync(out, ts);
console.log(`${Object.keys(icons).length} icons`, missing.length ? `missing: ${missing.join(", ")}` : "");
