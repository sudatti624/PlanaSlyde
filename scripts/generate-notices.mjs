/**
 * Writes THIRD_PARTY_NOTICES.md from the installed npm packages and Rust crates
 * that are part of the application. Fails on licenses that were not reviewed.
 * With --check it only verifies that the file is up to date.
 */
import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const TARGET = "x86_64-pc-windows-msvc";

/** Reviewed licenses, all compatible with GPL-3.0-only. See docs/licensing.md. */
const ALLOWED = new Set([
  "0BSD", "Apache-2.0", "Apache-2.0 WITH LLVM-exception", "BSD-2-Clause", "BSD-3-Clause", "BSL-1.0", "CC0-1.0", "ISC", "MIT", "MIT-0", "MIT-Modern-Variant",
  "MPL-2.0", "OFL-1.1", "Unicode-3.0", "Unlicense", "Zlib",
]);

/** SPDX expressions: one allowed branch of every OR is enough, all parts of an AND are needed. */
const allowed = (expression) =>
  expression.replaceAll("/", " OR ").replace(/[()]/g, "").split(/\s+AND\s+/)
    .every((part) => part.split(/\s+OR\s+/).some((id) => ALLOWED.has(id.trim())));

/** License files of packages that are published without them, copied from their repositories. */
const SUPPLIED = {
  "alloc-stdlib": "rust-alloc-no-stdlib.txt",
  brotli: "brotli.txt",
  dwrote: "MPL-2.0.txt",
  selectors: "MPL-2.0.txt",
  "webview2-com": "webview2-rs.txt",
  "webview2-com-macros": "webview2-rs.txt",
  "webview2-com-sys": "webview2-rs.txt",
};

/** What packages contain besides their own code, compiled into them. */
const EMBEDDED = {
  harfbuzzjs: [{ name: "HarfBuzz", license: "MIT-Modern-Variant", file: "harfbuzz.txt" }],
};

function licenseText(folder) {
  const files = readdirSync(folder).filter((f) => /^(licen[cs]e|copying|notice|copyright|unlicense)/i.test(f) && !f.endsWith(".js"));
  return files.sort().map((f) => {
    try {
      return readFileSync(join(folder, f), "utf8").replaceAll("\r\n", "\n").trim();
    } catch {
      return "";
    }
  }).filter(Boolean).join("\n\n");
}

function npmPackages() {
  const found = new Map();
  const visit = (name, from) => {
    let folder = from;
    let path;
    for (;;) {
      path = join(folder, "node_modules", name);
      if (existsSync(join(path, "package.json"))) break;
      const parent = dirname(folder);
      if (parent === folder) return; // Optional peer that is not installed.
      folder = parent;
    }
    // pnpm links packages; their dependencies are next to the real folder.
    path = realpathSync(path);
    const pkg = JSON.parse(readFileSync(join(path, "package.json"), "utf8"));
    const key = `${pkg.name}@${pkg.version}`;
    if (found.has(key) || pkg.name.startsWith("@types/")) return;
    found.set(key, { name: pkg.name, version: pkg.version, license: String(pkg.license ?? "UNKNOWN"), text: licenseText(path) });
    for (const dependency of Object.keys(pkg.dependencies ?? {})) visit(dependency, path);
  };
  const { dependencies } = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
  for (const name of Object.keys(dependencies)) visit(name, root);
  return [...found.values()];
}

function crates() {
  const args = ["metadata", "--format-version", "1", "--filter-platform", TARGET, "--locked"];
  const data = JSON.parse(execFileSync("cargo", args, { cwd: join(root, "src-tauri"), maxBuffer: 1 << 28, encoding: "utf8" }));
  const nodes = new Map(data.resolve.nodes.map((n) => [n.id, n]));
  const reached = new Set();
  const visit = (id) => {
    if (reached.has(id)) return;
    reached.add(id);
    // Build and development dependencies are not part of the binary.
    for (const d of nodes.get(id).deps) if (d.dep_kinds.some((k) => k.kind === null)) visit(d.pkg);
  };
  visit(data.resolve.root);
  return data.packages
    .filter((p) => reached.has(p.id) && p.id !== data.resolve.root)
    .map((p) => ({ name: p.name, version: p.version, license: p.license ?? "UNKNOWN", text: licenseText(dirname(p.manifest_path)) }));
}

const npm = npmPackages();
const embedded = npm.flatMap((p) => (EMBEDDED[p.name] ?? []).map(({ name, license, file }) =>
  ({ name, version: `(in ${p.name} ${p.version})`, license, text: readFileSync(join(root, "scripts/licenses", file), "utf8").replaceAll("\r\n", "\n").trim() })));
const packages = [...npm, ...embedded, ...crates()].sort((a, b) => a.name.localeCompare(b.name, "en") || a.version.localeCompare(b.version, "en"));
const rejected = packages.filter((p) => !allowed(p.license));
if (rejected.length > 0) {
  console.error("Licenses that need a review:\n" + rejected.map((p) => `  ${p.name} ${p.version}: ${p.license}`).join("\n"));
  process.exit(1);
}

for (const p of packages)
  if (!p.text && SUPPLIED[p.name]) p.text = readFileSync(join(root, "scripts/licenses", SUPPLIED[p.name]), "utf8").replaceAll("\r\n", "\n").trim();
const incomplete = packages.filter((p) => !p.text);
if (incomplete.length > 0) {
  console.error("License texts are missing. Add them to scripts/licenses:\n" + incomplete.map((p) => `  ${p.name} ${p.version}: ${p.license}`).join("\n"));
  process.exit(1);
}

// Many packages share the same text, which is printed once.
const texts = new Map();
for (const p of packages) texts.set(p.text, [...(texts.get(p.text) ?? []), `${p.name} ${p.version}`]);

const output = `# Third-party notices

PlanaSlyde is licensed under GPL-3.0-only. It contains the third-party components
listed below, each under its own license. This file is generated by
\`pnpm notices\`; do not edit it by hand.

## Components

${packages.map((p) => `- ${p.name} ${p.version} — ${p.license}`).join("\n")}

## License texts

${[...texts].map(([text, names]) => `### ${names.join(", ")}\n\n${"`".repeat(4)}text\n${text}\n${"`".repeat(4)}`).join("\n\n")}
`;

const file = join(root, "THIRD_PARTY_NOTICES.md");
if (process.argv.includes("--check")) {
  const current = readFileSync(file, "utf8").replaceAll("\r\n", "\n");
  if (current !== output) {
    const [before, after] = [current, output].map((s) => new Set(s.split("\n")));
    const changes = [...[...before].filter((l) => !after.has(l)).map((l) => `- ${l}`), ...[...after].filter((l) => !before.has(l)).map((l) => `+ ${l}`)];
    console.error(changes.slice(0, 40).join("\n"));
    console.error("THIRD_PARTY_NOTICES.md is out of date. Run `pnpm notices`.");
    process.exit(1);
  }
} else {
  writeFileSync(file, output);
}
console.log(`${packages.length} components, all licenses reviewed and complete.`);
