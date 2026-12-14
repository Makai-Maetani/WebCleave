import type { FormatId } from "./types";

/** Everything the app says about a format lives here, so copy is easy to improve. */
export interface FormatInfo {
  id: FormatId;
  label: string;
  ext: string;
  tagline: string;
  /** One sentence for hover tooltips. */
  hover: string;
  facts: { label: string; value: string }[];
  goodAt: string[];
  watchOut: string[];
  useFor: string;
  /** Optional extra section, used to explain why WebP is both loved and disliked. */
  aside?: { title: string; body: string };
}

export const FORMATS: Record<FormatId, FormatInfo> = {
  webp: {
    id: "webp",
    label: "WebP",
    ext: ".webp",
    tagline: "Smaller files for the web, made by Google.",
    hover: "Google's modern image format. Usually 25–35% smaller than JPG at similar quality, but plenty of apps still can't open it.",
    facts: [
      { label: "Made by", value: "Google, 2010" },
      { label: "Compression", value: "Lossy and lossless" },
      { label: "Transparency", value: "Yes" },
      { label: "Animation", value: "Yes" },
    ],
    goodAt: [
      "Files are typically 25–35% smaller than JPG at similar visual quality (Google's own measurements).",
      "Supports transparency even when compressed with loss, which JPG can't do.",
      "Can hold animations, like a GIF but far smaller.",
      "Every current web browser can show it.",
    ],
    watchOut: [
      "Many image editors, older programs and upload forms don't accept it.",
      "Print shops and some document tools may reject it.",
      "Images are limited to 16,383 pixels in width and height.",
    ],
    useFor: "Websites and apps where loading speed matters.",
    aside: {
      title: "Why WebP gets a bad reputation",
      body:
        "WebP is a genuinely good format, but it often arrives uninvited: saving a picture from a website frequently gives you a .webp file that your editor, your chat app or a job-application form refuses. The format isn't the problem. The mismatch is, and that's what WebCleave is for.",
    },
  },
  png: {
    id: "png",
    label: "PNG",
    ext: ".png",
    tagline: "Lossless and sharp, with real transparency.",
    hover: "Keeps every pixel exactly as it was and supports transparency. Great for graphics and screenshots, heavy for photos.",
    facts: [
      { label: "Made by", value: "PNG Development Group, 1996" },
      { label: "Compression", value: "Lossless" },
      { label: "Transparency", value: "Yes, with smooth edges" },
      { label: "Animation", value: "Not in standard PNG" },
    ],
    goodAt: [
      "Lossless: saving it again never makes it look worse.",
      "Full transparency with smooth, soft edges.",
      "Crisp text, logos, icons and screenshots.",
      "Opens in practically every program.",
    ],
    watchOut: [
      "Photos can be several times larger than the same photo as a JPG.",
      "Converting a JPG to PNG won't bring back detail the JPG already lost.",
    ],
    useFor: "Screenshots, logos, graphics with transparency, and files you plan to keep editing.",
  },
  jpeg: {
    id: "jpeg",
    label: "JPG",
    ext: ".jpg",
    tagline: "The format everything understands.",
    hover: "The most widely supported photo format. Small files and works everywhere, but no transparency and a little quality is lost on every save.",
    facts: [
      { label: "Made by", value: "JPEG committee, 1992" },
      { label: "Compression", value: "Lossy" },
      { label: "Transparency", value: "No" },
      { label: "Animation", value: "No" },
    ],
    goodAt: [
      "Opens on every phone, computer, printer and website.",
      "Small files for photos, and you choose the quality.",
      "Perfect for email, messaging and uploads.",
    ],
    watchOut: [
      "No transparency: see-through areas are filled with a solid colour.",
      "Every re-save loses a little more quality.",
      "Sharp text and logos can get fuzzy edges.",
    ],
    useFor: "Photos you want to share, email or print.",
  },
};

export const formatLabel = (f: FormatId): string => FORMATS[f].label;

export interface Hint {
  tone: "info" | "warn";
  text: string;
}

/** Plain-language notes about what a conversion will do, based on what is in the queue. */
export function conversionHints(sources: Set<FormatId>, target: FormatId): Hint[] {
  const hints: Hint[] = [];
  const from = (f: FormatId) => sources.has(f) && f !== target;

  if (target === "jpeg") {
    if (from("webp") || from("png")) {
      hints.push({ tone: "info", text: "JPG can't be transparent, so see-through areas are filled with the background colour below." });
    }
    if (from("webp")) {
      hints.push({ tone: "info", text: "JPG files are usually larger than WebP at the same quality, so expect the output to grow." });
    }
  }
  if (target === "png") {
    hints.push({ tone: "info", text: "PNG keeps every detail and transparency, but photos can become much larger." });
    if (from("jpeg")) {
      hints.push({ tone: "info", text: "Converting a JPG to PNG keeps it as it is. It won't restore detail the JPG already lost." });
    }
  }
  if (target === "webp") {
    hints.push({ tone: "info", text: "WebP is usually the smallest option, but some programs still can't open it." });
    if (from("jpeg") || from("png")) {
      hints.push({ tone: "info", text: "Set quality to 100 for lossless WebP. Anything lower trades a little detail for size." });
    }
  }
  if (from("webp")) {
    hints.push({ tone: "warn", text: "Animated WebP files will keep only their first frame." });
  }
  return hints;
}
