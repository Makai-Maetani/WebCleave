# WebCleave

By **Makai Maetani** · <https://github.com/Makai-Maetani/WebCleave>

A tiny, **fully offline** image converter for Windows and Linux. Drop in images or whole folders and turn
WebP, PNG and JPG into each other in bulk, with a clean interface that explains each format as you go.

## What it does

- **Drag and drop** files or folders onto the window, or use the pickers. Folders are searched recursively.
- **Convert between WebP, PNG and JPG** in any direction, many files at once, using all your CPU cores.
- **Choose where files go:** a new folder next to the originals (default), the same folder, or any folder you pick or create. Dropped folders keep their structure.
- **Live progress:** percentage ring, files done, time left, speed, and running size change. Stop any time.
- **Knows what it's doing:** transparency is flattened onto a colour you choose when saving JPG, phone-photo rotation (EXIF) is respected, name clashes are resolved (keep both / skip / replace), and broken files are reported without stopping the batch.
- **Format info built in:** hover any format for a one-line summary, or open its card for strengths, weaknesses and history. The WebP card explains why people love and hate it.
- **Honest about the network:** it works offline and says so. Settings > Online only connects when you press the button, tells you exactly what it will contact, shows download sizes before you commit, and verifies a SHA-256 checksum before keeping a file.
- **Command line:** `webcleave ./photos some.webp` opens the app with those items already added (also what "Open with" does).

## Download

Grab the installer for your system from the
[Releases page](https://github.com/Makai-Maetani/WebCleave/releases) (not "Download ZIP", which is the source code).

- **Windows:** run the `.exe` installer. Windows may show a "protected your PC" notice because the installer isn't code-signed yet: choose *More info* > *Run anyway*.
- **Ubuntu/Debian:** double-click the `.deb` (about 4 MB; it installs what it needs).
- **Other Linux:** use the `.AppImage` (about 79 MB, because it carries its own web engine). Make it executable first (right-click > Properties > Permissions > allow executing, or `chmod +x`). If it won't start, install FUSE 2 (`sudo apt install libfuse2`, or `libfuse2t64` on Ubuntu 24.04).

## Build it yourself

You need [Node.js 20+](https://nodejs.org) and [Rust](https://rustup.rs), plus:

- **Windows:** Visual Studio Build Tools with the "Desktop development with C++" workload. The WebView2 runtime is already part of Windows 10/11.
- **Linux (Debian/Ubuntu):**
  ```bash
  sudo apt install libwebkit2gtk-4.1-dev libgtk-3-dev libayatana-appindicator3-dev librsvg2-dev libssl-dev libxdo-dev build-essential
  ```

Then:

```bash
npm install
npm run tauri dev        # run with hot reload (first build takes a few minutes)
npm run tauri build      # installers in src-tauri/target/release/bundle/
npm test                 # all Rust tests
npm run typecheck        # TypeScript
```

You can also work on the interface alone in a normal browser: `npm run dev`, then open
<http://localhost:1420>. A mock backend (`src/mock.ts`) stands in for Rust.

### Trying the update flow without a server

```bash
npm run demo:update
```

This creates a fake newer version with a 6 MB installer and a manifest in `demo-update/`, and prints a command like

```bash
WEBCLEAVE_UPDATE_SOURCE="/path/to/demo-update/manifest.json" npm run tauri dev
```

Run that, open **Settings > Online** and press *Connect and check for updates*. The override only works in development
builds; a released app always checks this repository's `manifest/manifest.json` and nothing else.

## How it's built

```
crates/
  webcleave-core/     Conversion engine. No UI, no network. Scan -> plan -> convert -> run in parallel.
  webcleave-update/   The only code that touches the network: manifest check + checksum-verified download.
src-tauri/        Thin desktop shell: window, file dialogs, events. Wires the crates to the UI.
src/              TypeScript UI (no framework): state store, views as pure functions, one API file.
manifest/         Example update manifest that gets hosted on GitHub.
```

Decisions worth knowing about:

- **Rust + Tauri** instead of Electron: the app uses the operating system's web view, so there is no bundled browser. The release binary is roughly 8 MB on Linux, including the interface, the WebP codec and the updater.
- **Planning is separate from converting.** Output paths are decided up front on one thread, so parallel workers can never fight over a file name (`a.webp` and `a.png` both becoming `a.jpg`).
- **Safe writes.** Each image is written to a hidden temp file and renamed, so stopping or crashing never leaves a half-written picture. A codec panic on one odd file is contained and reported for that file only.
- **Network is opt-in and isolated.** Only `webcleave-update` has HTTP code, nothing runs until a button is pressed, plain `http://` is refused, and downloads are discarded if their checksum doesn't match.
- **The window can't do much.** The Tauri capability file grants only events and file pickers; file work happens in Rust.
- **Fonts and icons are bundled.** No CDN, so the app is genuinely offline (and the UI font is about 20 KB).

## Releasing

1. Bump the version in `package.json`, `src-tauri/Cargo.toml`, `src-tauri/tauri.conf.json` and the two crates in `crates/`.
2. Commit, then `git tag -a v1.0.0 -m "WebCleave 1.0.0" && git push origin v1.0.0`. The *Release* workflow builds Windows and Linux installers into a **draft** release; publish it from the Releases page.
3. For updates to reach existing installs, edit `manifest/manifest.json`: set `latest_version`, and under `assets` add an entry per platform (`windows-x86_64`, `linux-x86_64`) with the installer's `url`, `size_bytes` and `sha256` (`sha256sum file` or `certutil -hashfile file SHA256`). Commit it to `main`.

## Known limits (v0.1)

- **Format switches hide, they don't delete.** WebP, PNG and JPG codecs are compiled in (they add only a couple of MB), so switching a format off removes it from the app but doesn't free disk space. Extra downloadable formats (AVIF, GIF, HEIC, ...) aren't available yet: the Formats tab already lists installed ones with a Remove button, but downloading codecs needs a plug-in loader, which is the next big step.
- **Updates are downloaded and verified, not installed.** The app saves the checked installer to your Downloads folder; you run it. One-click in-place updating (Tauri's updater plugin) needs a signing key.
- **Metadata isn't copied.** EXIF and colour profiles are dropped (rotation is applied first). Animated WebP files keep only their first frame.
- **Unsigned installers** trigger a Windows SmartScreen warning until you get a code-signing certificate.

## Ideas for later

Plug-in format packs, AVIF/GIF/HEIC, a resize option, metadata preservation, a context-menu entry, and an optional media pack (FFmpeg) for video and audio conversion.

## Licence

MIT. See `LICENSE`.
