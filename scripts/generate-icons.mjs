/**
 * Collects the outlines of all Lucide icons in one file, which is loaded when
 * the user looks for an icon: src/editor/icons.json. Run after updating lucide-react.
 */
import { readdirSync, writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { resolve } from "node:path";

const folder = resolve("node_modules/lucide-react/dist/esm/icons");
const icons = {};
for (const file of readdirSync(folder).filter((f) => f.endsWith(".mjs") && f !== "index.mjs")) {
  const { __iconData: icon } = await import(pathToFileURL(resolve(folder, file)).href);
  // Files of former names lead to the same icon.
  if (!icon || icons[icon.name]) continue;
  icons[icon.name] = {
    ...(icon.aliases?.length > 0 && { a: icon.aliases.map((a) => (typeof a === "string" ? a : a.name)).join(" ") }),
    n: icon.node.map(([tag, attrs]) => [tag, Object.fromEntries(Object.entries(attrs).filter(([k]) => k !== "key"))]),
  };
}
const names = Object.keys(icons).sort();
writeFileSync("src/editor/icons.json", `{\n${names.map((n) => `${JSON.stringify(n)}:${JSON.stringify(icons[n])}`).join(",\n")}\n}\n`);
console.log(`${names.length} icons`);
