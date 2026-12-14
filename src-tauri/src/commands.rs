use crate::settings::{self, Settings};
use crate::uninstall;
use serde::{Deserialize, Serialize};
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Instant;
use tauri::{AppHandle, Emitter, Manager, State};
use tauri_plugin_opener::OpenerExt;
use webcleave_core::{
    describe_destination, plan, run_batch, BatchOptions, ConvertOptions, Format, PlanOptions,
    ScanResult, SourceFile, Summary,
};

#[derive(Default)]
pub struct AppState {
    /// Set while a conversion runs; flipping it cancels the queue.
    conversion: Mutex<Option<Arc<AtomicBool>>>,
    download_cancel: Arc<AtomicBool>,
}

#[derive(Serialize)]
pub struct AppInfo {
    version: &'static str,
    os: &'static str,
    arch: &'static str,
    /// Where update checks go, so the UI can say so honestly.
    update_source: String,
}

/// Always the project's GitHub manifest. Debug builds (`npm run tauri dev`) can be
/// pointed at a local test manifest with the WEBCLEAVE_UPDATE_SOURCE variable;
/// release builds ignore it.
fn update_source() -> String {
    #[cfg(debug_assertions)]
    if let Ok(s) = std::env::var("WEBCLEAVE_UPDATE_SOURCE") {
        if !s.trim().is_empty() {
            return s;
        }
    }
    settings::UPDATE_SOURCE.to_string()
}

#[tauri::command]
pub fn app_info() -> AppInfo {
    AppInfo {
        version: env!("CARGO_PKG_VERSION"),
        os: std::env::consts::OS,
        arch: std::env::consts::ARCH,
        update_source: update_source(),
    }
}

/// Files or folders passed on the command line (`webcleave ./photos`), which is also
/// what "Open with WebCleave" in a file manager does.
#[tauri::command]
pub fn launch_paths() -> Vec<String> {
    std::env::args().skip(1).filter(|a| !a.starts_with('-')).collect()
}

#[tauri::command]
pub fn load_settings(app: AppHandle) -> Settings {
    settings::load(&app)
}

#[tauri::command]
pub fn save_settings(app: AppHandle, settings: Settings) -> Result<(), String> {
    settings::save(&app, &settings)
}

// ---- scanning --------------------------------------------------------------

#[tauri::command]
pub async fn scan_paths(paths: Vec<String>, accepted: Vec<Format>) -> Result<ScanResult, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let paths: Vec<PathBuf> = paths.into_iter().map(PathBuf::from).collect();
        webcleave_core::scan_paths(&paths, &accepted)
    })
    .await
    .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn preview_destination(file: SourceFile, plan: PlanOptions) -> Option<String> {
    describe_destination(std::slice::from_ref(&file), &plan).map(|p| p.to_string_lossy().into_owned())
}

// ---- converting ------------------------------------------------------------

#[derive(Deserialize)]
pub struct StartRequest {
    files: Vec<SourceFile>,
    plan: PlanOptions,
    jpeg_quality: u8,
    webp_quality: u8,
    background: String,
    threads: usize,
}

#[derive(Clone, Serialize)]
struct DonePayload {
    summary: Summary,
    output_dir: Option<String>,
}

/// Clears the "running" flag even if the worker thread panics.
struct RunGuard(AppHandle);
impl Drop for RunGuard {
    fn drop(&mut self) {
        if let Some(state) = self.0.try_state::<AppState>() {
            *state.conversion.lock().unwrap() = None;
        }
    }
}

#[tauri::command]
pub fn start_conversion(app: AppHandle, state: State<AppState>, request: StartRequest) -> Result<(), String> {
    if request.files.is_empty() {
        return Err("Add some images first.".into());
    }
    let cancel = {
        let mut running = state.conversion.lock().unwrap();
        if running.is_some() {
            return Err("A conversion is already running.".into());
        }
        let flag = Arc::new(AtomicBool::new(false));
        *running = Some(flag.clone());
        flag
    };

    std::thread::spawn(move || {
        let _guard = RunGuard(app.clone());
        let output_dir = describe_destination(&request.files, &request.plan)
            .map(|p| p.to_string_lossy().into_owned());
        let target = request.plan.target;
        let jobs = plan(request.files, &request.plan);
        let opts = BatchOptions {
            convert: ConvertOptions {
                jpeg_quality: request.jpeg_quality,
                webp_quality: request.webp_quality,
                background: settings::parse_hex(&request.background),
            },
            target,
            threads: request.threads,
        };

        // Thousands of tiny files would flood the UI; tell it ~16 times a second.
        let started = Instant::now();
        let last_emit = AtomicU64::new(0);
        let summary = run_batch(jobs, &opts, &cancel, &|p| {
            let now = started.elapsed().as_millis() as u64;
            let finished = p.done == p.total;
            if finished || now.saturating_sub(last_emit.load(Ordering::Relaxed)) >= 60 {
                last_emit.store(now, Ordering::Relaxed);
                let _ = app.emit("convert-progress", p);
            }
        });
        let _ = app.emit("convert-done", DonePayload { summary, output_dir });
    });
    Ok(())
}

#[tauri::command]
pub fn cancel_conversion(state: State<AppState>) {
    if let Some(flag) = state.conversion.lock().unwrap().as_ref() {
        flag.store(true, Ordering::Relaxed);
    }
}

// ---- opening things --------------------------------------------------------

#[tauri::command]
pub fn open_folder(app: AppHandle, path: String) -> Result<(), String> {
    let p = PathBuf::from(&path);
    let dir = if p.is_dir() { p } else { p.parent().map(PathBuf::from).unwrap_or(p) };
    if !dir.exists() {
        return Err("That folder doesn't exist (yet). Nothing was written there.".into());
    }
    app.opener().open_path(dir.to_string_lossy(), None::<&str>).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn open_link(app: AppHandle, url: String) -> Result<(), String> {
    if !url.starts_with("https://") {
        return Err("Only https links can be opened.".into());
    }
    app.opener().open_url(url, None::<&str>).map_err(|e| e.to_string())
}

// ---- online (always started by a button press) -----------------------------

/// Which installer in the update manifest suits this copy (e.g. `windows-x86_64`,
/// `linux-x86_64-deb`, `linux-x86_64-appimage`), so someone who installed the .deb is
/// never offered an AppImage.
fn platform_key() -> String {
    let arch = std::env::consts::ARCH;
    match std::env::consts::OS {
        "linux" => {
            let kind = if std::env::var_os("APPIMAGE").is_some() { "appimage" } else { "deb" };
            format!("linux-{arch}-{kind}")
        }
        os => format!("{os}-{arch}"),
    }
}

#[tauri::command]
pub async fn check_for_updates() -> Result<webcleave_update::Report, String> {
    let source = update_source();
    tauri::async_runtime::spawn_blocking(move || {
        webcleave_update::check(&source, env!("CARGO_PKG_VERSION"), &platform_key()).map_err(|e| e.to_string())
    })
    .await
    .map_err(|e| e.to_string())?
}

#[derive(Deserialize)]
pub struct DownloadRequest {
    url: String,
    sha256: String,
    size_bytes: u64,
    file_name: String,
}

#[derive(Clone, Serialize)]
struct DownloadProgress {
    downloaded: u64,
    total: u64,
}

#[tauri::command]
pub async fn download_update(app: AppHandle, state: State<'_, AppState>, request: DownloadRequest) -> Result<String, String> {
    let cancel = state.download_cancel.clone();
    cancel.store(false, Ordering::Relaxed);
    let allow_local = webcleave_update::is_local(&update_source());
    // The desktop's Downloads folder; if the system doesn't define one, ~/Downloads;
    // as a last resort, the app's own data folder.
    let dir = app
        .path()
        .download_dir()
        .or_else(|_| app.path().home_dir().map(|h| h.join("Downloads")))
        .or_else(|_| app.path().app_data_dir())
        .map_err(|e| e.to_string())?;

    tauri::async_runtime::spawn_blocking(move || {
        let last = AtomicU64::new(0);
        let started = Instant::now();
        let mut progress = |downloaded: u64, total: u64| {
            let now = started.elapsed().as_millis() as u64;
            if downloaded == total || now.saturating_sub(last.load(Ordering::Relaxed)) >= 80 {
                last.store(now, Ordering::Relaxed);
                let _ = app.emit("download-progress", DownloadProgress { downloaded, total });
            }
        };
        webcleave_update::download(
            &request.url,
            &request.sha256,
            request.size_bytes,
            &dir,
            &request.file_name,
            allow_local,
            &cancel,
            &mut progress,
        )
        .map(|p| p.to_string_lossy().into_owned())
        .map_err(|e| e.to_string())
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub fn cancel_download(state: State<AppState>) {
    state.download_cancel.store(true, Ordering::Relaxed);
}

// ---- installed formats and app size ----------------------------------------

fn packs_dir(app: &AppHandle) -> Result<PathBuf, String> {
    app.path().app_data_dir().map(|d| d.join("packs")).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn installed_packs(app: AppHandle) -> Vec<webcleave_core::packs::InstalledPack> {
    packs_dir(&app).map(|d| webcleave_core::packs::list_installed(&d)).unwrap_or_default()
}

#[tauri::command]
pub fn remove_pack(app: AppHandle, id: String) -> Result<(), String> {
    webcleave_core::packs::remove_installed(&packs_dir(&app)?, &id)
}

#[derive(Serialize)]
pub struct AppSize {
    /// WebCleave itself, including the built-in WebP, PNG and JPG support.
    app_bytes: u64,
    /// Everything downloaded for extra formats.
    packs_bytes: u64,
    total_bytes: u64,
    /// Development builds are unoptimised and much bigger than the released app.
    debug: bool,
}

#[tauri::command]
pub fn app_size(app: AppHandle) -> AppSize {
    // An AppImage is one file on disk; otherwise measure the running program.
    let app_bytes = std::env::var("APPIMAGE")
        .ok()
        .and_then(|p| std::fs::metadata(p).ok())
        .or_else(|| std::env::current_exe().ok().and_then(|p| std::fs::metadata(p).ok()))
        .map(|m| m.len())
        .unwrap_or(0);
    let packs_bytes = packs_dir(&app).map(|d| webcleave_core::packs::dir_size(&d)).unwrap_or(0);
    AppSize { app_bytes, packs_bytes, total_bytes: app_bytes + packs_bytes, debug: cfg!(debug_assertions) }
}

// ---- uninstall ---------------------------------------------------------------

#[tauri::command]
pub fn install_info() -> uninstall::InstallKind {
    uninstall::detect()
}

/// Remove WebCleave. `delete_data` also deletes its settings and downloaded formats.
/// On success the app quits, so this only ever returns an error.
#[tauri::command]
pub async fn uninstall_app(app: AppHandle, delete_data: bool) -> Result<(), String> {
    let kind = uninstall::detect();
    let windows_uninstaller = matches!(kind, uninstall::InstallKind::WindowsInstaller { .. });

    tauri::async_runtime::spawn_blocking(uninstall::run).await.map_err(|e| e.to_string())??;

    // The Windows uninstaller asks about settings itself; everywhere else we handle it.
    if delete_data && !windows_uninstaller {
        let p = app.path();
        let dirs: Vec<PathBuf> = [p.app_config_dir(), p.app_data_dir(), p.app_local_data_dir(), p.app_cache_dir()]
            .into_iter()
            .flatten()
            .collect();
        webcleave_core::install::remove_app_dirs(&dirs, &app.config().identifier);
    }
    app.exit(0);
    Ok(())
}
