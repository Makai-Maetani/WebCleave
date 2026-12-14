## WebCleave {{VERSION}}

A tiny, fully offline image converter. Turn WebP, PNG and JPG into each other in bulk; nothing is ever uploaded.

### Which file should I download?

| Your system | Download | Size |
| --- | --- | --- |
| **Windows 10 / 11** | `WebCleave-{{VERSION}}-windows-x64-setup.exe` | small installer |
| **Ubuntu / Debian / Mint** (recommended on Linux) | `WebCleave-{{VERSION}}-linux-x64.deb` | **about 4 MB download, about 8 MB installed** |
| **Any other Linux** | `WebCleave-{{VERSION}}-linux-x64.AppImage` | about 79 MB |

**The `.deb` is the truly lightweight version.** It is roughly 20 times smaller to download than the AppImage and takes about a tenth of the disk space, because it uses the web engine your system already has instead of carrying its own copy. The AppImage trades that size for working on almost any Linux without installing anything.

### Install

- **Windows:** run the `.exe`. If Windows shows "protected your PC" (the installer isn't code-signed yet), choose *More info* then *Run anyway*.
- **`.deb`:** `sudo apt install ./WebCleave-{{VERSION}}-linux-x64.deb`
- **AppImage:** `chmod +x WebCleave-{{VERSION}}-linux-x64.AppImage`, then run it. See `README-Linux.txt` (attached) for the FUSE note and troubleshooting.

### Uninstall

Open **Settings > Uninstall** in the app, or follow `README-Linux.txt`.

`SHA256SUMS.txt` lists a checksum for every file so you can verify your download.
