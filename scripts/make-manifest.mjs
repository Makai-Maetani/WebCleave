// Builds manifest/manifest.json for a release from the files the release job collected.
// Usage: node scripts/make-manifest.mjs <version> <assets-dir> > manifest/manifest.json
//
// The app reads this file from GitHub when someone presses "Connect and check for updates".
// Each installer gets its own key so a .deb user is never offered an AppImage.
import { createHash } from "node:crypto";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

const [version, dir] = process.argv.slice(2);
if (!version || !dir) {
  console.error("usage: node scripts/make-manifest.mjs <version> <assets-dir>");
  process.exit(1);
}

const REPO = "https://github.com/Makai-Maetani/WebCleave";
const KEYS = [
  [/-windows-x64-setup\.exe$/, "windows-x86_64"],
  [/-linux-x64\.deb$/, "linux-x86_64-deb"],
  [/-linux-x64\.AppImage$/, "linux-x86_64-appimage"],
];

const assets = {};
for (const name of readdirSync(dir).sort()) {
  const key = KEYS.find(([re]) => re.test(name))?.[1];
  if (!key) continue;
  const file = join(dir, name);
  assets[key] = {
    url: `${REPO}/releases/download/v${version}/${name}`,
    size_bytes: statSync(file).size,
    sha256: createHash("sha256").update(readFileSync(file)).digest("hex"),
    file_name: name,
  };
}

const manifest = {
  schema: 1,
  app: {
    latest_version: version,
    released: new Date().toISOString().slice(0, 10),
    notes: process.env.RELEASE_NOTES || `WebCleave ${version}`,
    assets,
  },
  packs: [],
};
process.stdout.write(JSON.stringify(manifest, null, 2) + "\n");
