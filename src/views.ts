// Pure functions: state in, HTML out. Nothing here changes state.
// Interactions are wired by data-action / data-field attributes in main.ts.
import { FORMATS, conversionHints } from "./formats";
import { icons, logoMark } from "./icons";
import {
  convertibleCount, enabledSet, formatCounts, queueFormats, state, totalSize,
} from "./store";
import type { FormatId, Progress } from "./types";
import { AUTHOR, REPO_URL } from "./meta";
import { clamp, esc, fmtBytes, fmtDuration, plural, shortPath } from "./util";

/** True for the render in which something has just appeared, so its entrance animation plays once and not on every redraw. */
export const fresh = { settings: false, info: false, toast: false, scanning: false };

const ORDER: FormatId[] = ["webp", "png", "jpeg"];
const enabledOrdered = (): FormatId[] => ORDER.filter((f) => enabledSet().has(f));
const badge = (f: FormatId): string => `<span class="badge f-${f}">${FORMATS[f].label}</span>`;
const baseName = (p: string): string => p.split(/[\\/]/).filter(Boolean).pop() ?? p;

// ---- chrome ----------------------------------------------------------------

export function header(): string {
  const o = state.online.phase;
  const live = o === "connecting" || o === "downloading";
  return `
  <header class="topbar">
    <div class="brand">${logoMark(30)}<span class="brand-name">WebCleave</span></div>
    <div class="topbar-right">
      <button class="conn ${live ? "is-online" : ""}" data-action="open-settings" data-tab="online"
        data-tip="${live ? "WebCleave is connected to the internet right now because you asked it to." : "WebCleave works fully offline. It only connects when you press Check for updates."}">
        <span class="dot"></span>${live ? "Online" : "Offline"}
      </button>
      <button class="icon-btn" data-action="open-settings" data-tab="general" data-tip="Settings" aria-label="Settings">${icons.settings(20)}</button>
    </div>
  </header>`;
}

export function toastView(): string {
  return state.toast ? `<div class="toast ${fresh.toast ? "is-new" : ""}" role="status">${esc(state.toast.text)}</div>` : "";
}

export function scanningView(): string {
  return state.scanning
    ? `<div class="scrim scrim-light ${fresh.scanning ? "is-new" : ""}" role="status"><div class="busy"><span class="spinner"></span>Looking for images…</div></div>`
    : "";
}

// ---- home ------------------------------------------------------------------

export function home(): string {
  const tiles = enabledOrdered()
    .map((f) => {
      const info = FORMATS[f];
      return `
      <button class="format-tile f-${f}" data-action="info" data-format="${f}" data-tip="${esc(info.hover)}">
        <span class="tile-bar"></span>
        <span class="tile-name">${info.label}</span>
        <span class="tile-tag">${esc(info.tagline)}</span>
        <span class="tile-more">${icons.info(16)} What is ${info.label === "JPG" ? "JPG" : info.label}?</span>
      </button>`;
    })
    .join("");

  // Downloaded extra formats appear here too, and vanish when they are removed.
  const packTiles = state.installedPacks
    .map(
      (p) => `
      <div class="format-tile f-pack" tabindex="0" data-tip="${esc(p.description || p.name)}">
        <span class="tile-bar"></span>
        <span class="tile-name">${esc(p.name)}</span>
        <span class="tile-tag">${esc(p.description || "Extra format")}</span>
        <span class="tile-more">${fmtBytes(p.size_bytes)} installed</span>
      </div>`,
    )
    .join("");

  return `
  <section class="home">
    <div class="dropzone ${state.dragging ? "is-over" : ""}" data-action="pick-files">
      <div class="stamps" aria-hidden="true">
        <span class="stamp s1 f-webp">WebP</span><span class="stamp s2 f-png">PNG</span><span class="stamp s3 f-jpeg">JPG</span>
      </div>
      <h1>${state.dragging ? "Release to add them" : "Drop images or folders here"}</h1>
      <p class="lede">Works with WebP, PNG and JPG. Everything is converted on this computer and nothing is uploaded.</p>
      <div class="cta-row">
        <button class="btn btn-primary btn-lg" data-action="pick-files">${icons.images(20)} Choose images</button>
        <button class="btn btn-lg" data-action="pick-folders">${icons.folder(20)} Choose a folder</button>
      </div>
    </div>
    <div class="format-row" aria-label="Supported formats">${tiles}${packTiles}</div>
  </section>`;
}

// ---- queue -----------------------------------------------------------------

const MAX_ROWS = 300;

function fileRow(i: number): string {
  const f = state.files[i];
  const parts = f.rel.split(/[\\/]/);
  const name = parts.pop() ?? f.rel;
  const where = parts.length ? parts.join("/") : baseName(f.root);
  const same = f.format === state.settings.target;
  return `
  <li class="file ${same ? "is-skipped" : ""}">
    ${badge(f.format)}
    <span class="file-text"><span class="file-name">${esc(name)}</span><span class="file-where">${same ? `Already ${FORMATS[f.format].label}, will be skipped` : esc(where)}</span></span>
    <span class="file-size">${fmtBytes(f.size)}</span>
  </li>`;
}

export const qualityWord = (target: FormatId, q: number): string =>
  target === "webp" && q >= 100 ? "Lossless" : q >= 95 ? "Best quality, biggest files" : q >= 80 ? "Balanced" : q >= 60 ? "Smaller files" : "Smallest files, visible loss";

function optionsPanel(): string {
  const s = state.settings;
  const target = s.target;
  const n = convertibleCount();
  const sources = queueFormats();

  const targets = enabledOrdered()
    .map(
      (f) => `
    <div class="target f-${f} ${f === target ? "is-selected" : ""}">
      <button class="target-btn" role="radio" aria-checked="${f === target}" data-action="set-target" data-format="${f}" data-tip="${esc(FORMATS[f].hover)}">
        <span class="target-dot"></span>${FORMATS[f].label}
      </button>
      <button class="mini-info" data-action="info" data-format="${f}" aria-label="About ${FORMATS[f].label}" data-tip="About ${FORMATS[f].label}">${icons.info(16)}</button>
    </div>`,
    )
    .join("");

  const hints = conversionHints(sources, target)
    .map((h) => `<li class="hint ${h.tone}">${h.tone === "warn" ? icons.alert(16) : icons.info(16)}<span>${esc(h.text)}</span></li>`)
    .join("");

  const q = target === "jpeg" ? s.jpeg_quality : s.webp_quality;
  const quality =
    target === "png"
      ? ""
      : `<div class="opt">
      <div class="opt-label"><label for="q">Quality</label><span class="opt-value"><b id="q-out">${q}</b> <span id="q-word">${qualityWord(target, q)}</span></span></div>
      <input id="q" class="range" type="range" min="30" max="100" step="1" value="${q}" data-field="quality" data-live="q">
    </div>`;

  const PRESETS: [string, string][] = [["#ffffff", "White"], ["#000000", "Black"], ["#f2f2f2", "Light grey"], ["#808080", "Grey"]];
  const bgColor = s.background.toLowerCase();
  const isPreset = PRESETS.some(([c]) => c === bgColor);
  const bg =
    target === "jpeg" && (sources.has("webp") || sources.has("png"))
      ? `<div class="opt">
      <div class="opt-label"><span id="bg-label">Fill transparent areas with</span><span class="swatch-code" id="bg-code">${esc(bgColor)}</span></div>
      <div class="presets" role="group" aria-labelledby="bg-label">
        ${PRESETS.map(([c, name]) => `<button class="preset ${c === bgColor ? "is-on" : ""}" style="background:${c}" data-action="set-bg" data-color="${c}" aria-label="${name}" data-tip="${name}"></button>`).join("")}
        <label class="preset custom ${isPreset ? "" : "is-on"}" data-tip="Pick any colour" id="bg-custom"><input id="bg" type="color" value="${esc(bgColor)}" data-field="background" aria-label="Custom colour"><span>Custom</span></label>
      </div>
    </div>`
      : "";

  const mode = s.output_mode;
  const roots = new Set(state.files.map((f) => f.root)).size;
  const dest = state.destination
    ? `<p class="dest" title="${esc(state.destination)}">${icons.folder(16)}<span>Saving to <b>${esc(shortPath(state.destination, 3))}</b>${mode.kind !== "custom" && roots > 1 ? ` and ${plural(roots - 1, "other place")} beside the originals` : ""}</span></p>`
    : "";

  const choice = (value: string, title: string, desc: string, checked: boolean, extra = ""): string => `
    <label class="choice ${checked ? "is-checked" : ""}">
      <input type="radio" name="outmode" value="${value}" data-field="outmode" ${checked ? "checked" : ""}>
      <span class="choice-text"><span class="choice-title">${title}</span><span class="choice-desc">${desc}</span></span>${extra}
    </label>`;

  return `
  <aside class="panel options f-${target}" aria-label="Conversion options">
    <div class="opt-scroll" data-keep-scroll="options">
    <div class="opt-block">
      <h3>Convert to</h3>
      <div class="targets" role="radiogroup" aria-label="Output format">${targets}</div>
      ${hints ? `<ul class="hints">${hints}</ul>` : ""}
      ${quality}${bg}
    </div>
    <div class="opt-block">
      <h3>Save to</h3>
      <div class="choices" role="radiogroup">
        ${choice("new_folder", "A new folder next to the originals", "Your originals stay untouched.", mode.kind === "new_folder")}
        ${choice("same_folder", "The same folder as the originals", "Converted files sit right beside them.", mode.kind === "same_folder")}
        ${choice(
          "custom",
          mode.kind === "custom" ? "A folder I picked" : "Choose a folder…",
          mode.kind === "custom" ? esc(shortPath(mode.path, 3)) : "Pick an existing folder or create a new one.",
          mode.kind === "custom",
          mode.kind === "custom" ? `<button class="btn btn-sm" data-action="choose-output">Change</button>` : "",
        )}
      </div>
      ${dest}
    </div>
    </div>
    <div class="opt-foot">
      <button class="btn btn-convert f-${target}" data-action="convert" ${n === 0 ? "disabled" : ""}>
        Convert ${plural(n, "image")} to ${FORMATS[target].label}
      </button>
      ${n === 0 ? `<p class="muted center">Everything here is already ${FORMATS[target].label}. Pick another format.</p>` : ""}
    </div>
  </aside>`;
}

export function queue(): string {
  const counts = formatCounts();
  const breakdown = ORDER.filter((f) => counts.has(f))
    .map((f) => `${counts.get(f)!.toLocaleString()} ${FORMATS[f].label}`)
    .join(", ");
  const rows = Array.from({ length: Math.min(state.files.length, MAX_ROWS) }, (_, i) => fileRow(i)).join("");
  const more = state.files.length > MAX_ROWS ? `<li class="file more">and ${(state.files.length - MAX_ROWS).toLocaleString()} more</li>` : "";

  return `
  <section class="queue">
    <div class="panel list-panel">
      <div class="panel-head">
        <div>
          <h2>${plural(state.files.length, "image")} ready</h2>
          <p class="muted">${breakdown}. ${fmtBytes(totalSize())} in total.${state.ignored ? ` ${plural(state.ignored, "other file")} left out.` : ""}</p>
        </div>
        <div class="head-actions">
          <button class="btn btn-sm" data-action="pick-files">${icons.plus(16)} Images</button>
          <button class="btn btn-sm" data-action="pick-folders">${icons.plus(16)} Folder</button>
          <button class="btn btn-sm btn-ghost" data-action="clear">Clear</button>
        </div>
      </div>
      <ul class="file-list" data-keep-scroll="list">${rows}${more}</ul>
      <p class="drop-hint ${state.dragging ? "is-over" : ""}">${state.dragging ? "Release to add more images" : "Drop more images or folders anywhere to add them"}</p>
    </div>
    ${optionsPanel()}
  </section>`;
}

// ---- converting ------------------------------------------------------------

export function converting(): string {
  const p = state.progress;
  return `
  <section class="converting">
    <div class="progress-card f-${state.settings.target}">
      <div class="ring-wrap">
        <svg class="ring" viewBox="0 0 120 120" aria-hidden="true">
          <circle class="ring-track" cx="60" cy="60" r="52" pathLength="100"/>
          <circle class="ring-bar" id="ring-bar" cx="60" cy="60" r="52" pathLength="100" stroke-dasharray="100" stroke-dashoffset="100"/>
        </svg>
        <div class="ring-center"><span class="pct" id="pct">0%</span><span class="ring-sub" id="count">0 of ${p?.total ?? 0}</span></div>
      </div>
      <h2>Converting to ${FORMATS[state.settings.target].label}</h2>
      <p class="current" id="current">Getting ready…</p>
      <dl class="stats quad">
        <div><dt>Time left</dt><dd id="eta">Estimating…</dd></div>
        <div><dt>Speed</dt><dd id="speed">…</dd></div>
        <div><dt>Time so far</dt><dd id="elapsed">0 sec</dd></div>
        <div><dt>Size change</dt><dd id="delta">…</dd></div>
      </dl>
      <button class="btn" data-action="cancel">Stop</button>
    </div>
  </section>`;
}

/** Update the progress screen in place, so the ring animates smoothly instead of being rebuilt. */
export function paintProgress(p: Progress): void {
  const set = (id: string, text: string) => {
    const el = document.getElementById(id);
    if (el && el.textContent !== text) el.textContent = text;
  };
  const pct = p.total ? Math.floor((p.done / p.total) * 100) : 0;
  document.getElementById("ring-bar")?.setAttribute("stroke-dashoffset", String(100 - pct));
  set("pct", `${pct}%`);
  set("count", `${p.done.toLocaleString()} of ${p.total.toLocaleString()}`);
  set("current", p.current || "Getting ready…");
  set("eta", p.eta_ms === null ? (p.done >= p.total ? "Done" : "Estimating…") : fmtDuration(p.eta_ms));
  set("elapsed", fmtDuration(p.elapsed_ms));
  set("speed", p.elapsed_ms > 400 ? `${((p.done / p.elapsed_ms) * 1000).toFixed(1)} images/sec` : "…");
  set("delta", p.bytes_in ? sizeChange(p.bytes_in, p.bytes_out) : "…");
}

function sizeChange(before: number, after: number): string {
  const pct = Math.round(Math.abs(1 - after / before) * 100);
  if (pct === 0) return "About the same";
  return `${pct}% ${after < before ? "smaller" : "larger"}`;
}

// ---- done ------------------------------------------------------------------

export function done(): string {
  const d = state.done;
  if (!d) return "";
  const s = d.summary;
  const title = s.cancelled
    ? `Stopped after ${plural(s.converted, "image")}`
    : s.converted === 0 && s.failed > 0
      ? "Nothing could be converted"
      : `Converted ${plural(s.converted, "image")}`;
  const tone = s.failed > 0 || s.cancelled ? "warn" : "ok";
  const skipped = s.skipped_same_format + s.skipped_exists;

  const failures = s.failures.length
    ? `<details class="failures"><summary>${plural(s.failed, "file")} couldn't be converted</summary><ul>${s.failures
        .map((f) => `<li><b>${esc(baseName(f.path))}</b><span>${esc(f.message)}</span></li>`)
        .join("")}</ul>${s.failed > s.failures.length ? `<p class="muted">Showing the first ${s.failures.length}.</p>` : ""}</details>`
    : "";

  return `
  <section class="done">
    <div class="done-card">
      <div class="done-mark ${tone}">${tone === "ok" ? icons.check(30) : icons.alert(28)}</div>
      <h2>${title}</h2>
      ${d.output_dir && s.converted > 0 ? `<p class="muted" title="${esc(d.output_dir)}">Saved in ${esc(shortPath(d.output_dir, 3))}</p>` : ""}
      <dl class="stats">
        <div><dt>Time taken</dt><dd>${fmtDuration(s.elapsed_ms)}</dd></div>
        ${s.converted ? `<div><dt>Total size</dt><dd>${fmtBytes(s.bytes_in)} → ${fmtBytes(s.bytes_out)}</dd><dd class="sub">${sizeChange(s.bytes_in, s.bytes_out)}</dd></div>` : ""}
        ${skipped ? `<div><dt>Skipped</dt><dd>${skipped.toLocaleString()}</dd><dd class="sub">${s.skipped_same_format ? "same format" : "already existed"}</dd></div>` : ""}
        ${s.failed ? `<div><dt>Problems</dt><dd>${s.failed.toLocaleString()}</dd></div>` : ""}
      </dl>
      ${failures}
      <div class="cta-row">
        ${d.output_dir && s.converted > 0 ? `<button class="btn btn-primary btn-lg" data-action="open-output">${icons.folder(20)} Open folder</button>` : ""}
        <button class="btn btn-lg" data-action="convert-more">Convert more</button>
      </div>
    </div>
  </section>`;
}

// ---- info card -------------------------------------------------------------

export function infoModal(): string {
  const f = state.infoFormat;
  if (!f) return "";
  const i = FORMATS[f];
  return `
  <div class="scrim ${fresh.info ? "is-new" : ""}" data-action="close-info">
    <div class="modal info-card f-${f} ${fresh.info ? "is-new" : ""}" role="dialog" aria-modal="true" aria-labelledby="info-title" data-stop>
      <button class="icon-btn modal-close" data-action="close-info" aria-label="Close">${icons.close(20)}</button>
      <div class="info-head"><span class="info-chip">${i.ext}</span><h2 id="info-title">${i.label}</h2><p>${esc(i.tagline)}</p></div>
      <dl class="facts">${i.facts.map((x) => `<div><dt>${x.label}</dt><dd>${esc(x.value)}</dd></div>`).join("")}</dl>
      <div class="info-cols">
        <div><h3>Good at</h3><ul class="tick">${i.goodAt.map((x) => `<li>${icons.check(16)}<span>${esc(x)}</span></li>`).join("")}</ul></div>
        <div><h3>Watch out for</h3><ul class="tick warn">${i.watchOut.map((x) => `<li>${icons.alert(16)}<span>${esc(x)}</span></li>`).join("")}</ul></div>
      </div>
      <p class="use"><b>Best for:</b> ${esc(i.useFor)}</p>
      ${i.aside ? `<div class="aside"><h3>${esc(i.aside.title)}</h3><p>${esc(i.aside.body)}</p></div>` : ""}
    </div>
  </div>`;
}

// ---- settings --------------------------------------------------------------

const TABS: [string, string][] = [["general", "General"], ["formats", "Formats"], ["online", "Online"], ["uninstall", "Uninstall"], ["about", "About"]];

function settingsGeneral(): string {
  const s = state.settings;
  const seg = (name: string, value: string, label: string, checked: boolean) =>
    `<label><input type="radio" name="${name}" value="${value}" data-field="${name}" ${checked ? "checked" : ""}><span>${label}</span></label>`;
  return `
  <div class="set-group"><h3>Appearance</h3>
    <div class="seg" role="radiogroup" aria-label="Theme">
      ${seg("theme", "system", "Match my system", s.theme === "system")}${seg("theme", "light", "Light", s.theme === "light")}${seg("theme", "dark", "Dark", s.theme === "dark")}
    </div>
  </div>
  <div class="set-group"><h3>Default quality</h3>
    <div class="opt"><div class="opt-label"><label for="s-jq">JPG</label><span class="opt-value"><b id="s-jq-out">${s.jpeg_quality}</b> <span id="s-jq-word">${qualityWord("jpeg", s.jpeg_quality)}</span></span></div>
      <input id="s-jq" class="range" type="range" min="30" max="100" value="${s.jpeg_quality}" data-field="jpeg-quality" data-live="s-jq"></div>
    <div class="opt"><div class="opt-label"><label for="s-wq">WebP</label><span class="opt-value"><b id="s-wq-out">${s.webp_quality}</b> <span id="s-wq-word">${qualityWord("webp", s.webp_quality)}</span></span></div>
      <input id="s-wq" class="range" type="range" min="30" max="100" value="${s.webp_quality}" data-field="webp-quality" data-live="s-wq"></div>
  </div>
  <div class="set-group"><h3>Saving files</h3>
    <div class="row"><label for="s-coll">If a file with that name already exists</label>
      <select id="s-coll" data-field="collision">
        <option value="rename" ${s.collision === "rename" ? "selected" : ""}>Keep both</option>
        <option value="skip" ${s.collision === "skip" ? "selected" : ""}>Skip it</option>
        <option value="overwrite" ${s.collision === "overwrite" ? "selected" : ""}>Replace it</option>
      </select></div>
    <div class="row"><label for="s-folder">Name for new output folders</label>
      <input id="s-folder" type="text" value="${esc(s.folder_name)}" maxlength="40" data-field="folder-name" spellcheck="false"></div>
  </div>
  <div class="set-group"><h3>Performance</h3>
    <div class="row"><label for="s-threads">Images converted at once</label>
      <select id="s-threads" data-field="threads">
        ${[[0, "Automatic (recommended)"], [1, "One at a time"], [2, "2"], [4, "4"], [8, "8"]]
          .map(([v, l]) => `<option value="${v}" ${s.threads === v ? "selected" : ""}>${l}</option>`)
          .join("")}
      </select></div>
  </div>
  <button class="btn btn-sm btn-ghost" data-action="reset-settings">Restore defaults</button>`;
}

function sizeCard(): string {
  const z = state.appSize;
  if (!z) return "";
  return `
  <div class="size-card">
    <div><span class="muted">Installed size</span><b class="size-total">${fmtBytes(z.total_bytes)}</b></div>
    <dl>
      <div><dt>WebCleave with WebP, PNG and JPG</dt><dd>${fmtBytes(z.app_bytes)}</dd></div>
      <div><dt>Extra formats${state.installedPacks.length ? ` (${state.installedPacks.length})` : ""}</dt><dd>${fmtBytes(z.packs_bytes)}</dd></div>
    </dl>
  </div>
  ${z.debug ? `<p class="muted dev-note">This is a development build, which is much larger than the released app because it isn't optimised and carries debugging data.</p>` : ""}`;
}

function settingsFormats(): string {
  const on = enabledSet();
  const rows = ORDER.map((f) => {
    const info = FORMATS[f];
    const checked = on.has(f);
    return `<li class="row-item f-${f}">
      <span class="row-main"><b>${badge(f)} ${info.label}</b><span class="muted">${esc(info.tagline)}</span></span>
      <span class="row-side"><button class="mini-info" data-action="info" data-format="${f}" aria-label="About ${info.label}">${icons.info(16)}</button>
        <span class="built-in">Built in</span>
        <button class="switch" role="switch" aria-checked="${checked}" aria-label="${info.label} ${checked ? "on" : "off"}" data-action="toggle-format" data-format="${f}"><span></span></button></span></li>`;
  }).join("");
  const extras = state.installedPacks.length
    ? `<ul class="rows">${state.installedPacks
        .map(
          (p) => `<li class="row-item"><span class="row-main"><b>${esc(p.name)}</b><span class="muted">${esc(p.description)}</span></span>
        <span class="row-side"><span class="size">${fmtBytes(p.size_bytes)}</span><button class="btn btn-sm" data-action="remove-pack" data-id="${esc(p.id)}">Remove</button></span></li>`,
        )
        .join("")}</ul>`
    : `<div class="callout"><p>No extra formats yet. As they're added they'll be listed here, ready to download, and installed ones get a Remove button.</p></div>`;
  return `
  ${sizeCard()}
  <p class="muted lead">Switch off formats you never use to keep the app simple. They're built in, so switching one back on is instant and needs no download.</p>
  <ul class="rows">${rows}</ul>
  <h3 class="mt">Extra formats</h3>
  ${extras}`;
}

function settingsOnline(): string {
  const o = state.online;
  const url = state.appInfo?.update_source ?? REPO_URL;
  const local = !/^https?:\/\//i.test(url.trim());
  const intro = `
  <div class="status-card ${o.phase === "connecting" || o.phase === "downloading" ? "is-online" : ""}">
    <span class="status-icon">${icons.plug(26)}</span>
    <div><h3>${o.phase === "connecting" || o.phase === "downloading" ? "Connected to the internet" : "Offline"}</h3>
    <p>WebCleave converts everything on your computer and never needs a connection. It goes online only when you press a button on this page, and nothing about you or your images is sent.</p></div>
  </div>`;

  const advanced = "";

  switch (o.phase) {
    case "offline":
      return `${intro}
      <div class="set-group"><h3>What happens when you connect</h3>
        <ol class="plain">
          <li>${local ? `WebCleave reads <b>${esc(url)}</b> from this computer (test mode, no internet is used).` : `WebCleave asks <b>GitHub</b> (<code>github.com/Makai-Maetani/WebCleave</code>) for one small text file listing the latest version and extra formats.`}</li>
          <li>It compares that with the version on this computer.</li>
          <li>If there's an update, you'll see its size and choose whether to download it.</li>
        </ol>
        ${local ? "" : `<p class="muted">Like any website visit, the server can see your IP address.</p>`}
        <button class="btn btn-primary" data-action="connect">${icons.plug(18)} Connect and check for updates</button>
      </div>${advanced}`;
    case "connecting":
      return `${intro}<div class="set-group"><div class="busy"><span class="spinner"></span>Contacting GitHub…</div></div>${advanced}`;
    case "error":
      return `${intro}<div class="callout warn">${icons.alert(18)}<p>${esc(o.message)}</p></div>
        <button class="btn btn-primary" data-action="connect">Try again</button>${advanced}`;
    case "checked": {
      const r = o.report;
      const body = r.update_available
        ? `<div class="update-card"><div><h3>Version ${esc(r.latest_version)} is available</h3>
            <p class="muted">You have ${esc(r.current_version)}.${r.released ? ` Released ${esc(r.released)}.` : ""}</p>
            ${r.notes ? `<p>${esc(r.notes)}</p>` : ""}</div>
            ${
              r.asset
                ? `<button class="btn btn-primary" data-action="download-update">${icons.download(18)} Download ${fmtBytes(r.asset.size_bytes)}</button>`
                : `<p class="muted">There's no installer for this computer yet.</p>`
            }</div>`
        : `<div class="update-card ok"><div><h3>You're up to date</h3><p class="muted">WebCleave ${esc(r.current_version)} is the latest version.</p></div></div>`;
      return `${intro}${body}
        <button class="btn btn-sm btn-ghost" data-action="disconnect">Done</button>${advanced}`;
    }
    case "downloading": {
      const { downloaded, total } = o.progress;
      const pct = total ? clamp((downloaded / total) * 100, 0, 100) : 0;
      return `${intro}<div class="update-card col"><h3>Downloading version ${esc(o.report.latest_version)}</h3>
        <div class="bar"><span style="width:${pct.toFixed(1)}%"></span></div>
        <p class="muted">${fmtBytes(downloaded)} of ${fmtBytes(total)}</p>
        <button class="btn btn-sm" data-action="cancel-download">Cancel</button></div>`;
    }
    case "downloaded":
      return `${intro}<div class="update-card ok col"><h3>${icons.shield(20)} Downloaded and verified</h3>
        <p>The file's checksum matched, so it's exactly what was published. Open it to install version ${esc(o.report.latest_version)}.</p>
        <p class="muted" title="${esc(o.path)}">${esc(shortPath(o.path, 3))}</p>
        <div class="cta-row"><button class="btn btn-primary" data-action="reveal-download">${icons.folder(18)} Show in folder</button>
        <button class="btn btn-ghost" data-action="disconnect">Done</button></div></div>`;
  }
}

function settingsUninstall(): string {
  const i = state.installInfo;
  const u = state.uninstall;
  if (!i) return `<div class="busy"><span class="spinner"></span>Checking how WebCleave was installed…</div>`;

  if (i.kind === "portable") {
    return `<div class="callout"><p>This copy of WebCleave isn't installed (it's a portable or development build), so there's nothing to uninstall. To remove it, delete the file or folder you ran it from.</p></div>`;
  }

  const explain =
    i.kind === "deb"
      ? `WebCleave was installed from a <b>.deb</b> package (<code>${esc(i.package)}</code>). Uninstalling removes the program and its menu entry. Your system will ask for your password.`
      : i.kind === "app_image"
        ? `This is an <b>AppImage</b>, a single file at <code>${esc(i.path)}</code>. Uninstalling deletes that file.`
        : `WebCleave was installed with the Windows installer. This opens the Windows uninstaller and closes WebCleave. The uninstaller asks whether to delete your settings.`;

  const dataBytes = state.appSize?.packs_bytes ?? 0;
  const locked = u.stage !== "idle";
  const checkbox =
    i.kind === "windows_installer"
      ? ""
      : `<label class="check"><input type="checkbox" data-field="delete-data" ${u.deleteData ? "checked" : ""} ${locked ? "disabled" : ""}>
         <span>Also delete my settings${dataBytes ? ` and downloaded formats (${fmtBytes(dataBytes)})` : ""}</span></label>`;

  const control =
    u.stage === "idle"
      ? `<button class="btn btn-danger-outline" data-action="uninstall-ask">${icons.trash(18)} Uninstall WebCleave…</button>`
      : u.stage === "confirm"
        ? `<div class="confirm"><p><b>Uninstall WebCleave?</b> ${i.kind !== "windows_installer" && u.deleteData ? "Your settings and downloaded formats will be deleted too." : i.kind === "windows_installer" ? "WebCleave will close." : "Your settings will be kept."}</p>
           <div class="cta-row"><button class="btn btn-danger" data-action="uninstall-go">Yes, uninstall</button><button class="btn" data-action="uninstall-cancel">Cancel</button></div></div>`
        : `<div class="busy"><span class="spinner"></span>${i.kind === "deb" ? "Uninstalling… waiting for your password." : "Uninstalling…"}</div>`;

  const libraries =
    i.kind === "deb"
      ? `<div class="set-group"><h3>What about the libraries?</h3>
        <p class="muted">WebCleave uses system libraries (the web engine and window toolkit) that other programs share. Uninstalling it leaves them alone, because removing them blindly could break other apps. Your system keeps track of which ones nothing needs any more. After uninstalling, you can clean those up with:</p>
        <div class="code-row"><code>sudo apt autoremove</code><button class="btn btn-sm" data-action="copy-text" data-text="sudo apt autoremove">Copy</button></div>
        <p class="muted">Read the list it shows before you confirm.</p></div>`
      : i.kind === "app_image"
        ? `<p class="muted">An AppImage carries its own libraries, so nothing else is left behind.</p>`
        : "";

  return `
  <div class="set-group"><h3>Uninstall</h3><p class="muted">${explain}</p>${checkbox}${control}</div>
  ${libraries}`;
}

function settingsAbout(): string {
  const a = state.appInfo;
  return `
  <div class="about">${logoMark(64)}
    <h3>WebCleave ${a ? esc(a.version) : ""}</h3>
    <p class="muted">${a ? `${esc(a.os)} ${esc(a.arch)}` : ""}</p>
    <p>A small, offline image converter. WebP, PNG and JPG, in bulk, with nothing uploaded anywhere.</p>
    <p>Created by <b>${AUTHOR}</b></p>
    <button class="btn btn-sm" data-action="open-link" data-url="${REPO_URL}">${icons.arrow(16)} View on GitHub</button>
    ${state.appSize ? `<p class="muted">Installed size: <b>${fmtBytes(state.appSize.total_bytes)}</b></p>` : ""}
    <p class="muted">Built with Rust and Tauri. Conversion uses the <code>image</code> crate and Google's libwebp. Open source under the MIT licence.</p>
  </div>`;
}

export function settingsModal(): string {
  if (!state.settingsOpen) return "";
  const tab = state.settingsTab;
  const body = { general: settingsGeneral, formats: settingsFormats, online: settingsOnline, uninstall: settingsUninstall, about: settingsAbout }[tab]();
  return `
  <div class="scrim ${fresh.settings ? "is-new" : ""}" data-action="close-settings">
    <div class="modal settings ${fresh.settings ? "is-new" : ""}" role="dialog" aria-modal="true" aria-label="Settings" data-stop>
      <nav class="set-nav" aria-label="Settings sections">
        <h2>Settings</h2>
        ${TABS.map(([id, label]) => `<button class="set-tab ${id === tab ? "is-active" : ""}" data-action="settings-tab" data-tab="${id}" ${id === tab ? 'aria-current="page"' : ""}>${label}${id === "online" && (state.online.phase === "connecting" || state.online.phase === "downloading") ? '<span class="dot live"></span>' : ""}</button>`).join("")}
      </nav>
      <div class="set-body" data-keep-scroll="settings">${body}</div>
      <button class="icon-btn modal-close" data-action="close-settings" aria-label="Close settings">${icons.close(20)}</button>
    </div>
  </div>`;
}
