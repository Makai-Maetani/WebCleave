use crate::format::Format;
use serde::{Deserialize, Serialize};
use std::collections::HashSet;
use std::path::{Path, PathBuf};
use walkdir::WalkDir;

/// One image found on disk, remembering where it came from so the output can
/// mirror the original folder structure.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct SourceFile {
    pub path: PathBuf,
    /// The dropped folder (or, for a single dropped file, its parent folder).
    pub root: PathBuf,
    /// Path of the file relative to `root`.
    pub rel: PathBuf,
    /// True when the file was found by scanning a dropped folder.
    pub from_folder: bool,
    pub format: Format,
    pub size: u64,
}

#[derive(Debug, Default, Serialize)]
pub struct ScanResult {
    pub files: Vec<SourceFile>,
    /// Files that were looked at but are not an accepted image format.
    pub ignored: usize,
}

fn is_hidden(name: &std::ffi::OsStr) -> bool {
    name.to_str().map(|n| n.starts_with('.')).unwrap_or(false)
}

/// Expand dropped paths (files and/or folders, folders are searched
/// recursively) into the images WebCleave can convert.
pub fn scan_paths(paths: &[PathBuf], accepted: &[Format]) -> ScanResult {
    let mut result = ScanResult::default();
    let mut seen: HashSet<PathBuf> = HashSet::new();

    let mut push = |result: &mut ScanResult, path: PathBuf, root: PathBuf, from_folder: bool| {
        if path.to_str().is_none() || root.to_str().is_none() {
            // The UI speaks JSON, which cannot carry non-UTF-8 paths.
            result.ignored += 1;
            return;
        }
        match Format::from_path(&path) {
            Some(format) if accepted.contains(&format) => {
                if !seen.insert(path.clone()) {
                    return; // already added
                }
                let rel = path.strip_prefix(&root).unwrap_or(&path).to_path_buf();
                let size = std::fs::metadata(&path).map(|m| m.len()).unwrap_or(0);
                result.files.push(SourceFile { path, root, rel, from_folder, format, size });
            }
            _ => result.ignored += 1,
        }
    };

    for input in paths {
        if input.is_dir() {
            let walker = WalkDir::new(input)
                .follow_links(false)
                .sort_by_file_name()
                .into_iter()
                .filter_entry(|e| e.depth() == 0 || !is_hidden(e.file_name()));
            for entry in walker.flatten() {
                if entry.file_type().is_file() {
                    push(&mut result, entry.path().to_path_buf(), input.clone(), true);
                }
            }
        } else if input.is_file() {
            if is_hidden(input.file_name().unwrap_or_default()) {
                continue;
            }
            let root = input
                .parent()
                .map(Path::to_path_buf)
                .unwrap_or_else(|| PathBuf::from("."));
            push(&mut result, input.clone(), root, false);
        }
    }
    result
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;

    fn touch(p: &Path) {
        fs::create_dir_all(p.parent().unwrap()).unwrap();
        fs::write(p, b"x").unwrap();
    }

    #[test]
    fn scans_folders_recursively_and_filters() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path().join("Photos");
        touch(&root.join("a.webp"));
        touch(&root.join("sub/b.PNG"));
        touch(&root.join("sub/deep/c.jpeg"));
        touch(&root.join("notes.txt"));
        touch(&root.join(".hidden/d.webp"));

        let res = scan_paths(&[root.clone()], &Format::ALL);
        let mut rels: Vec<_> = res.files.iter().map(|f| f.rel.clone()).collect();
        rels.sort();
        assert_eq!(rels.len(), 3);
        assert!(rels.contains(&PathBuf::from("sub/deep/c.jpeg")));
        assert_eq!(res.ignored, 1); // notes.txt
        assert!(res.files.iter().all(|f| f.from_folder && f.root == root));
    }

    #[test]
    fn dedupes_and_respects_accepted_formats() {
        let dir = tempfile::tempdir().unwrap();
        let f = dir.path().join("one.webp");
        touch(&f);
        touch(&dir.path().join("two.png"));

        let res = scan_paths(&[f.clone(), f.clone(), dir.path().to_path_buf()], &[Format::Webp]);
        assert_eq!(res.files.len(), 1);
        assert_eq!(res.files[0].root, dir.path());
        assert!(!res.files[0].from_folder);
    }
}
