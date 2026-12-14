// Shapes that cross the Rust <-> TypeScript boundary. Keep in sync with
// crates/webcleave-core (serde output) and src-tauri/src/settings.rs.

export type FormatId = "jpeg" | "png" | "webp";

export type OutputMode =
  | { kind: "new_folder" }
  | { kind: "same_folder" }
  | { kind: "custom"; path: string };

export type Collision = "rename" | "skip" | "overwrite";
export type ThemeChoice = "system" | "light" | "dark";

export interface Settings {
  target: FormatId;
  jpeg_quality: number;
  webp_quality: number;
  background: string;
  output_mode: OutputMode;
  folder_name: string;
  collision: Collision;
  theme: ThemeChoice;
  enabled_formats: FormatId[];
  threads: number;
}

export interface SourceFile {
  path: string;
  root: string;
  rel: string;
  from_folder: boolean;
  format: FormatId;
  size: number;
}

export interface ScanResult {
  files: SourceFile[];
  ignored: number;
}

export interface Progress {
  done: number;
  total: number;
  converted: number;
  skipped: number;
  failed: number;
  bytes_in: number;
  bytes_out: number;
  elapsed_ms: number;
  eta_ms: number | null;
  current: string;
}

export interface Failure {
  path: string;
  message: string;
}

export interface Summary {
  total: number;
  converted: number;
  skipped_same_format: number;
  skipped_exists: number;
  failed: number;
  cancelled: boolean;
  bytes_in: number;
  bytes_out: number;
  elapsed_ms: number;
  failures: Failure[];
}

export interface DonePayload {
  summary: Summary;
  output_dir: string | null;
}

export interface AppInfo {
  version: string;
  os: string;
  arch: string;
  /** Where update checks go (always the project's GitHub in a normal build). */
  update_source: string;
}

export interface InstalledPack {
  id: string;
  name: string;
  description: string;
  size_bytes: number;
}

/** How this copy of WebCleave was installed, which decides what "uninstall" means. */
export type InstallInfo =
  | { kind: "deb"; package: string }
  | { kind: "app_image"; path: string }
  | { kind: "windows_installer"; uninstaller: string }
  | { kind: "portable" };

export interface AppSize {
  app_bytes: number;
  packs_bytes: number;
  total_bytes: number;
  /** True for development builds, which are far larger than the released app. */
  debug: boolean;
}

export interface UpdateAsset {
  url: string;
  size_bytes: number;
  sha256: string;
  file_name: string;
}

export interface Pack {
  id: string;
  name: string;
  description: string;
  size_bytes: number;
  available: boolean;
}

export interface UpdateReport {
  current_version: string;
  latest_version: string;
  update_available: boolean;
  released: string | null;
  notes: string | null;
  asset: UpdateAsset | null;
  packs: Pack[];
}

export interface DownloadProgress {
  downloaded: number;
  total: number;
}

export type Screen = "home" | "queue" | "converting" | "done";
export type SettingsTab = "general" | "formats" | "online" | "uninstall" | "about";

export type OnlineState =
  | { phase: "offline" }
  | { phase: "connecting" }
  | { phase: "checked"; report: UpdateReport }
  | { phase: "downloading"; report: UpdateReport; progress: DownloadProgress }
  | { phase: "downloaded"; report: UpdateReport; path: string }
  | { phase: "error"; message: string };

// ---- requests --------------------------------------------------------------

export interface PlanRequest {
  target: FormatId;
  mode: OutputMode;
  folder_name: string;
  collision: Collision;
}

export interface StartRequest {
  files: SourceFile[];
  plan: PlanRequest;
  jpeg_quality: number;
  webp_quality: number;
  background: string;
  threads: number;
}
