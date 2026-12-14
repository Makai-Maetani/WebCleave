//! Bookkeeping for optional format packs that live on disk.
//!
//! A pack is a folder `<packs dir>/<id>/` containing a `pack.json` file. This
//! module only *lists, measures and removes* them; downloading is done by
//! `webcleave-update`. Deleting a pack's folder is all it takes to uninstall it.

use serde::{Deserialize, Serialize};
use std::fs;
use std::path::Path;

#[derive(Debug, Deserialize)]
struct PackMeta {
    id: String,
    name: String,
    #[serde(default)]
    description: String,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
pub struct InstalledPack {
    pub id: String,
    pub name: String,
    pub description: String,
    pub size_bytes: u64,
}

/// Total size of every file under `path` (0 if it doesn't exist).
pub fn dir_size(path: &Path) -> u64 {
    let Ok(entries) = fs::read_dir(path) else { return 0 };
    entries
        .flatten()
        .map(|e| match e.metadata() {
            Ok(m) if m.is_dir() => dir_size(&e.path()),
            Ok(m) => m.len(),
            Err(_) => 0,
        })
        .sum()
}

/// Pack ids become folder names, so keep them boring.
pub fn is_valid_id(id: &str) -> bool {
    !id.is_empty()
        && id.len() <= 40
        && id.chars().all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == '-' || c == '_')
}

/// Every well-formed pack under `packs_dir`, sorted by name.
pub fn list_installed(packs_dir: &Path) -> Vec<InstalledPack> {
    let Ok(entries) = fs::read_dir(packs_dir) else { return Vec::new() };
    let mut packs: Vec<InstalledPack> = entries
        .flatten()
        .filter(|e| e.path().is_dir())
        .filter_map(|e| {
            let dir = e.path();
            let meta: PackMeta = serde_json::from_str(&fs::read_to_string(dir.join("pack.json")).ok()?).ok()?;
            // The folder name must match the id, so a pack can't pretend to be another one.
            (is_valid_id(&meta.id) && dir.file_name()?.to_str()? == meta.id).then(|| InstalledPack {
                size_bytes: dir_size(&dir),
                id: meta.id,
                name: meta.name,
                description: meta.description,
            })
        })
        .collect();
    packs.sort_by(|a, b| a.name.to_lowercase().cmp(&b.name.to_lowercase()));
    packs
}

/// Uninstall a pack by deleting its folder.
pub fn remove_installed(packs_dir: &Path, id: &str) -> Result<(), String> {
    if !is_valid_id(id) {
        return Err("That isn't a valid format id.".into());
    }
    let dir = packs_dir.join(id);
    if !dir.is_dir() {
        return Ok(()); // already gone
    }
    fs::remove_dir_all(dir).map_err(|e| format!("Could not remove it: {e}"))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn make_pack(root: &Path, id: &str, name: &str, bytes: usize) {
        let dir = root.join(id);
        fs::create_dir_all(&dir).unwrap();
        fs::write(dir.join("pack.json"), format!(r#"{{"id":"{id}","name":"{name}","description":"d"}}"#)).unwrap();
        fs::write(dir.join("codec.bin"), vec![0u8; bytes]).unwrap();
    }

    #[test]
    fn lists_measures_and_removes_packs() {
        let dir = tempfile::tempdir().unwrap();
        make_pack(dir.path(), "heic", "HEIC", 5000);
        make_pack(dir.path(), "avif", "AVIF", 3000);
        fs::create_dir_all(dir.path().join("junk")).unwrap(); // no pack.json: ignored

        let packs = list_installed(dir.path());
        assert_eq!(packs.iter().map(|p| p.name.as_str()).collect::<Vec<_>>(), ["AVIF", "HEIC"]);
        assert!(packs[0].size_bytes >= 3000);

        remove_installed(dir.path(), "avif").unwrap();
        assert_eq!(list_installed(dir.path()).len(), 1);
        remove_installed(dir.path(), "avif").unwrap(); // removing twice is fine
    }

    #[test]
    fn rejects_dangerous_ids_and_mismatched_folders() {
        let dir = tempfile::tempdir().unwrap();
        assert!(remove_installed(dir.path(), "../x").is_err());
        assert!(remove_installed(dir.path(), "").is_err());
        // folder says "a", pack.json claims to be "b"
        let d = dir.path().join("a");
        fs::create_dir_all(&d).unwrap();
        fs::write(d.join("pack.json"), r#"{"id":"b","name":"B"}"#).unwrap();
        assert!(list_installed(dir.path()).is_empty());
        assert_eq!(dir_size(&dir.path().join("missing")), 0);
    }
}
