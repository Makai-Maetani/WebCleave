// The only file that talks to the Rust side. Everything else imports from here,
// so the UI can run against a mock backend in a plain browser.
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import { open } from "@tauri-apps/plugin-dialog";
import * as mock from "./mock";
import type {
  AppInfo, AppSize, DonePayload, InstallInfo, InstalledPack, DownloadProgress, FormatId, PlanRequest, Progress, ScanResult, Settings, SourceFile,
  StartRequest, UpdateAsset, UpdateReport,
} from "./types";

export const inTauri = "__TAURI_INTERNALS__" in window;

export const appInfo = (): Promise<AppInfo> => (inTauri ? invoke("app_info") : mock.appInfo());
export const installedPacks = (): Promise<InstalledPack[]> => (inTauri ? invoke("installed_packs") : mock.installedPacks());
export const appSize = (): Promise<AppSize> => (inTauri ? invoke("app_size") : mock.appSize());
export const removePack = (id: string): Promise<void> => (inTauri ? invoke("remove_pack", { id }) : mock.removePack());
export const installInfo = (): Promise<InstallInfo> => (inTauri ? invoke("install_info") : mock.installInfo());
export const uninstallApp = (deleteData: boolean): Promise<void> => (inTauri ? invoke("uninstall_app", { deleteData }) : mock.uninstallApp());
export const launchPaths = (): Promise<string[]> => (inTauri ? invoke("launch_paths") : Promise.resolve([]));
export const loadSettings = (): Promise<Settings> => (inTauri ? invoke("load_settings") : mock.loadSettings());
export const saveSettings = (settings: Settings): Promise<void> =>
  inTauri ? invoke("save_settings", { settings }) : mock.saveSettings(settings);

export const scanPaths = (paths: string[], accepted: FormatId[]): Promise<ScanResult> =>
  inTauri ? invoke("scan_paths", { paths, accepted }) : mock.scanPaths();

export const previewDestination = (file: SourceFile, plan: PlanRequest): Promise<string | null> =>
  inTauri ? invoke("preview_destination", { file, plan }) : mock.previewDestination();

export const startConversion = (request: StartRequest): Promise<void> =>
  inTauri ? invoke("start_conversion", { request }) : mock.startConversion(request.files.length, request.plan.target);

export const cancelConversion = (): Promise<void> | void => (inTauri ? invoke("cancel_conversion") : mock.cancelConversion());
export const openFolder = (path: string): Promise<void> => (inTauri ? invoke("open_folder", { path }) : Promise.resolve());
export const openLink = (url: string): Promise<void> => (inTauri ? invoke("open_link", { url }) : Promise.resolve());

export const checkForUpdates = (): Promise<UpdateReport> => (inTauri ? invoke("check_for_updates") : mock.checkForUpdates());
export const downloadUpdate = (asset: UpdateAsset): Promise<string> =>
  inTauri
    ? invoke("download_update", {
        request: { url: asset.url, sha256: asset.sha256, size_bytes: asset.size_bytes, file_name: asset.file_name },
      })
    : mock.downloadUpdate(asset.size_bytes);
export const cancelDownload = (): Promise<void> | void => (inTauri ? invoke("cancel_download") : undefined);

// ---- events ----------------------------------------------------------------

type Unlisten = () => void;

export async function onProgress(cb: (p: Progress) => void): Promise<Unlisten> {
  return inTauri ? listen<Progress>("convert-progress", (e) => cb(e.payload)) : mock.on("convert-progress", cb);
}
export async function onDone(cb: (d: DonePayload) => void): Promise<Unlisten> {
  return inTauri ? listen<DonePayload>("convert-done", (e) => cb(e.payload)) : mock.on("convert-done", cb);
}
export async function onDownloadProgress(cb: (d: DownloadProgress) => void): Promise<Unlisten> {
  return inTauri ? listen<DownloadProgress>("download-progress", (e) => cb(e.payload)) : mock.on("download-progress", cb);
}

export interface DragEvent {
  type: "enter" | "over" | "drop" | "leave";
  paths?: string[];
}
/** Files dropped onto the window arrive as real disk paths, which is why this is a desktop app and not a web page. */
export async function onDragDrop(cb: (e: DragEvent) => void): Promise<Unlisten> {
  if (!inTauri) return () => {};
  return getCurrentWebview().onDragDropEvent((event) => {
    const p = event.payload;
    cb({ type: p.type, paths: "paths" in p ? p.paths : undefined });
  });
}

// ---- pickers ---------------------------------------------------------------

const asList = (r: string | string[] | null): string[] => (r === null ? [] : Array.isArray(r) ? r : [r]);

export async function pickFiles(extensions: string[]): Promise<string[]> {
  if (!inTauri) return ["/home/demo/Pictures/demo.webp"];
  return asList(await open({ multiple: true, directory: false, title: "Choose images", filters: [{ name: "Images", extensions }] }));
}
export async function pickFolders(): Promise<string[]> {
  if (!inTauri) return ["/home/demo/Pictures"];
  return asList(await open({ multiple: true, directory: true, title: "Choose folders with images" }));
}
export async function pickOutputFolder(): Promise<string | null> {
  if (!inTauri) return "/home/demo/Converted";
  const r = await open({ multiple: false, directory: true, canCreateDirectories: true, title: "Choose where to save the converted images" });
  return asList(r)[0] ?? null;
}
