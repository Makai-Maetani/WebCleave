use crate::format::Format;
use crate::scan::SourceFile;
use serde::{Deserialize, Serialize};
use std::collections::HashSet;
use std::path::{Path, PathBuf};

/// Where converted files are written.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "kind", content = "path", rename_all = "snake_case")]
pub enum OutputMode {
    /// Beside the originals, in a new folder (see [`PlanOptions::folder_name`]).
    NewFolder,
    /// Beside the originals, in the very same folder.
    SameFolder,
    /// A folder the person picked (existing or newly created).
    Custom(PathBuf),
}

/// What to do when a file with the same name already exists.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Collision {
    /// Keep both: `photo.jpg` becomes `photo (1).jpg`.
    Rename,
    Skip,
    Overwrite,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct PlanOptions {
    pub target: Format,
    pub mode: OutputMode,
    pub folder_name: String,
    pub collision: Collision,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum SkipReason {
    /// The file is already in the chosen format.
    SameFormat,
    /// A file with that name exists and the setting says to skip.
    Exists,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub enum JobAction {
    Convert { dest: PathBuf },
    Skip(SkipReason),
}

#[derive(Clone, Debug)]
pub struct PlannedJob {
    pub src: SourceFile,
    pub action: JobAction,
}

/// Remove anything that could escape the parent folder from a user-typed name.
fn clean_folder_name(name: &str) -> String {
    let cleaned: String = name
        .chars()
        .filter(|c| !matches!(c, '/' | '\\' | ':' | '*' | '?' | '"' | '<' | '>' | '|') && !c.is_control())
        .collect();
    let cleaned = cleaned.trim().trim_matches('.').trim().to_string();
    if cleaned.is_empty() { "converted".to_string() } else { cleaned }
}

/// The folder that holds the output for `file` (before the relative path is added).
fn output_root(file: &SourceFile, opts: &PlanOptions) -> PathBuf {
    let folder = clean_folder_name(&opts.folder_name);
    match &opts.mode {
        OutputMode::SameFolder => file.root.clone(),
        OutputMode::Custom(dir) => dir.clone(),
        OutputMode::NewFolder => {
            if file.from_folder {
                // Dropped folder "Photos" -> sibling folder "Photos - converted"
                let name = file
                    .root
                    .file_name()
                    .map(|n| n.to_string_lossy().into_owned())
                    .unwrap_or_else(|| "images".into());
                match file.root.parent() {
                    Some(parent) if !parent.as_os_str().is_empty() => {
                        parent.join(format!("{name} - {folder}"))
                    }
                    _ => file.root.join(&folder),
                }
            } else {
                file.root.join(&folder)
            }
        }
    }
}

/// The folder the first file will land in. Used to tell people where their
/// files are going before they press Convert.
pub fn describe_destination(files: &[SourceFile], opts: &PlanOptions) -> Option<PathBuf> {
    files.first().map(|f| output_root(f, opts))
}

fn key(p: &Path) -> String {
    // Windows and macOS file systems are usually case-insensitive.
    p.to_string_lossy().to_lowercase()
}

fn numbered(dest: &Path, n: u32) -> PathBuf {
    let stem = dest.file_stem().map(|s| s.to_string_lossy().into_owned()).unwrap_or_default();
    let ext = dest.extension().map(|e| e.to_string_lossy().into_owned()).unwrap_or_default();
    dest.with_file_name(format!("{stem} ({n}).{ext}"))
}

/// Decide the fate of every file up front, on one thread, so that parallel
/// conversion never has two workers fighting over the same output name
/// (e.g. `a.webp` and `a.png` both becoming `a.jpg`).
pub fn plan(files: Vec<SourceFile>, opts: &PlanOptions) -> Vec<PlannedJob> {
    let mut claimed: HashSet<String> = HashSet::new();
    let mut jobs = Vec::with_capacity(files.len());

    for src in files {
        if src.format == opts.target {
            jobs.push(PlannedJob { src, action: JobAction::Skip(SkipReason::SameFormat) });
            continue;
        }
        let base = output_root(&src, opts).join(&src.rel).with_extension(opts.target.extension());

        let mut dest = base.clone();
        let mut n = 0u32;
        let action = loop {
            let in_batch = claimed.contains(&key(&dest));
            let on_disk = dest.exists();
            if !in_batch && !on_disk {
                break JobAction::Convert { dest: dest.clone() };
            }
            match opts.collision {
                Collision::Skip => break JobAction::Skip(SkipReason::Exists),
                Collision::Overwrite if on_disk && !in_batch => {
                    break JobAction::Convert { dest: dest.clone() }
                }
                // Rename, or two files in this batch wanting the same name.
                _ => {
                    n += 1;
                    dest = numbered(&base, n);
                }
            }
        };
        if let JobAction::Convert { dest } = &action {
            claimed.insert(key(dest));
        }
        jobs.push(PlannedJob { src, action });
    }
    jobs
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;

    fn file(root: &Path, rel: &str, format: Format, from_folder: bool) -> SourceFile {
        SourceFile {
            path: root.join(rel),
            root: root.to_path_buf(),
            rel: PathBuf::from(rel),
            from_folder,
            format,
            size: 1,
        }
    }

    fn opts(mode: OutputMode, collision: Collision) -> PlanOptions {
        PlanOptions { target: Format::Jpeg, mode, folder_name: "converted".into(), collision }
    }

    fn dest(job: &PlannedJob) -> PathBuf {
        match &job.action {
            JobAction::Convert { dest } => dest.clone(),
            other => panic!("expected convert, got {other:?}"),
        }
    }

    #[test]
    fn new_folder_mode_mirrors_dropped_folders_beside_them() {
        let root = PathBuf::from("/data/Photos");
        let jobs = plan(
            vec![file(&root, "sub/a.webp", Format::Webp, true)],
            &opts(OutputMode::NewFolder, Collision::Rename),
        );
        assert_eq!(dest(&jobs[0]), PathBuf::from("/data/Photos - converted/sub/a.jpg"));
    }

    #[test]
    fn new_folder_mode_for_single_files_uses_subfolder() {
        let root = PathBuf::from("/data/Photos");
        let jobs = plan(
            vec![file(&root, "a.webp", Format::Webp, false)],
            &opts(OutputMode::NewFolder, Collision::Rename),
        );
        assert_eq!(dest(&jobs[0]), PathBuf::from("/data/Photos/converted/a.jpg"));
    }

    #[test]
    fn custom_and_same_folder_modes() {
        let root = PathBuf::from("/data/Photos");
        let f = file(&root, "x/a.webp", Format::Webp, true);
        let custom = plan(vec![f.clone()], &opts(OutputMode::Custom("/out".into()), Collision::Rename));
        assert_eq!(dest(&custom[0]), PathBuf::from("/out/x/a.jpg"));
        let same = plan(vec![f], &opts(OutputMode::SameFolder, Collision::Rename));
        assert_eq!(dest(&same[0]), PathBuf::from("/data/Photos/x/a.jpg"));
    }

    #[test]
    fn skips_files_already_in_target_format() {
        let root = PathBuf::from("/d");
        let jobs = plan(
            vec![file(&root, "a.jpg", Format::Jpeg, false)],
            &opts(OutputMode::NewFolder, Collision::Rename),
        );
        assert_eq!(jobs[0].action, JobAction::Skip(SkipReason::SameFormat));
    }

    #[test]
    fn same_name_inside_one_batch_never_collides() {
        let root = PathBuf::from("/d");
        let jobs = plan(
            vec![file(&root, "a.webp", Format::Webp, false), file(&root, "a.png", Format::Png, false)],
            &opts(OutputMode::NewFolder, Collision::Overwrite),
        );
        assert_eq!(dest(&jobs[0]), PathBuf::from("/d/converted/a.jpg"));
        assert_eq!(dest(&jobs[1]), PathBuf::from("/d/converted/a (1).jpg"));
    }

    #[test]
    fn existing_files_follow_the_collision_setting() {
        let dir = tempfile::tempdir().unwrap();
        fs::write(dir.path().join("a.jpg"), b"old").unwrap();
        let f = file(dir.path(), "a.webp", Format::Webp, false);

        let renamed = plan(vec![f.clone()], &opts(OutputMode::SameFolder, Collision::Rename));
        assert_eq!(dest(&renamed[0]), dir.path().join("a (1).jpg"));

        let skipped = plan(vec![f.clone()], &opts(OutputMode::SameFolder, Collision::Skip));
        assert_eq!(skipped[0].action, JobAction::Skip(SkipReason::Exists));

        let overwritten = plan(vec![f], &opts(OutputMode::SameFolder, Collision::Overwrite));
        assert_eq!(dest(&overwritten[0]), dir.path().join("a.jpg"));
    }

    #[test]
    fn folder_names_cannot_escape() {
        let root = PathBuf::from("/data/Photos");
        let mut o = opts(OutputMode::NewFolder, Collision::Rename);
        o.folder_name = "../../etc".into();
        let jobs = plan(vec![file(&root, "a.webp", Format::Webp, false)], &o);
        assert_eq!(dest(&jobs[0]), PathBuf::from("/data/Photos/etc/a.jpg"));
        o.folder_name = "  ".into();
        let jobs = plan(vec![file(&root, "a.webp", Format::Webp, false)], &o);
        assert_eq!(dest(&jobs[0]), PathBuf::from("/data/Photos/converted/a.jpg"));
    }
}
