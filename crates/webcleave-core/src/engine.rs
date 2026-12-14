use crate::convert::{convert_file, ConvertOptions};
use crate::format::Format;
use crate::plan::{JobAction, PlannedJob, SkipReason};
use rayon::prelude::*;
use serde::Serialize;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Mutex;
use std::time::Instant;

#[derive(Clone, Debug)]
pub struct BatchOptions {
    pub convert: ConvertOptions,
    pub target: Format,
    /// 0 = automatic (all cores but one, so the window stays responsive).
    pub threads: usize,
}

/// A snapshot sent to the UI after every finished file.
#[derive(Clone, Debug, Default, Serialize)]
pub struct Progress {
    pub done: usize,
    pub total: usize,
    pub converted: usize,
    pub skipped: usize,
    pub failed: usize,
    pub bytes_in: u64,
    pub bytes_out: u64,
    pub elapsed_ms: u64,
    /// Estimated time left; `None` until there is enough data to guess.
    pub eta_ms: Option<u64>,
    pub current: String,
}

#[derive(Clone, Debug, Serialize)]
pub struct Failure {
    pub path: String,
    pub message: String,
}

#[derive(Clone, Debug, Default, Serialize)]
pub struct Summary {
    pub total: usize,
    pub converted: usize,
    pub skipped_same_format: usize,
    pub skipped_exists: usize,
    pub failed: usize,
    pub cancelled: bool,
    /// Bytes of the originals that were converted (skipped files excluded).
    pub bytes_in: u64,
    pub bytes_out: u64,
    pub elapsed_ms: u64,
    /// At most the first 200 failures, to keep the message small.
    pub failures: Vec<Failure>,
}

const MAX_REPORTED_FAILURES: usize = 200;

/// Run a planned batch on a thread pool.
///
/// * `cancel` can be flipped from another thread; running files finish, queued
///   files are left alone.
/// * `on_progress` is called after every file, from worker threads.
pub fn run_batch(
    jobs: Vec<PlannedJob>,
    opts: &BatchOptions,
    cancel: &AtomicBool,
    on_progress: &(dyn Fn(Progress) + Sync),
) -> Summary {
    let total = jobs.len();
    let started = Instant::now();
    let state = Mutex::new((Progress { total, ..Default::default() }, Summary { total, ..Default::default() }));

    let threads = if opts.threads == 0 {
        std::thread::available_parallelism().map(|n| n.get().saturating_sub(1).max(1)).unwrap_or(1)
    } else {
        opts.threads
    };
    let pool = rayon::ThreadPoolBuilder::new()
        .num_threads(threads)
        .build()
        .expect("thread pool");

    pool.install(|| {
        jobs.par_iter().for_each(|job| {
            if cancel.load(Ordering::Relaxed) {
                return;
            }
            let name = job.src.path.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default();
            let outcome = match &job.action {
                JobAction::Skip(reason) => Err(Ok(*reason)),
                JobAction::Convert { dest } => {
                    // A codec bug on one weird file must not take the whole app down.
                    let attempt = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
                        convert_file(&job.src.path, dest, opts.target, &opts.convert)
                    }));
                    match attempt {
                        Ok(Ok(o)) => Ok(o),
                        Ok(Err(e)) => Err(Err(e.to_string())),
                        Err(_) => Err(Err("Something unexpected went wrong while converting this file".to_string())),
                    }
                }
            };

            let snapshot = {
                let mut guard = state.lock().unwrap();
                let (p, s) = &mut *guard;
                p.done += 1;
                match outcome {
                    Ok(o) => {
                        p.converted += 1;
                        s.converted += 1;
                        p.bytes_in += o.bytes_in;
                        p.bytes_out += o.bytes_out;
                    }
                    Err(Ok(reason)) => {
                        p.skipped += 1;
                        match reason {
                            SkipReason::SameFormat => s.skipped_same_format += 1,
                            SkipReason::Exists => s.skipped_exists += 1,
                        }
                    }
                    Err(Err(message)) => {
                        p.failed += 1;
                        s.failed += 1;
                        if s.failures.len() < MAX_REPORTED_FAILURES {
                            s.failures.push(Failure { path: job.src.path.to_string_lossy().into_owned(), message });
                        }
                    }
                }
                p.current = name;
                p.elapsed_ms = started.elapsed().as_millis() as u64;
                p.eta_ms = (p.done >= 3 && p.done < p.total)
                    .then(|| p.elapsed_ms * (p.total - p.done) as u64 / p.done as u64);
                p.clone()
            };
            on_progress(snapshot);
        });
    });

    let (p, mut s) = state.into_inner().unwrap();
    s.bytes_in = p.bytes_in;
    s.bytes_out = p.bytes_out;
    s.elapsed_ms = started.elapsed().as_millis() as u64;
    s.cancelled = cancel.load(Ordering::Relaxed) && p.done < total;
    s
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::plan::{plan, Collision, OutputMode, PlanOptions};
    use crate::scan::scan_paths;
    use image::{Rgba, RgbaImage};
    use std::sync::atomic::AtomicUsize;

    fn make_png(path: &std::path::Path, shade: u8) {
        std::fs::create_dir_all(path.parent().unwrap()).unwrap();
        RgbaImage::from_pixel(32, 32, Rgba([shade, 100, 50, 255])).save(path).unwrap();
    }

    fn setup(n: u8) -> (tempfile::TempDir, Vec<PlannedJob>) {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path().join("pics");
        for i in 0..n {
            make_png(&root.join(format!("sub{}/img{i}.png", i % 3)), i);
        }
        std::fs::write(root.join("broken.png"), b"nope").unwrap();
        let files = scan_paths(&[root], &Format::ALL).files;
        let jobs = plan(
            files,
            &PlanOptions {
                target: Format::Webp,
                mode: OutputMode::NewFolder,
                folder_name: "converted".into(),
                collision: Collision::Rename,
            },
        );
        (dir, jobs)
    }

    fn opts() -> BatchOptions {
        BatchOptions { convert: ConvertOptions::default(), target: Format::Webp, threads: 2 }
    }

    #[test]
    fn converts_a_folder_and_reports_failures() {
        let (dir, jobs) = setup(12);
        let calls = AtomicUsize::new(0);
        let summary = run_batch(jobs, &opts(), &AtomicBool::new(false), &|p| {
            calls.fetch_add(1, Ordering::Relaxed);
            assert!(p.done <= p.total);
        });
        assert_eq!(summary.total, 13);
        assert_eq!(summary.converted, 12);
        assert_eq!(summary.failed, 1);
        assert_eq!(summary.failures.len(), 1);
        assert!(summary.failures[0].path.ends_with("broken.png"));
        assert!(!summary.cancelled);
        assert_eq!(calls.load(Ordering::Relaxed), 13);
        assert!(dir.path().join("pics - converted/sub0/img0.webp").exists());
        // no leftover temp files
        let leftovers = walk(dir.path()).into_iter().filter(|p| p.contains("webcleave-part")).count();
        assert_eq!(leftovers, 0);
    }

    #[test]
    fn cancel_stops_queued_work() {
        let (_dir, jobs) = setup(30);
        let cancel = AtomicBool::new(false);
        let summary = run_batch(jobs, &BatchOptions { threads: 1, ..opts() }, &cancel, &|p| {
            if p.done >= 3 {
                cancel.store(true, Ordering::Relaxed);
            }
        });
        assert!(summary.cancelled);
        assert!(summary.converted + summary.failed < 31);
    }

    fn walk(p: &std::path::Path) -> Vec<String> {
        walkdir::WalkDir::new(p).into_iter().flatten().map(|e| e.path().to_string_lossy().into_owned()).collect()
    }
}
