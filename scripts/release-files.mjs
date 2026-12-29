/** Collects what belongs to a release: the installer, its checksum and the file that the app asks for updates. */
import { createHash } from "node:crypto";
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const { version } = JSON.parse(readFileSync("package.json", "utf8"));
const tag = process.argv[2] ?? `v${version}`;
if (tag !== `v${version}`) throw new Error(`The tag ${tag} does not fit version ${version}.`);
const key = JSON.parse(readFileSync("src-tauri/tauri.conf.json", "utf8")).plugins.updater.pubkey;
if (!key) throw new Error("There is no public key for updates in tauri.conf.json (see docs/release.md).");

// The part of the changelog about this version.
const [, notes] = readFileSync("CHANGELOG.md", "utf8").split(new RegExp(`^## ${version.replaceAll(".", "\\.")}\\b.*$`, "m"));
if (!notes) throw new Error(`CHANGELOG.md has nothing about ${version}.`);
const text = notes.split(/^## /m)[0].trim();

const name = `PlanaSlyde_${version}_x64-setup.exe`;
const built = join("src-tauri/target/release/bundle/nsis", name);
const signature = readFileSync(`${built}.sig`, "utf8").trim();
rmSync("release", { recursive: true, force: true });
mkdirSync("release");
cpSync(built, join("release", name));
writeFileSync(join("release", `${name}.sha256`), `${createHash("sha256").update(readFileSync(built)).digest("hex")}  ${name}\n`);
writeFileSync("release/latest.json", JSON.stringify({
  version, notes: text, pub_date: new Date().toISOString(),
  platforms: { "windows-x86_64": { signature, url: `https://github.com/sudatti624/PlanaSlyde/releases/download/${tag}/${name}` } },
}, null, 2));
writeFileSync("release-notes.md", `${text}\n`);
console.log(`release/ is ready for ${tag}.`);
