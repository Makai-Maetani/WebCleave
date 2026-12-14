//! # webcleave-update
//!
//! Everything in WebCleave that can touch the internet lives in this crate, and
//! nothing here runs unless the person presses a button in Settings.
//!
//! * [`check`] downloads one small `manifest.json` and compares versions.
//! * [`download`] fetches a file, verifies its SHA-256 and only then keeps it.
//!
//! A manifest can also be a local file, which makes the whole flow testable
//! without a server.

use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::collections::HashMap;
use std::fs;
use std::io::{Read, Write};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::Duration;

#[derive(Debug, thiserror::Error)]
pub enum UpdateError {
    #[error("Couldn't connect. Check your internet connection and try again.")]
    Offline,
    #[error("The update server replied with an error ({0}).")]
    Server(u16),
    #[error("Update addresses must start with https:// (or point to a local file for testing).")]
    InsecureAddress,
    #[error("The update information is not in the format WebCleave expects ({0}).")]
    BadManifest(String),
    #[error("The download didn't match its checksum, so it was discarded.")]
    ChecksumMismatch,
    #[error("The download was cancelled.")]
    Cancelled,
    #[error("Could not save the file: {0}")]
    Io(#[from] std::io::Error),
}

// ---- manifest --------------------------------------------------------------

#[derive(Debug, Deserialize)]
struct Manifest {
    #[allow(dead_code)]
    schema: u32,
    app: AppEntry,
    #[serde(default)]
    packs: Vec<PackEntry>,
}

#[derive(Debug, Deserialize)]
struct AppEntry {
    latest_version: String,
    released: Option<String>,
    notes: Option<String>,
    #[serde(default)]
    assets: HashMap<String, RawAsset>,
}

#[derive(Debug, Deserialize)]
struct RawAsset {
    url: String,
    size_bytes: u64,
    sha256: String,
    file_name: Option<String>,
}

#[derive(Debug, Deserialize)]
struct PackEntry {
    id: String,
    name: String,
    description: String,
    size_bytes: u64,
    #[serde(default)]
    available: bool,
    requires_app: Option<String>,
}

// ---- what the UI gets ------------------------------------------------------

#[derive(Debug, Clone, Serialize)]
pub struct Asset {
    pub url: String,
    pub size_bytes: u64,
    pub sha256: String,
    pub file_name: String,
}

#[derive(Debug, Clone, Serialize)]
pub struct Pack {
    pub id: String,
    pub name: String,
    pub description: String,
    pub size_bytes: u64,
    /// False means "announced but not downloadable yet".
    pub available: bool,
}

#[derive(Debug, Clone, Serialize)]
pub struct Report {
    pub current_version: String,
    pub latest_version: String,
    pub update_available: bool,
    pub released: Option<String>,
    pub notes: Option<String>,
    /// The installer for this computer, if one is listed.
    pub asset: Option<Asset>,
    pub packs: Vec<Pack>,
}

// ---- sources ---------------------------------------------------------------

/// True for anything that is not an http(s) address: a local path or `file://`.
pub fn is_local(source: &str) -> bool {
    let s = source.trim();
    !(s.starts_with("https://") || s.starts_with("http://"))
}

fn local_path(source: &str) -> PathBuf {
    let s = source.trim();
    let s = s.strip_prefix("file://").unwrap_or(s);
    // file:///C:/x -> /C:/x -> C:/x
    let b = s.as_bytes();
    if b.len() > 2 && b[0] == b'/' && b[2] == b':' { PathBuf::from(&s[1..]) } else { PathBuf::from(s) }
}

fn agent() -> ureq::Agent {
    ureq::AgentBuilder::new()
        .timeout_connect(Duration::from_secs(10))
        .timeout_read(Duration::from_secs(20))
        .user_agent(concat!("WebCleave/", env!("CARGO_PKG_VERSION")))
        .build()
}

fn http_get(url: &str) -> Result<ureq::Response, UpdateError> {
    if !url.starts_with("https://") {
        return Err(UpdateError::InsecureAddress);
    }
    match agent().get(url).call() {
        Ok(r) => Ok(r),
        Err(ureq::Error::Status(code, _)) => Err(UpdateError::Server(code)),
        Err(_) => Err(UpdateError::Offline),
    }
}

// ---- public API ------------------------------------------------------------

/// Fetch the manifest and compare it with the running version.
/// `platform_key` looks like `windows-x86_64` or `linux-x86_64`.
pub fn check(source: &str, current_version: &str, platform_key: &str) -> Result<Report, UpdateError> {
    let text = if is_local(source) {
        fs::read_to_string(local_path(source))?
    } else {
        let mut body = String::new();
        http_get(source.trim())?
            .into_reader()
            .take(1_048_576) // a manifest is tiny; refuse anything silly
            .read_to_string(&mut body)?;
        body
    };
    let manifest: Manifest = serde_json::from_str(&text).map_err(|e| UpdateError::BadManifest(e.to_string()))?;

    let current = semver::Version::parse(current_version).map_err(|e| UpdateError::BadManifest(e.to_string()))?;
    let latest = semver::Version::parse(&manifest.app.latest_version)
        .map_err(|e| UpdateError::BadManifest(format!("latest_version: {e}")))?;

    let asset = manifest.app.assets.get(platform_key).map(|a| Asset {
        url: a.url.clone(),
        size_bytes: a.size_bytes,
        sha256: a.sha256.to_lowercase(),
        file_name: a.file_name.clone().unwrap_or_else(|| {
            a.url.rsplit(['/', '\\']).next().unwrap_or("webcleave-update").to_string()
        }),
    });

    let packs = manifest
        .packs
        .into_iter()
        .map(|p| {
            let version_ok = p
                .requires_app
                .as_deref()
                .and_then(|v| semver::Version::parse(v).ok())
                .map(|req| current >= req)
                .unwrap_or(true);
            Pack { id: p.id, name: p.name, description: p.description, size_bytes: p.size_bytes, available: p.available && version_ok }
        })
        .collect();

    Ok(Report {
        current_version: current.to_string(),
        latest_version: latest.to_string(),
        update_available: latest > current,
        released: manifest.app.released,
        notes: manifest.app.notes,
        asset,
        packs,
    })
}

fn safe_file_name(name: &str) -> String {
    let base = name.rsplit(['/', '\\']).next().unwrap_or("download");
    let cleaned: String = base
        .chars()
        .map(|c| if c.is_ascii_alphanumeric() || matches!(c, '.' | '-' | '_') { c } else { '_' })
        .collect();
    let cleaned = cleaned.trim_start_matches('.').to_string();
    if cleaned.is_empty() { "download".into() } else { cleaned }
}

/// Download `url` into `dest_dir`, checking the SHA-256 before the file gets
/// its final name. `allow_local` lets a locally-sourced manifest point at a
/// local file (used for testing without a server).
pub fn download(
    url: &str,
    sha256: &str,
    expected_size: u64,
    dest_dir: &Path,
    file_name: &str,
    allow_local: bool,
    cancel: &AtomicBool,
    on_progress: &mut dyn FnMut(u64, u64),
) -> Result<PathBuf, UpdateError> {
    fs::create_dir_all(dest_dir)?;
    let final_path = dest_dir.join(safe_file_name(file_name));
    let part = final_path.with_extension(format!(
        "{}part",
        final_path.extension().map(|e| format!("{}.", e.to_string_lossy())).unwrap_or_default()
    ));

    let (mut reader, total): (Box<dyn Read>, u64) = if is_local(url) {
        if !allow_local {
            return Err(UpdateError::InsecureAddress);
        }
        let f = fs::File::open(local_path(url))?;
        let len = f.metadata().map(|m| m.len()).unwrap_or(expected_size);
        (Box::new(f), len)
    } else {
        let resp = http_get(url)?;
        let len = resp.header("Content-Length").and_then(|v| v.parse().ok()).unwrap_or(expected_size);
        (resp.into_reader(), len)
    };

    let result = (|| -> Result<(), UpdateError> {
        let mut out = fs::File::create(&part)?;
        let mut hasher = Sha256::new();
        let mut buf = vec![0u8; 64 * 1024];
        let mut done = 0u64;
        loop {
            if cancel.load(Ordering::Relaxed) {
                return Err(UpdateError::Cancelled);
            }
            let n = reader.read(&mut buf).map_err(|_| UpdateError::Offline)?;
            if n == 0 {
                break;
            }
            hasher.update(&buf[..n]);
            out.write_all(&buf[..n])?;
            done += n as u64;
            on_progress(done, total);
        }
        out.flush()?;
        let digest = hasher.finalize().iter().map(|b| format!("{b:02x}")).collect::<String>();
        if !digest.eq_ignore_ascii_case(sha256.trim()) {
            return Err(UpdateError::ChecksumMismatch);
        }
        Ok(())
    })();

    match result {
        Ok(()) => {
            fs::rename(&part, &final_path)?;
            Ok(final_path)
        }
        Err(e) => {
            let _ = fs::remove_file(&part);
            Err(e)
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn sha(data: &[u8]) -> String {
        Sha256::digest(data).iter().map(|b| format!("{b:02x}")).collect()
    }

    fn manifest(dir: &Path, latest: &str, asset_url: &str, hash: &str) -> String {
        let json = format!(
            r#"{{"schema":1,"app":{{"latest_version":"{latest}","released":"2026-12-11","notes":"Faster.",
            "assets":{{"linux-x86_64":{{"url":"{asset_url}","size_bytes":10,"sha256":"{hash}"}}}}}},
            "packs":[{{"id":"avif","name":"AVIF","description":"d","size_bytes":123,"available":false}},
                     {{"id":"gif","name":"GIF","description":"d","size_bytes":5,"available":true,"requires_app":"9.0.0"}}]}}"#
        );
        let p = dir.join("manifest.json");
        fs::write(&p, json).unwrap();
        p.to_string_lossy().into_owned()
    }

    #[test]
    fn detects_newer_versions_and_picks_platform_asset() {
        let dir = tempfile::tempdir().unwrap();
        let m = manifest(dir.path(), "0.2.0", "https://example.com/WebCleave.AppImage", &sha(b"x"));
        let r = check(&m, "0.1.0", "linux-x86_64").unwrap();
        assert!(r.update_available);
        assert_eq!(r.latest_version, "0.2.0");
        assert_eq!(r.asset.unwrap().file_name, "WebCleave.AppImage");
        assert!(r.packs.iter().all(|p| !p.available), "pack needing a newer app must not be available");
        assert!(check(&m, "0.1.0", "windows-x86_64").unwrap().asset.is_none());
        assert!(!check(&m, "0.2.0", "linux-x86_64").unwrap().update_available);
    }

    #[test]
    fn rejects_plain_http_and_garbage() {
        assert!(matches!(check("http://example.com/m.json", "0.1.0", "x"), Err(UpdateError::InsecureAddress)));
        let dir = tempfile::tempdir().unwrap();
        let p = dir.path().join("bad.json");
        fs::write(&p, "{ nope").unwrap();
        assert!(matches!(check(p.to_str().unwrap(), "0.1.0", "x"), Err(UpdateError::BadManifest(_))));
    }

    #[test]
    fn download_verifies_checksum() {
        let dir = tempfile::tempdir().unwrap();
        let src = dir.path().join("installer.bin");
        let data = vec![7u8; 300_000];
        fs::write(&src, &data).unwrap();
        let out_dir = dir.path().join("dl");
        let cancel = AtomicBool::new(false);

        let mut last = (0, 0);
        let ok = download(src.to_str().unwrap(), &sha(&data), data.len() as u64, &out_dir, "../evil/name?.bin", true, &cancel, &mut |d, t| last = (d, t)).unwrap();
        assert_eq!(ok.parent().unwrap(), out_dir, "file name must not escape the download folder");
        assert_eq!(last.0, data.len() as u64);
        assert_eq!(fs::read(&ok).unwrap(), data);

        let bad = download(src.to_str().unwrap(), &sha(b"other"), 0, &out_dir, "bad.bin", true, &cancel, &mut |_, _| {});
        assert!(matches!(bad, Err(UpdateError::ChecksumMismatch)));
        assert!(!out_dir.join("bad.bin").exists());
        assert_eq!(fs::read_dir(&out_dir).unwrap().count(), 1, "no .part files left behind");
    }

    #[test]
    fn local_downloads_need_permission_and_can_be_cancelled() {
        let dir = tempfile::tempdir().unwrap();
        let src = dir.path().join("a.bin");
        fs::write(&src, b"abc").unwrap();
        let cancel = AtomicBool::new(false);
        let r = download(src.to_str().unwrap(), &sha(b"abc"), 3, dir.path(), "x.bin", false, &cancel, &mut |_, _| {});
        assert!(matches!(r, Err(UpdateError::InsecureAddress)));
        cancel.store(true, Ordering::Relaxed);
        let r = download(src.to_str().unwrap(), &sha(b"abc"), 3, dir.path(), "y.bin", true, &cancel, &mut |_, _| {});
        assert!(matches!(r, Err(UpdateError::Cancelled)));
    }
}
