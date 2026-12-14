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

Get the installer for your system from the
[Releases page](https://github.com/Makai-Maetani/WebCleave/releases) (not "Download ZIP", which is the source code).

| System | File | Size |
| --- | --- | --- |
| Windows 10 / 11 | `WebCleave-<version>-windows-x64-setup.exe` | small installer |
| **Ubuntu / Debian / Mint (recommended on Linux)** | `WebCleave-<version>-linux-x64.deb` | **about 4 MB download, about 8 MB installed** |
| Any other Linux | `WebCleave-<version>-linux-x64.AppImage` | about 79 MB |

**The `.deb` is the truly lightweight version**: roughly 20 times smaller to download than the AppImage, because it uses the web
engine your system already has instead of carrying its own. The AppImage works on almost any Linux without installing anything,
and that convenience is what the extra size pays for.

- **Windows:** run the `.exe`. Windows may show a "protected your PC" notice because the installer isn't code-signed yet: choose *More info* > *Run anyway*.
- **.deb:** `sudo apt install ./WebCleave-<version>-linux-x64.deb` (the `./` matters).
- **AppImage:** `chmod +x` it, then run it. If it won't start, install FUSE 2 (`sudo apt install libfuse2`, or `libfuse2t64` on Ubuntu 24.04).

Every release also includes `README-Linux.txt` (a plain-text guide for both Linux options) and `SHA256SUMS.txt`.

### Uninstalling

Open **Settings > Uninstall** in the app. It removes the program the right way for how it was installed (package manager for
the `.deb`, deleting the file for the AppImage, the Windows uninstaller on Windows) and can also delete your settings.
System libraries such as the web engine are left alone on purpose, since other programs share them; after uninstalling a
`.deb` you can tidy up with `sudo apt autoremove`. The Linux package is named `web-cleave`, so `sudo apt remove web-cleave` also works.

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
manifest/         The update manifest the app reads from GitHub (written by the release workflow).
release/          Release notes template and the Linux install guide attached to every release.
```

Decisions worth knowing about:

- **Rust + Tauri** instead of Electron: the app uses the operating system's web view, so there is no bundled browser. The release binary is roughly 8 MB on Linux, including the interface, the WebP codec and the updater.
- **Planning is separate from converting.** Output paths are decided up front on one thread, so parallel workers can never fight over a file name (`a.webp` and `a.png` both becoming `a.jpg`).
- **Safe writes.** Each image is written to a hidden temp file and renamed, so stopping or crashing never leaves a half-written picture. A codec panic on one odd file is contained and reported for that file only.
- **Network is opt-in and isolated.** Only `webcleave-update` has HTTP code, nothing runs until a button is pressed, plain `http://` is refused, and downloads are discarded if their checksum doesn't match.
- **The window can't do much.** The Tauri capability file grants only events and file pickers; file work happens in Rust.
- **Fonts and icons are bundled.** No CDN, so the app is genuinely offline (and the UI font is about 20 KB).

## Releasing

1. Bump the version in `package.json`, `package-lock.json`, `src-tauri/Cargo.toml`, `src-tauri/tauri.conf.json` and the two crates in `crates/`.
2. Commit and push to `main`, then tag it: `git tag -a v1.0.1 -m "WebCleave 1.0.1" && git push origin v1.0.1`.
3. The **Release** workflow does the rest: it builds the Windows installer and the Linux `.deb` and AppImage, names them clearly, writes
   `SHA256SUMS.txt`, publishes the GitHub release (notes come from `release/RELEASE_NOTES.md`, the Linux guide from
   `release/README-Linux.txt`), and commits an updated `manifest/manifest.json` so installed copies see the new version.

Each installer type has its own key in the manifest (`windows-x86_64`, `linux-x86_64-deb`, `linux-x86_64-appimage`), and the app
picks the one matching how it was installed. If the workflow can't publish, check *Settings > Actions > General > Workflow
permissions* and allow read and write access.

## Known limits (v0.1)

- **Format switches hide, they don't delete.** WebP, PNG and JPG codecs are compiled in (they add only a couple of MB), so switching a format off removes it from the app but doesn't free disk space. Extra downloadable formats (AVIF, GIF, HEIC, ...) aren't available yet: the Formats tab already lists installed ones with a Remove button, but downloading codecs needs a plug-in loader, which is the next big step.
- **Updates are downloaded and verified, not installed.** The app saves the checked installer to your Downloads folder; you run it. One-click in-place updating (Tauri's updater plugin) needs a signing key.
- **Metadata isn't copied.** EXIF and colour profiles are dropped (rotation is applied first). Animated WebP files keep only their first frame.
- **Unsigned installers** trigger a Windows SmartScreen warning until you get a code-signing certificate.

## Ideas for later

Plug-in format packs, AVIF/GIF/HEIC, a resize option, metadata preservation, a context-menu entry, and an optional media pack (FFmpeg) for video and audio conversion.

## Licence

MIT. See `LICENSE`.
