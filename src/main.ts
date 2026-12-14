import "./styles/base.css";
import "./styles/components.css";
import * as a from "./actions";
import * as api from "./api";
import { set, state, subscribe } from "./store";
import { initTooltips } from "./tooltip";
import type { FormatId, SettingsTab } from "./types";
import * as v from "./views";

const root = document.getElementById("app")!;
let lastScreen = "";
let prev = { settings: false, info: false, toastId: 0, scanning: false };

/** Reflect a colour choice in the swatch label and chips without redrawing (a redraw would close the colour picker). */
function syncBackground(color: string): void {
  const c = color.toLowerCase();
  const code = document.getElementById("bg-code");
  if (code) code.textContent = c;
  let preset = false;
  document.querySelectorAll<HTMLElement>(".preset[data-color]").forEach((b) => {
    const on = b.dataset.color === c;
    b.classList.toggle("is-on", on);
    preset ||= on;
  });
  document.getElementById("bg-custom")?.classList.toggle("is-on", !preset);
}

// ---- rendering -------------------------------------------------------------

function screenHtml(): string {
  switch (state.screen) {
    case "home": return v.home();
    case "queue": return v.queue();
    case "converting": return v.converting();
    case "done": return v.done();
  }
}

function render(): void {
  // Remember scroll positions, redraw, put them back: the file list should not jump.
  const scroll = new Map<string, number>();
  root.querySelectorAll<HTMLElement>("[data-keep-scroll]").forEach((el) => scroll.set(el.dataset.keepScroll!, el.scrollTop));
  const focused = document.activeElement as HTMLElement | null;
  const focusKey = focused?.id || null;

  const changed = state.screen !== lastScreen;
  lastScreen = state.screen;
  // Entrance animations play when something first appears, not on every redraw.
  v.fresh.settings = state.settingsOpen && !prev.settings;
  v.fresh.info = !!state.infoFormat && !prev.info;
  v.fresh.toast = !!state.toast && state.toast.id !== prev.toastId;
  v.fresh.scanning = state.scanning && !prev.scanning;
  prev = { settings: state.settingsOpen, info: !!state.infoFormat, toastId: state.toast?.id ?? 0, scanning: state.scanning };
  root.innerHTML = `
    <div class="app">
      ${v.header()}
      <main class="stage ${changed ? "enter" : ""}">${screenHtml()}</main>
    </div>
    ${v.settingsModal()}${v.infoModal()}${v.scanningView()}${v.toastView()}`;

  root.querySelectorAll<HTMLElement>("[data-keep-scroll]").forEach((el) => (el.scrollTop = scroll.get(el.dataset.keepScroll!) ?? 0));
  if (focusKey) document.getElementById(focusKey)?.focus({ preventScroll: true });
  if (state.screen === "converting" && state.progress) v.paintProgress(state.progress);
}

// ---- clicks ----------------------------------------------------------------

const actions: Record<string, (el: HTMLElement, e: Event) => void> = {
  "pick-files": () => void a.chooseFiles(),
  "pick-folders": () => void a.chooseFolders(),
  clear: a.clearFiles,
  "set-target": (el) => a.setTarget(el.dataset.format as FormatId),
  info: (el) => a.openInfo(el.dataset.format as FormatId),
  "close-info": a.closeInfo,
  "open-settings": (el) => a.openSettings((el.dataset.tab as SettingsTab) ?? "general"),
  "close-settings": a.closeSettings,
  "settings-tab": (el) => set({ settingsTab: el.dataset.tab as SettingsTab }),
  "choose-output": () => void a.chooseOutputFolder(),
  convert: () => void a.startConversion(),
  cancel: a.cancelConversion,
  "open-output": () => void a.openOutput(),
  "convert-more": a.convertMore,
  "toggle-format": (el) => a.toggleFormat(el.dataset.format as FormatId),
  "reset-settings": a.resetSettings,
  connect: () => void a.connect(),
  disconnect: a.disconnect,
  "download-update": () => {
    const o = state.online;
    if (o.phase === "checked" && o.report.asset) void a.downloadUpdate(o.report.asset);
  },
  "cancel-download": a.cancelDownload,
  "reveal-download": () => void a.revealDownload(),
  "open-link": (el) => void api.openLink(el.dataset.url!),
  "uninstall-ask": a.askUninstall,
  "uninstall-cancel": a.cancelUninstall,
  "uninstall-go": () => void a.runUninstall(),
  "copy-text": (el) => void a.copyText(el.dataset.text!),
  "remove-pack": (el) => void a.removePack(el.dataset.id!),
  "set-bg": (el) => {
    const color = el.dataset.color!;
    a.updateSettings({ background: color }, { silent: true });
    const input = document.getElementById("bg") as HTMLInputElement | null;
    if (input) input.value = color;
    syncBackground(color);
  },
};

root.addEventListener("click", (e) => {
  const target = e.target as HTMLElement;
  // Clicks inside a modal must not reach the backdrop's close action.
  const el = target.closest<HTMLElement>("[data-action]");
  if (!el) return;
  const inModal = target.closest("[data-stop]");
  if (inModal && el.classList.contains("scrim")) return;
  actions[el.dataset.action!]?.(el, e);
});

// ---- form controls ---------------------------------------------------------

type Field = (el: HTMLInputElement | HTMLSelectElement) => void;
// Controls that already show their new value are saved "silently": no redraw, so pop-ups
// stay steady and the colour picker is not destroyed while it is open.
const quiet = { silent: true };
const fields: Record<string, Field> = {
  quality: (el) => a.updateSettings(state.settings.target === "jpeg" ? { jpeg_quality: +el.value } : { webp_quality: +el.value }, quiet),
  "jpeg-quality": (el) => a.updateSettings({ jpeg_quality: +el.value }, quiet),
  "webp-quality": (el) => a.updateSettings({ webp_quality: +el.value }, quiet),
  background: (el) => {
    a.updateSettings({ background: el.value }, quiet);
    syncBackground(el.value);
  },
  outmode: (el) => a.setOutputKind(el.value as "new_folder" | "same_folder" | "custom"),
  theme: (el) => a.updateSettings({ theme: el.value as "system" | "light" | "dark" }, quiet),
  collision: (el) => a.updateSettings({ collision: el.value as "rename" | "skip" | "overwrite" }, quiet),
  "folder-name": (el) => a.updateSettings({ folder_name: el.value.trim() || "converted" }, quiet),
  threads: (el) => a.updateSettings({ threads: +el.value }, quiet),
  "delete-data": (el) => {
    state.uninstall = { ...state.uninstall, deleteData: (el as HTMLInputElement).checked };
  },
};

root.addEventListener("change", (e) => {
  const el = e.target as HTMLInputElement | HTMLSelectElement;
  const field = el.dataset?.field;
  if (field) fields[field]?.(el);
});

// Sliders: update the number while dragging, commit on release.
root.addEventListener("input", (e) => {
  const el = e.target as HTMLInputElement;
  if (el.dataset?.field === "background") return fields.background(el); // live while dragging in the picker
  const live = el.dataset?.live;
  if (!live) return;
  const out = document.getElementById(`${live}-out`);
  const word = document.getElementById(`${live}-word`);
  if (out) out.textContent = el.value;
  if (word) {
    const target = live === "s-wq" ? "webp" : live === "s-jq" ? "jpeg" : state.settings.target;
    word.textContent = v.qualityWord(target, +el.value);
  }
});

document.addEventListener("keydown", (e) => {
  if (e.key !== "Escape") return;
  if (state.infoFormat) a.closeInfo();
  else if (state.settingsOpen) a.closeSettings();
});

// ---- boot ------------------------------------------------------------------

async function boot(): Promise<void> {
  subscribe(render);
  initTooltips();

  try {
    const [settings, info] = await Promise.all([api.loadSettings(), api.appInfo()]);
    set({ settings: { ...state.settings, ...settings }, appInfo: info });
  } catch {
    /* defaults are fine */
  }
  a.applyTheme();
  render();
  void a.refreshExtras();

  void api.launchPaths().then((paths) => { if (paths.length) void a.addPaths(paths); });

  await api.onProgress((p) => {
    state.progress = p; // no re-render: paint the numbers in place
    v.paintProgress(p);
  });
  await api.onDone((d) => set({ done: d, screen: "done", progress: null }));
  await api.onDownloadProgress((progress) => {
    const o = state.online;
    if (o.phase === "downloading") set({ online: { ...o, progress } });
  });
  await api.onDragDrop((e) => {
    if (state.screen === "converting" || state.settingsOpen) return;
    if (e.type === "enter" || e.type === "over") {
      if (!state.dragging) set({ dragging: true });
    } else if (e.type === "leave") {
      set({ dragging: false });
    } else if (e.type === "drop") {
      set({ dragging: false });
      void a.addPaths(e.paths ?? []);
    }
  });
}

void boot();
