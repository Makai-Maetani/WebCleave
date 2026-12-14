import type {
  AppInfo, AppSize, DonePayload, FormatId, InstallInfo, InstalledPack, OnlineState, Progress, Screen, Settings, SettingsTab, SourceFile,
} from "./types";

export const defaultSettings: Settings = {
  target: "jpeg",
  jpeg_quality: 90,
  webp_quality: 90,
  background: "#ffffff",
  output_mode: { kind: "new_folder" },
  folder_name: "converted",
  collision: "rename",
  theme: "system",
  enabled_formats: ["jpeg", "png", "webp"],
  threads: 0,
};

export interface State {
  screen: Screen;
  settings: Settings;
  files: SourceFile[];
  ignored: number;
  scanning: boolean;
  destination: string | null;
  progress: Progress | null;
  done: DonePayload | null;
  dragging: boolean;
  settingsOpen: boolean;
  settingsTab: SettingsTab;
  infoFormat: FormatId | null;
  online: OnlineState;
  appInfo: AppInfo | null;
  installedPacks: InstalledPack[];
  appSize: AppSize | null;
  installInfo: InstallInfo | null;
  uninstall: { stage: "idle" | "confirm" | "working"; deleteData: boolean };
  toast: { text: string; id: number } | null;
}

export const state: State = {
  screen: "home",
  settings: structuredClone(defaultSettings),
  files: [],
  ignored: 0,
  scanning: false,
  destination: null,
  progress: null,
  done: null,
  dragging: false,
  settingsOpen: false,
  settingsTab: "general",
  infoFormat: null,
  online: { phase: "offline" },
  appInfo: null,
  installedPacks: [],
  appSize: null,
  installInfo: null,
  uninstall: { stage: "idle", deleteData: false },
  toast: null,
};

type Listener = () => void;
const listeners = new Set<Listener>();
let queued = false;

export const subscribe = (fn: Listener): void => {
  listeners.add(fn);
};

/** Merge a change into the state. Several calls in the same tick render once. */
export function set(patch: Partial<State>): void {
  Object.assign(state, patch);
  if (queued) return;
  queued = true;
  queueMicrotask(() => {
    queued = false;
    listeners.forEach((l) => l());
  });
}

// ---- derived values --------------------------------------------------------

export const enabledSet = (): Set<FormatId> => new Set(state.settings.enabled_formats);

export const queueFormats = (): Set<FormatId> => new Set(state.files.map((f) => f.format));

export const convertibleCount = (): number => state.files.filter((f) => f.format !== state.settings.target).length;

export const totalSize = (): number => state.files.reduce((n, f) => n + f.size, 0);

export function formatCounts(): Map<FormatId, number> {
  const counts = new Map<FormatId, number>();
  for (const f of state.files) counts.set(f.format, (counts.get(f.format) ?? 0) + 1);
  return counts;
}

export const acceptedExtensions = (): string[] => {
  const map: Record<FormatId, string[]> = { jpeg: ["jpg", "jpeg", "jpe", "jfif"], png: ["png"], webp: ["webp"] };
  return state.settings.enabled_formats.flatMap((f) => map[f]);
};
