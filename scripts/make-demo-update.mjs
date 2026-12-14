// Creates a fake "new version" on disk so you can try Settings > Online without
// publishing anything. Run:  npm run demo:update
// It prints the command that points a development run at it.
import { createHash, randomBytes } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";

const pkg = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"));
const [major, minor] = pkg.version.split(".").map(Number);
const next = `${major}.${minor + 1}.0`;

const dir = resolve("demo-update");
mkdirSync(dir, { recursive: true });

const sizeMB = 6;
const payload = randomBytes(sizeMB * 1024 * 1024);
const file = resolve(dir, `WebCleave-${next}-demo-installer.bin`);
writeFileSync(file, payload);
const sha256 = createHash("sha256").update(payload).digest("hex");

const asset = { url: file, size_bytes: payload.length, sha256, file_name: `WebCleave-${next}-demo-installer.bin` };
const manifest = {
  schema: 1,
  app: {
    latest_version: next,
    released: new Date().toISOString().slice(0, 10),
    notes: "Demo update: faster folder scanning and a refreshed dark theme.",
    assets: { "windows-x86_64": asset, "linux-x86_64": asset, "linux-aarch64": asset, "macos-aarch64": asset },
  },
  packs: [
    { id: "avif", name: "AVIF", description: "Very small, modern photos.", size_bytes: 3_200_000, available: false },
    { id: "gif", name: "GIF", description: "Classic animated images.", size_bytes: 1_100_000, available: false },
    { id: "heic", name: "HEIC", description: "Photos from iPhones.", size_bytes: 4_800_000, available: false },
  ],
};
const manifestPath = resolve(dir, "manifest.json");
writeFileSync(manifestPath, JSON.stringify(manifest, null, 2));

console.log(`
Demo update v${next} created (${sizeMB} MB).

WebCleave only ever checks GitHub in a normal build. To try this fake update in a
development run, point the dev build at the local manifest like this:

  WEBCLEAVE_UPDATE_SOURCE="${manifestPath}" npm run tauri dev

Then open Settings > Online and press "Connect and check for updates".
`);
