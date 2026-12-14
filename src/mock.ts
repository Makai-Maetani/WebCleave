// A stand-in backend so the UI can be developed in a plain browser (`npm run dev`
// and open http://localhost:1420). Inside the real app none of this runs.
import { defaultSettings } from "./store";
import type {
  AppInfo, AppSize, DonePayload, InstallInfo, InstalledPack, DownloadProgress, FormatId, Progress, ScanResult, Settings, SourceFile, UpdateReport,
} from "./types";

type Handler<T> = (payload: T) => void;
const bus = new Map<string, Set<Handler<never>>>();
export function on<T>(name: string, fn: Handler<T>): () => void {
  const set = bus.get(name) ?? new Set();
  set.add(fn as Handler<never>);
  bus.set(name, set);
  return () => set.delete(fn as Handler<never>);
}
const emit = <T>(name: string, payload: T) => bus.get(name)?.forEach((fn) => (fn as Handler<T>)(payload));
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

export const appInfo = async (): Promise<AppInfo> => ({ version: "1.0.1", os: "browser", arch: "demo", update_source: "demo" });
export const installedPacks = async (): Promise<InstalledPack[]> => [];
export const appSize = async (): Promise<AppSize> => ({ app_bytes: 8_700_000, packs_bytes: 0, total_bytes: 8_700_000, debug: false });
export const installInfo = async (): Promise<InstallInfo> => ({ kind: "deb", package: "web-cleave" });
export const uninstallApp = async (): Promise<void> => {
  await wait(1200);
  throw "Uninstalling is disabled in the browser preview.";
};
export const removePack = async (): Promise<void> => {};

export const loadSettings = async (): Promise<Settings> => {
  try {
    return { ...defaultSettings, ...JSON.parse(localStorage.getItem("webcleave-mock-settings") ?? "{}") };
  } catch {
    return defaultSettings;
  }
};
export const saveSettings = async (s: Settings): Promise<void> => localStorage.setItem("webcleave-mock-settings", JSON.stringify(s));

const demoFiles = (): SourceFile[] => {
  const kinds: FormatId[] = ["webp", "webp", "webp", "png", "webp", "jpeg"];
  return Array.from({ length: 36 }, (_, i) => {
    const format = kinds[i % kinds.length];
    const ext = format === "jpeg" ? "jpg" : format;
    const rel = `${["holiday", "screenshots", "memes"][i % 3]}/IMG_${String(1000 + i)}.${ext}`;
    return { path: `/home/demo/Pictures/${rel}`, root: "/home/demo/Pictures", rel, from_folder: true, format, size: 80_000 + ((i * 97_331) % 2_400_000) };
  });
};
export const scanPaths = async (): Promise<ScanResult> => {
  await wait(350);
  return { files: demoFiles(), ignored: 2 };
};
export const previewDestination = async (): Promise<string | null> => "/home/demo/Pictures - converted";

let cancelled = false;
export const startConversion = async (total: number, target: FormatId): Promise<void> => {
  cancelled = false;
  const started = performance.now();
  let done = 0;
  let bytesIn = 0;
  let bytesOut = 0;
  const tick = () => {
    if (cancelled) {
      emit<DonePayload>("convert-done", { summary: summary(true), output_dir: "/home/demo/Pictures - converted" });
      return;
    }
    done += 1;
    bytesIn += 900_000;
    bytesOut += target === "png" ? 1_300_000 : 640_000;
    const elapsed = performance.now() - started;
    const p: Progress = {
      done, total, converted: done, skipped: 0, failed: 0, bytes_in: bytesIn, bytes_out: bytesOut,
      elapsed_ms: elapsed, eta_ms: done >= 3 ? (elapsed / done) * (total - done) : null, current: `IMG_${1000 + done}.webp`,
    };
    emit("convert-progress", p);
    if (done >= total) emit<DonePayload>("convert-done", { summary: summary(false), output_dir: "/home/demo/Pictures - converted" });
    else setTimeout(tick, 140);
  };
  const summary = (c: boolean) => ({
    total, converted: done, skipped_same_format: 0, skipped_exists: 0, failed: 0, cancelled: c,
    bytes_in: bytesIn, bytes_out: bytesOut, elapsed_ms: performance.now() - started, failures: [],
  });
  setTimeout(tick, 200);
};
export const cancelConversion = (): void => {
  cancelled = true;
};

export const checkForUpdates = async (): Promise<UpdateReport> => {
  await wait(900);
  return {
    current_version: "1.0.1", latest_version: "1.0.2", update_available: true, released: "2026-12-20",
    notes: "Faster folder scanning and a dark theme refresh.",
    asset: { url: "demo", size_bytes: 6_291_456, sha256: "0".repeat(64), file_name: "WebCleave-1.1.0-setup.exe" },
    packs: [],
  };
};
export const downloadUpdate = async (size: number): Promise<string> => {
  for (let i = 1; i <= 20; i++) {
    await wait(120);
    emit<DownloadProgress>("download-progress", { downloaded: (size * i) / 20, total: size });
  }
  return "/home/demo/Downloads/WebCleave-1.1.0-setup.exe";
};
