// Everything the person can do. Views only describe what is on screen;
// this file changes state and talks to the backend.
import * as api from "./api";
import { acceptedExtensions, convertibleCount, defaultSettings, enabledSet, set, state } from "./store";
import type { FormatId, PlanRequest, Settings, SettingsTab, UpdateAsset } from "./types";

// ---- small helpers ---------------------------------------------------------

let toastTimer: number | undefined;
export function toast(text: string): void {
  const id = Date.now();
  set({ toast: { text, id } });
  window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => state.toast?.id === id && set({ toast: null }), 5200);
}
const fail = (e: unknown): void => toast(typeof e === "string" ? e : e instanceof Error ? e.message : "Something went wrong.");

export function planRequest(): PlanRequest {
  const s = state.settings;
  return { target: s.target, mode: s.output_mode, folder_name: s.folder_name, collision: s.collision };
}

export function applyTheme(): void {
  const t = state.settings.theme;
  if (t === "system") document.documentElement.removeAttribute("data-theme");
  else document.documentElement.setAttribute("data-theme", t);
}

let saveTimer: number | undefined;
/**
 * Change settings and save them shortly after.
 *
 * `silent` means "the control the person just used already shows the new value, so
 * don't redraw the screen". That keeps pop-ups steady while you adjust them and, just
 * as important, stops a colour picker from being destroyed while it is still open.
 */
export function updateSettings(patch: Partial<Settings>, opts: { silent?: boolean } = {}): void {
  const settings = { ...state.settings, ...patch };
  if (opts.silent) state.settings = settings;
  else set({ settings });
  applyTheme();
  window.clearTimeout(saveTimer);
  saveTimer = window.setTimeout(() => api.saveSettings(state.settings).catch(fail), 250);
  if (!opts.silent) void refreshDestination();
}

export async function refreshDestination(): Promise<void> {
  const first = state.files[0];
  let destination: string | null = null;
  if (first) {
    try {
      destination = await api.previewDestination(first, planRequest());
    } catch {
      destination = null;
    }
  }
  if (destination !== state.destination) set({ destination });
}

/** Installed size and any downloaded formats. Cheap, so refreshed whenever it might have changed. */
export async function refreshExtras(): Promise<void> {
  try {
    const [installedPacks, appSize] = await Promise.all([api.installedPacks(), api.appSize()]);
    set({ installedPacks, appSize });
  } catch {
    /* the numbers are informational */
  }
}

export async function loadInstallInfo(): Promise<void> {
  try {
    set({ installInfo: await api.installInfo() });
  } catch {
    set({ installInfo: { kind: "portable" } });
  }
}

export const askUninstall = (): void => set({ uninstall: { ...state.uninstall, stage: "confirm" } });
export const cancelUninstall = (): void => set({ uninstall: { ...state.uninstall, stage: "idle" } });

/** On success the app quits itself, so this only returns when something went wrong. */
export async function runUninstall(): Promise<void> {
  set({ uninstall: { ...state.uninstall, stage: "working" } });
  try {
    await api.uninstallApp(state.uninstall.deleteData);
  } catch (e) {
    fail(e);
  }
  set({ uninstall: { ...state.uninstall, stage: "idle" } });
}

export async function copyText(text: string): Promise<void> {
  try {
    await navigator.clipboard.writeText(text);
    toast("Copied. Paste it into a terminal.");
  } catch {
    toast(`Copy failed. Run: ${text}`);
  }
}

export async function removePack(id: string): Promise<void> {
  try {
    await api.removePack(id);
    toast("Format removed.");
  } catch (e) {
    fail(e);
  }
  await refreshExtras();
}

// ---- adding images ---------------------------------------------------------

export async function addPaths(paths: string[]): Promise<void> {
  if (!paths.length || state.screen === "converting") return;
  set({ scanning: true });
  try {
    const result = await api.scanPaths(paths, state.settings.enabled_formats);
    const known = new Set(state.files.map((f) => f.path));
    const fresh = result.files.filter((f) => !known.has(f.path));
    const files = [...state.files, ...fresh];
    if (!files.length) {
      toast("No WebP, PNG or JPG images found there.");
      return set({ scanning: false });
    }
    set({
      files,
      ignored: state.ignored + result.ignored,
      scanning: false,
      screen: "queue",
      done: null,
      progress: null,
    });
    // If everything is already in the chosen format, switch to something useful.
    if (convertibleCount() === 0) {
      const other = state.settings.enabled_formats.find((f) => f !== files[0].format);
      if (other) updateSettings({ target: other });
    }
    if (!fresh.length) toast("Those images were already in the list.");
    void refreshDestination();
  } catch (e) {
    set({ scanning: false });
    fail(e);
  }
}

export const chooseFiles = async (): Promise<void> => addPaths(await api.pickFiles(acceptedExtensions()));
export const chooseFolders = async (): Promise<void> => addPaths(await api.pickFolders());

export function clearFiles(): void {
  set({ files: [], ignored: 0, screen: "home", destination: null, done: null, progress: null });
}

// ---- options ---------------------------------------------------------------

export const setTarget = (target: FormatId): void => updateSettings({ target });

export function setOutputKind(kind: "new_folder" | "same_folder" | "custom"): void {
  if (kind === "custom") {
    const current = state.settings.output_mode;
    if (current.kind === "custom") return;
    void chooseOutputFolder();
  } else {
    updateSettings({ output_mode: { kind } });
  }
}

export async function chooseOutputFolder(): Promise<void> {
  try {
    const path = await api.pickOutputFolder();
    if (path) updateSettings({ output_mode: { kind: "custom", path } });
    else set({}); // cancelled: redraw so the radio button snaps back
  } catch (e) {
    fail(e);
  }
}

export function toggleFormat(format: FormatId): void {
  const on = enabledSet();
  if (on.has(format)) {
    if (on.size <= 2) return toast("Keep at least two formats switched on, or there would be nothing to convert between.");
    on.delete(format);
  } else {
    on.add(format);
  }
  const enabled = (["webp", "png", "jpeg"] as FormatId[]).filter((f) => on.has(f));
  const target = on.has(state.settings.target) ? state.settings.target : enabled[0];
  const files = state.files.filter((f) => on.has(f.format));
  updateSettings({ enabled_formats: enabled, target });
  set({ files, screen: files.length ? state.screen : "home" });
}

// ---- converting ------------------------------------------------------------

export async function startConversion(): Promise<void> {
  if (!convertibleCount()) return;
  const s = state.settings;
  set({
    screen: "converting",
    done: null,
    progress: { done: 0, total: state.files.length, converted: 0, skipped: 0, failed: 0, bytes_in: 0, bytes_out: 0, elapsed_ms: 0, eta_ms: null, current: "" },
  });
  try {
    await api.startConversion({
      files: state.files,
      plan: planRequest(),
      jpeg_quality: s.jpeg_quality,
      webp_quality: s.webp_quality,
      background: s.background,
      threads: s.threads,
    });
  } catch (e) {
    set({ screen: "queue" });
    fail(e);
  }
}

export const cancelConversion = (): void => void api.cancelConversion();

export function convertMore(): void {
  set({ files: [], ignored: 0, screen: "home", done: null, progress: null, destination: null });
}

export async function openOutput(): Promise<void> {
  const dir = state.done?.output_dir;
  if (!dir) return;
  try {
    await api.openFolder(dir);
  } catch (e) {
    fail(e);
  }
}

// ---- panels ----------------------------------------------------------------

export function openSettings(tab: SettingsTab = "general"): void {
  set({ settingsOpen: true, settingsTab: tab });
  void refreshExtras();
  void loadInstallInfo();
}
export function closeSettings(): void {
  set({ settingsOpen: false });
  void refreshDestination(); // folder name may have changed behind the pop-up
}
export const openInfo = (format: FormatId): void => set({ infoFormat: format });
export const closeInfo = (): void => set({ infoFormat: null });

export function resetSettings(): void {
  updateSettings({ ...defaultSettings });
}

// ---- online (only ever started by a button) --------------------------------

export async function connect(): Promise<void> {
  set({ online: { phase: "connecting" } });
  try {
    set({ online: { phase: "checked", report: await api.checkForUpdates() } });
  } catch (e) {
    set({ online: { phase: "error", message: typeof e === "string" ? e : "Couldn't check for updates." } });
  }
}

export function disconnect(): void {
  set({ online: { phase: "offline" } });
}

export async function downloadUpdate(asset: UpdateAsset): Promise<void> {
  const o = state.online;
  if (o.phase !== "checked") return;
  set({ online: { phase: "downloading", report: o.report, progress: { downloaded: 0, total: asset.size_bytes } } });
  try {
    const path = await api.downloadUpdate(asset);
    set({ online: { phase: "downloaded", report: o.report, path } });
  } catch (e) {
    const message = typeof e === "string" ? e : "The download failed.";
    set({ online: message.includes("cancelled") ? { phase: "checked", report: o.report } : { phase: "error", message } });
  }
}

export const cancelDownload = (): void => void api.cancelDownload();

export async function revealDownload(): Promise<void> {
  const o = state.online;
  if (o.phase !== "downloaded") return;
  try {
    await api.openFolder(o.path);
  } catch (e) {
    fail(e);
  }
}
