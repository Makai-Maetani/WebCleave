//! Working out how this copy of WebCleave was installed, and removing it.
//!
//! What "uninstall" means depends on how it was installed:
//!
//! * **.deb (Linux):** ask the system's package manager to remove the package. This needs
//!   administrator rights, so the system's own password prompt (polkit) appears.
//! * **AppImage (Linux):** the app *is* a single file, so uninstalling deletes that file.
//! * **Windows installer:** run the uninstaller that the installer put next to the app.
//! * **Anything else** (a development build, a loose binary): nothing was installed, so
//!   there is nothing to uninstall.
//!
//! Shared system libraries (WebKitGTK, GTK) are deliberately *not* removed: other programs
//! use them, and only the package manager knows whether they are still needed.

use serde::Serialize;
use std::path::PathBuf;
use std::process::Command;
use webcleave_core::install;

#[derive(Clone, Debug, Serialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum InstallKind {
    Deb { package: String },
    AppImage { path: String },
    #[cfg_attr(not(target_os = "windows"), allow(dead_code))]
    WindowsInstaller { uninstaller: String },
    Portable,
}

#[cfg(target_os = "linux")]
pub fn detect() -> InstallKind {
    if let Some(path) = std::env::var_os("APPIMAGE").map(PathBuf::from) {
        if path.is_file() && install::is_appimage_name(&path) {
            return InstallKind::AppImage { path: path.to_string_lossy().into_owned() };
        }
    }
    if let Ok(exe) = std::env::current_exe() {
        if let Ok(out) = Command::new("dpkg-query").arg("-S").arg(&exe).output() {
            if out.status.success() {
                if let Some(package) = install::parse_dpkg_owner(&String::from_utf8_lossy(&out.stdout)) {
                    return InstallKind::Deb { package };
                }
            }
        }
    }
    InstallKind::Portable
}

#[cfg(target_os = "windows")]
pub fn detect() -> InstallKind {
    // The NSIS installer places `uninstall.exe` beside the program.
    std::env::current_exe()
        .ok()
        .and_then(|exe| exe.parent().map(|d| d.join("uninstall.exe")))
        .filter(|p| p.is_file())
        .map(|p| InstallKind::WindowsInstaller { uninstaller: p.to_string_lossy().into_owned() })
        .unwrap_or(InstallKind::Portable)
}

#[cfg(not(any(target_os = "linux", target_os = "windows")))]
pub fn detect() -> InstallKind {
    InstallKind::Portable
}

/// Remove the program. Returns once it is gone (or the Windows uninstaller has been started).
/// The caller then quits the app.
pub fn run() -> Result<(), String> {
    match detect() {
        InstallKind::Deb { package } => remove_deb(&package),
        InstallKind::AppImage { path } => {
            let path = PathBuf::from(path);
            if !install::is_appimage_name(&path) || !path.is_file() {
                return Err("The AppImage file could not be found.".into());
            }
            std::fs::remove_file(&path).map_err(|e| format!("Could not delete {}: {e}", path.display()))
        }
        InstallKind::WindowsInstaller { uninstaller } => Command::new(uninstaller)
            .spawn()
            .map(|_| ())
            .map_err(|e| format!("Could not start the uninstaller: {e}")),
        InstallKind::Portable => Err("This copy of WebCleave isn't installed, so there is nothing to uninstall.".into()),
    }
}

#[cfg(target_os = "linux")]
fn remove_deb(package: &str) -> Result<(), String> {
    if !install::is_valid_package_name(package) {
        return Err("The package name looks wrong, so nothing was changed.".into());
    }
    let is_root = Command::new("id").arg("-u").output().map(|o| o.stdout.starts_with(b"0")).unwrap_or(false);
    let mut cmd = if is_root {
        Command::new("/usr/bin/apt-get")
    } else {
        // The desktop's own "enter your password" dialog.
        let mut c = Command::new("pkexec");
        c.arg("/usr/bin/apt-get");
        c
    };
    // Plain "remove": the program goes, system libraries and settings stay.
    cmd.args(["-y", "remove", package]);

    match cmd.output() {
        Ok(out) if out.status.success() => Ok(()),
        Ok(out) => {
            let code = out.status.code().unwrap_or(-1);
            if !is_root && (code == 126 || code == 127) {
                return Err("Uninstalling was cancelled, or the password wasn't accepted.".into());
            }
            let stderr = String::from_utf8_lossy(&out.stderr);
            let reason = stderr.lines().rev().find(|l| l.starts_with("E:")).unwrap_or("the package manager reported an error");
            Err(format!("Couldn't uninstall: {reason}. You can also run: sudo apt remove {package}"))
        }
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => {
            Err(format!("The system's password prompt isn't available. Run this in a terminal instead: sudo apt remove {package}"))
        }
        Err(e) => Err(format!("Couldn't start the uninstall: {e}")),
    }
}

#[cfg(not(target_os = "linux"))]
fn remove_deb(_package: &str) -> Result<(), String> {
    Err("Packages can only be removed on Linux.".into())
}
