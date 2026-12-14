//! Small, testable helpers for working out how WebCleave was installed and for
//! tidying up after it. The code that actually runs commands lives in the app shell.

use std::fs;
use std::path::{Path, PathBuf};

/// Debian package names: lowercase letters, digits and `+ - . :` (the colon is for `name:arch`).
pub fn is_valid_package_name(name: &str) -> bool {
    !name.is_empty()
        && name.len() <= 100
        && name.chars().next().is_some_and(|c| c.is_ascii_alphanumeric())
        && name.chars().all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || matches!(c, '+' | '-' | '.' | ':'))
}

/// `dpkg-query -S /usr/bin/webcleave` prints `web-cleave: /usr/bin/webcleave`.
/// Returns the package that owns the file, if the output looks right.
pub fn parse_dpkg_owner(output: &str) -> Option<String> {
    let (package, path) = output.lines().next()?.split_once(": ")?;
    let package = package.trim();
    // What follows the package must be a file path; this rejects error messages
    // and diversion notices that also contain ": ".
    (is_valid_package_name(package) && path.trim_start().starts_with('/')).then(|| package.to_string())
}

pub fn is_appimage_name(path: &Path) -> bool {
    path.extension().and_then(|e| e.to_str()).is_some_and(|e| e.eq_ignore_ascii_case("appimage"))
}

/// Delete the app's own settings/data folders, and nothing else: a folder is only
/// removed if its name is exactly the app identifier. Returns how many were removed.
pub fn remove_app_dirs(dirs: &[PathBuf], identifier: &str) -> usize {
    dirs.iter()
        .filter(|d| d.file_name().and_then(|n| n.to_str()) == Some(identifier) && d.is_dir())
        .filter(|d| fs::remove_dir_all(d).is_ok())
        .count()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_dpkg_output() {
        assert_eq!(parse_dpkg_owner("web-cleave: /usr/bin/webcleave\n").as_deref(), Some("web-cleave"));
        assert_eq!(parse_dpkg_owner("web-cleave:amd64: /usr/bin/webcleave\n").as_deref(), Some("web-cleave:amd64"));
        assert_eq!(parse_dpkg_owner(""), None);
        assert_eq!(parse_dpkg_owner("dpkg-query: no path found matching pattern /tmp/x"), None);
        assert_eq!(parse_dpkg_owner("rm -rf /; evil: /x"), None);
    }

    #[test]
    fn validates_package_names_and_appimages() {
        assert!(is_valid_package_name("web-cleave"));
        assert!(!is_valid_package_name("-rf"));
        assert!(!is_valid_package_name("Web Cleave"));
        assert!(!is_valid_package_name("a;b"));
        assert!(is_appimage_name(Path::new("/home/u/WebCleave-1.0.1-linux-x64.AppImage")));
        assert!(is_appimage_name(Path::new("x.appimage")));
        assert!(!is_appimage_name(Path::new("/usr/bin/webcleave")));
    }

    #[test]
    fn only_removes_folders_named_exactly_like_the_app() {
        let root = tempfile::tempdir().unwrap();
        let ours = root.path().join("dev.webcleave.converter");
        let other = root.path().join("dev.something.else");
        fs::create_dir_all(ours.join("packs")).unwrap();
        fs::write(ours.join("settings.json"), "{}").unwrap();
        fs::create_dir_all(&other).unwrap();
        let removed = remove_app_dirs(&[ours.clone(), other.clone(), root.path().join("missing")], "dev.webcleave.converter");
        assert_eq!(removed, 1);
        assert!(!ours.exists());
        assert!(other.exists());
    }
}
