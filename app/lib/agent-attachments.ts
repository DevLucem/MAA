import { createId, type Doc, docToMarkdown } from "./docs-utils";
import type { AgentAttachment } from "./hermes-client";

export const MAX_ATTACHMENTS_PER_MESSAGE = 10;
export const MAX_FILE_SIZE_BYTES = 10 * 1024 * 1024; // 10 MB per file
const MAX_TEXT_CHARS = 180_000;
const IMAGE_COMPRESS_THRESHOLD_BYTES = 1_500_000; // 1.5 MB
const IMAGE_MAX_DIMENSION = 2048;

export const FILE_INPUT_ACCEPT = [
  "image/*",
  ".pdf",
  ".doc",
  ".docx",
  ".xls",
  ".xlsx",
  ".ppt",
  ".pptx",
  ".txt",
  ".md",
  ".markdown",
  ".csv",
  ".tsv",
  ".json",
  ".xml",
  ".yaml",
  ".yml",
  ".html",
  ".css",
  ".js",
  ".ts",
  ".tsx",
  ".jsx",
  ".py",
  ".go",
  ".rs",
  ".java",
  ".sql",
  ".sh",
  ".log",
].join(",");

const RASTER_IMAGE_EXTENSIONS = new Set([
  "png",
  "jpg",
  "jpeg",
  "webp",
  "gif",
  "avif",
  "bmp",
]);

const TEXT_FILE_EXTENSIONS = new Set([
  "txt",
  "md",
  "markdown",
  "mdx",
  "csv",
  "tsv",
  "json",
  "jsonl",
  "xml",
  "yaml",
  "yml",
  "toml",
  "ini",
  "cfg",
  "conf",
  "env",
  "log",
  "html",
  "htm",
  "css",
  "scss",
  "less",
  "js",
  "mjs",
  "cjs",
  "jsx",
  "ts",
  "mts",
  "cts",
  "tsx",
  "py",
  "rb",
  "go",
  "rs",
  "java",
  "kt",
  "swift",
  "c",
  "h",
  "cpp",
  "hpp",
  "cs",
  "php",
  "sh",
  "bash",
  "zsh",
  "fish",
  "sql",
  "graphql",
  "gql",
  "prisma",
  "svg",
  "tex",
  "rtf",
]);

const TEXT_MIME_TYPES = new Set([
  "application/json",
  "application/ld+json",
  "application/xml",
  "application/xhtml+xml",
  "application/javascript",
  "application/x-javascript",
  "application/typescript",
  "application/x-yaml",
  "application/yaml",
  "application/toml",
  "application/sql",
  "application/x-sh",
  "image/svg+xml",
]);

function getExtension(filename: string): string {
  const idx = filename.lastIndexOf(".");
  if (idx <= 0 || idx === filename.length - 1) return "";
  return filename.slice(idx + 1).toLowerCase();
}

function isRasterImageFile(file: File): boolean {
  if (file.type === "image/svg+xml") return false;
  if (file.type.startsWith("image/")) return true;
  return RASTER_IMAGE_EXTENSIONS.has(getExtension(file.name));
}

function isTextLikeFile(file: File): boolean {
  if (file.type.startsWith("text/")) return true;
  if (TEXT_MIME_TYPES.has(file.type)) return true;
  return TEXT_FILE_EXTENSIONS.has(getExtension(file.name));
}

function readAsDataUrl(file: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") {
        resolve(reader.result);
      } else {
        reject(new Error("Could not read file as data URL."));
      }
    };
    reader.onerror = () => reject(reader.error ?? new Error("File read failed."));
    reader.readAsDataURL(file);
  });
}

function readAsText(file: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") {
        resolve(reader.result);
      } else {
        reject(new Error("Could not read file as text."));
      }
    };
    reader.onerror = () => reject(reader.error ?? new Error("File read failed."));
    reader.readAsText(file);
  });
}

function loadImageElement(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("Failed to decode image."));
    img.src = src;
  });
}

async function processRasterImage(file: File): Promise<{
  dataUrl: string;
  mimeType: string;
  size: number;
  width?: number;
  height?: number;
}> {
  const rawDataUrl = await readAsDataUrl(file);
  const mimeType = file.type || "image/png";

  // Keep GIFs untouched to preserve animation
  if (mimeType === "image/gif") {
    try {
      const img = await loadImageElement(rawDataUrl);
      return {
        dataUrl: rawDataUrl,
        mimeType,
        size: file.size,
        width: img.naturalWidth || undefined,
        height: img.naturalHeight || undefined,
      };
    } catch {
      return { dataUrl: rawDataUrl, mimeType, size: file.size };
    }
  }

  try {
    const img = await loadImageElement(rawDataUrl);
    const naturalW = img.naturalWidth;
    const naturalH = img.naturalHeight;

    const needsResize =
      naturalW > IMAGE_MAX_DIMENSION ||
      naturalH > IMAGE_MAX_DIMENSION ||
      file.size > IMAGE_COMPRESS_THRESHOLD_BYTES;

    if (!needsResize || !naturalW || !naturalH) {
      return {
        dataUrl: rawDataUrl,
        mimeType,
        size: file.size,
        width: naturalW || undefined,
        height: naturalH || undefined,
      };
    }

    const scale = Math.min(
      1,
      IMAGE_MAX_DIMENSION / Math.max(naturalW, naturalH)
    );
    const targetW = Math.max(1, Math.round(naturalW * scale));
    const targetH = Math.max(1, Math.round(naturalH * scale));

    const canvas = document.createElement("canvas");
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext("2d");
    if (!ctx) {
      return {
        dataUrl: rawDataUrl,
        mimeType,
        size: file.size,
        width: naturalW,
        height: naturalH,
      };
    }

    ctx.drawImage(img, 0, 0, targetW, targetH);
    const outputMime =
      mimeType === "image/png" ? "image/webp" : "image/jpeg";
    const compressedUrl = canvas.toDataURL(outputMime, 0.86);

    if (compressedUrl.length < rawDataUrl.length) {
      const approxBytes = Math.round((compressedUrl.length * 3) / 4);
      return {
        dataUrl: compressedUrl,
        mimeType: outputMime,
        size: approxBytes,
        width: targetW,
        height: targetH,
      };
    }

    return {
      dataUrl: rawDataUrl,
      mimeType,
      size: file.size,
      width: naturalW,
      height: naturalH,
    };
  } catch {
    return { dataUrl: rawDataUrl, mimeType, size: file.size };
  }
}

/** Reads browser File objects into AgentAttachment records (images, text/code docs, and binary files). */
export async function readFilesToAttachments(
  files: FileList | File[],
  existingCount = 0
): Promise<{ attachments: AgentAttachment[]; errors: string[] }> {
  const list = Array.from(files);
  const attachments: AgentAttachment[] = [];
  const errors: string[] = [];

  const availableSlots = Math.max(0, MAX_ATTACHMENTS_PER_MESSAGE - existingCount);
  if (list.length > availableSlots) {
    errors.push(
      `You can attach up to ${MAX_ATTACHMENTS_PER_MESSAGE} files per message.`
    );
  }

  const toProcess = list.slice(0, availableSlots);

  for (const file of toProcess) {
    if (file.size > MAX_FILE_SIZE_BYTES) {
      errors.push(
        `"${file.name}" exceeds the ${formatFileSize(MAX_FILE_SIZE_BYTES)} limit.`
      );
      continue;
    }

    try {
      if (isRasterImageFile(file)) {
        const processed = await processRasterImage(file);
        attachments.push({
          id: createId(),
          kind: "image",
          name: file.name || `image-${Date.now()}.png`,
          mimeType: processed.mimeType,
          size: processed.size,
          dataUrl: processed.dataUrl,
          ...(processed.width ? { width: processed.width } : {}),
          ...(processed.height ? { height: processed.height } : {}),
        });
      } else if (isTextLikeFile(file)) {
        const rawText = await readAsText(file);
        const textContent =
          rawText.length > MAX_TEXT_CHARS
            ? `${rawText.slice(0, MAX_TEXT_CHARS)}\n\n[Truncated after ${MAX_TEXT_CHARS.toLocaleString()} characters]`
            : rawText;
        attachments.push({
          id: createId(),
          kind: "file",
          name: file.name || "document.txt",
          mimeType: file.type || "text/plain",
          size: file.size,
          textContent,
        });
      } else {
        const dataUrl = await readAsDataUrl(file);
        attachments.push({
          id: createId(),
          kind: "file",
          name: file.name || "file",
          mimeType: file.type || "application/octet-stream",
          size: file.size,
          dataUrl,
        });
      }
    } catch (error) {
      const msg = error instanceof Error ? error.message : "Could not read file.";
      errors.push(`"${file.name}": ${msg}`);
    }
  }

  return { attachments, errors };
}

/** Converts an MAA workspace Doc into an AgentAttachment serialized as Markdown. */
export function workspaceDocToAttachment(doc: Doc): AgentAttachment {
  const title = doc.title.trim() || "Untitled";
  const markdown = docToMarkdown(doc);
  const textContent =
    markdown.length > MAX_TEXT_CHARS
      ? `${markdown.slice(0, MAX_TEXT_CHARS)}\n\n[Truncated after ${MAX_TEXT_CHARS.toLocaleString()} characters]`
      : markdown;
  const size = new Blob([textContent], { type: "text/markdown" }).size;
  return {
    id: createId(),
    kind: "doc",
    name: `${title}.md`,
    mimeType: "text/markdown",
    size,
    textContent,
    docId: doc.id,
  };
}

/** Formats a byte count into a compact human-readable label. */
export function formatFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 B";
  if (bytes < 1024) return `${bytes} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb < 10 ? kb.toFixed(1) : Math.round(kb)} KB`;
  const mb = kb / 1024;
  return `${mb < 10 ? mb.toFixed(1) : Math.round(mb)} MB`;
}

/** Returns a short uppercase badge label for an attachment (e.g. PDF, MD, DOC, PNG). */
export function getAttachmentBadgeLabel(att: AgentAttachment): string {
  if (att.kind === "doc") return "DOC";
  const ext = getExtension(att.name);
  if (ext && ext.length <= 5) return ext.toUpperCase();
  if (att.kind === "image") return "IMG";
  if (att.mimeType === "application/pdf") return "PDF";
  return "FILE";
}

/** Triggers a browser download for any attachment (dataUrl or textContent). */
export function downloadAttachment(att: AgentAttachment): void {
  if (typeof document === "undefined") return;
  let href: string | null = null;
  let revoke = false;

  if (att.dataUrl) {
    href = att.dataUrl;
  } else if (att.textContent !== undefined) {
    const blob = new Blob([att.textContent], {
      type: att.mimeType || "text/plain;charset=utf-8",
    });
    href = URL.createObjectURL(blob);
    revoke = true;
  }

  if (!href) return;

  const anchor = document.createElement("a");
  anchor.href = href;
  anchor.download = att.name || "attachment";
  anchor.style.display = "none";
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);

  if (revoke) {
    setTimeout(() => URL.revokeObjectURL(href!), 1000);
  }
}
