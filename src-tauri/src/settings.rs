use serde::{Deserialize, Serialize};
use std::fs;
use std::path::PathBuf;
use tauri::{AppHandle, Manager};
use webcleave_core::{Collision, Format, OutputMode};

/// The one place WebCleave ever looks for updates.
pub const UPDATE_SOURCE: &str =
    "https://raw.githubusercontent.com/Makai-Maetani/WebCleave/main/manifest/manifest.json";

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(default)]
pub struct Settings {
    pub target: Format,
    pub jpeg_quality: u8,
    pub webp_quality: u8,
    /// `#rrggbb`, used instead of transparency when saving JPG.
    pub background: String,
    pub output_mode: OutputMode,
    pub folder_name: String,
    pub collision: Collision,
    /// `system`, `light` or `dark`.
    pub theme: String,
    /// Formats the person has switched on. Off formats disappear from the app.
    pub enabled_formats: Vec<Format>,
    /// 0 = automatic.
    pub threads: usize,
}

impl Default for Settings {
    fn default() -> Self {
        Self {
            target: Format::Jpeg,
            jpeg_quality: 90,
            webp_quality: 90,
            background: "#ffffff".into(),
            output_mode: OutputMode::NewFolder,
            folder_name: "converted".into(),
            collision: Collision::Rename,
            theme: "system".into(),
            enabled_formats: Format::ALL.to_vec(),
            threads: 0,
        }
    }
}

fn path(app: &AppHandle) -> Result<PathBuf, String> {
    app.path()
        .app_config_dir()
        .map(|d| d.join("settings.json"))
        .map_err(|e| e.to_string())
}

pub fn load(app: &AppHandle) -> Settings {
    path(app)
        .ok()
        .and_then(|p| fs::read_to_string(p).ok())
        .and_then(|t| serde_json::from_str(&t).ok())
        .unwrap_or_default()
}

pub fn save(app: &AppHandle, settings: &Settings) -> Result<(), String> {
    let p = path(app)?;
    if let Some(dir) = p.parent() {
        fs::create_dir_all(dir).map_err(|e| e.to_string())?;
    }
    let tmp = p.with_extension("json.tmp");
    let json = serde_json::to_string_pretty(settings).map_err(|e| e.to_string())?;
    fs::write(&tmp, json).map_err(|e| e.to_string())?;
    fs::rename(&tmp, &p).map_err(|e| e.to_string())
}

/// `#rrggbb` -> bytes, falling back to white.
pub fn parse_hex(hex: &str) -> [u8; 3] {
    let h = hex.trim().trim_start_matches('#');
    if h.len() == 6 {
        if let Ok(n) = u32::from_str_radix(h, 16) {
            return [(n >> 16) as u8, (n >> 8) as u8, n as u8];
        }
    }
    [255, 255, 255]
}
