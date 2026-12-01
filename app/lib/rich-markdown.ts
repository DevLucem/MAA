import { createId, isSafeHref, sanitizeInlineHtml } from "./docs-utils";
import { isInternalAppHref, parseMarkdownLinks } from "./inline-links";

export type RichBlockType =
  | "paragraph"
  | "h1"
  | "h2"
  | "h3"
  | "bullet"
  | "numbered"
  | "divider";

export interface RichBlock {
  id: string;
  type: RichBlockType;
  /** Sanitized inline HTML (text + safe `<a>` links). Empty for `divider`. */
  html: string;
  /** Optional starting number when a numbered list begins at a number other than 1. */
  startNumber?: number;
}

export interface RichShortcutMatch {
  type: RichBlockType;
  prefixLength: number;
  startNumber?: number;
}

function escapeHtmlText(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

function escapeHtmlAttr(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/"/g, "&quot;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

/** Converts plain text with `[label](href)` inline Markdown links to sanitized inline HTML. */
export function markdownInlineToHtml(md: string): string {
  if (!md) return "";
  const segments = parseMarkdownLinks(md);
  return segments
    .map((seg) => {
      if (seg.type === "text") {
        return escapeHtmlText(seg.text);
      }
      const safeHref = escapeHtmlAttr(seg.href);
      const safeLabel = escapeHtmlText(seg.label);
      if (isInternalAppHref(seg.href)) {
        return `<a href="${safeHref}">${safeLabel}</a>`;
      }
      return `<a href="${safeHref}" target="_blank" rel="noopener noreferrer">${safeLabel}</a>`;
    })
    .join("");
}

/** Converts inline `contentEditable` HTML back to Markdown text with `[label](href)` links. */
export function htmlInlineToMarkdown(html: string): string {
  if (!html) return "";
  const safe = sanitizeInlineHtml(html);
  if (typeof document === "undefined") {
    return safe.replace(/<[^>]*>/g, "");
  }

  const container = document.createElement("div");
  container.innerHTML = safe;

  const walk = (node: Node): string => {
    if (node.nodeType === Node.TEXT_NODE) {
      return (node.textContent ?? "").replace(/\u00A0/g, " ");
    }
    if (node.nodeType !== Node.ELEMENT_NODE) return "";

    const el = node as Element;
    const tag = el.tagName.toUpperCase();
    if (tag === "BR") return "";

    let inner = "";
    for (const child of Array.from(el.childNodes)) {
      inner += walk(child);
    }

    if (tag === "A") {
      const href = el.getAttribute("href")?.trim() ?? "";
      const label = inner.trim();
      if (label && isSafeHref(href)) {
        return `[${label.replace(/\]/g, ")")}](${href})`;
      }
      return inner;
    }

    return inner;
  };

  return walk(container);
}

/** Checks if the start of a paragraph matches a live Markdown block shortcut (`### `, `- `, `1. `, `---`, etc.). */
export function matchRichBlockShortcut(rawText: string): RichShortcutMatch | null {
  if (/^---[\s\u00A0]*$/.test(rawText)) {
    return { type: "divider", prefixLength: rawText.length };
  }
  const h3 = /^###[\s\u00A0]/.exec(rawText);
  if (h3) return { type: "h3", prefixLength: h3[0].length };

  const h2 = /^##[\s\u00A0]/.exec(rawText);
  if (h2) return { type: "h2", prefixLength: h2[0].length };

  const h1 = /^#[\s\u00A0]/.exec(rawText);
  if (h1) return { type: "h1", prefixLength: h1[0].length };

  const bullet = /^[-*][\s\u00A0]/.exec(rawText);
  if (bullet) return { type: "bullet", prefixLength: bullet[0].length };

  const numbered = /^(\d+)\.[\s\u00A0]/.exec(rawText);
  if (numbered) {
    const parsed = Number.parseInt(numbered[1], 10);
    return {
      type: "numbered",
      prefixLength: numbered[0].length,
      startNumber: Number.isFinite(parsed) && parsed > 0 ? parsed : 1,
    };
  }

  return null;
}

/** Parses a Markdown string into lightweight rich blocks for WYSIWYG editing. */
export function parseMarkdownToRichBlocks(markdown: string): RichBlock[] {
  if (!markdown) {
    return [{ id: createId(), type: "paragraph", html: "" }];
  }

  const lines = markdown.replace(/\r\n?/g, "\n").split("\n");
  const blocks: RichBlock[] = lines.map((line) => {
    const trimmed = line.trim();
    if (/^-{3,}$/.test(trimmed)) {
      return { id: createId(), type: "divider", html: "" };
    }

    const h3 = /^###(?:\s+(.*)|\s*)$/.exec(line);
    if (h3) {
      return {
        id: createId(),
        type: "h3",
        html: markdownInlineToHtml(h3[1] ?? ""),
      };
    }

    const h2 = /^##(?:\s+(.*)|\s*)$/.exec(line);
    if (h2) {
      return {
        id: createId(),
        type: "h2",
        html: markdownInlineToHtml(h2[1] ?? ""),
      };
    }

    const h1 = /^#(?:\s+(.*)|\s*)$/.exec(line);
    if (h1) {
      return {
        id: createId(),
        type: "h1",
        html: markdownInlineToHtml(h1[1] ?? ""),
      };
    }

    const bullet = /^[-*]\s(.*)$/.exec(line);
    if (bullet) {
      return {
        id: createId(),
        type: "bullet",
        html: markdownInlineToHtml(bullet[1] ?? ""),
      };
    }

    const numbered = /^(\d+)\.\s(.*)$/.exec(line);
    if (numbered) {
      const num = Number.parseInt(numbered[1], 10);
      return {
        id: createId(),
        type: "numbered",
        html: markdownInlineToHtml(numbered[2] ?? ""),
        startNumber: Number.isFinite(num) && num > 0 ? num : 1,
      };
    }

    return {
      id: createId(),
      type: "paragraph",
      html: markdownInlineToHtml(line),
    };
  });

  return blocks.length > 0
    ? blocks
    : [{ id: createId(), type: "paragraph", html: "" }];
}

/** Computes displayed item numbers for consecutive `numbered` blocks, honoring any custom starting number. */
export function computeRichBlockNumbers(
  blocks: RichBlock[]
): Map<string, number> {
  const map = new Map<string, number>();
  let current: number | null = null;

  for (const block of blocks) {
    if (block.type === "numbered") {
      if (current === null) {
        current = block.startNumber ?? 1;
      } else {
        current += 1;
      }
      map.set(block.id, current);
    } else {
      current = null;
    }
  }

  return map;
}

/** Serializes rich blocks back to a clean Markdown string. */
export function serializeRichBlocksToMarkdown(blocks: RichBlock[]): string {
  const numbers = computeRichBlockNumbers(blocks);

  const lines = blocks.map((block) => {
    if (block.type === "divider") return "---";
    const md = htmlInlineToMarkdown(block.html);
    switch (block.type) {
      case "h1":
        return `# ${md}`;
      case "h2":
        return `## ${md}`;
      case "h3":
        return `### ${md}`;
      case "bullet":
        return `- ${md}`;
      case "numbered":
        return `${numbers.get(block.id) ?? 1}. ${md}`;
      case "paragraph":
      default:
        return md;
    }
  });

  const hasContent = blocks.some((block) => {
    if (block.type === "divider") return true;
    return htmlInlineToMarkdown(block.html).trim().length > 0;
  });

  if (!hasContent) {
    const hasFormattedEmpty = blocks.some((b) => b.type !== "paragraph");
    return hasFormattedEmpty ? lines.join("\n") : "";
  }

  return lines.join("\n");
}

/**
 * Formats a Markdown description/note for compact 1–2 line previews (e.g. ledger rows, task cards),
 * stripping raw `#` / `---` tokens while keeping readable bullets, numbers, and `[label](href)` links.
 */
export function markdownToPreviewText(markdown: string): string {
  if (!markdown) return "";
  const parts: string[] = [];

  for (const rawLine of markdown.replace(/\r\n?/g, "\n").split("\n")) {
    const trimmed = rawLine.trim();
    if (!trimmed || /^-{3,}$/.test(trimmed)) continue;

    const heading = /^#{1,3}\s+(.*)$/.exec(trimmed);
    if (heading) {
      if (heading[1].trim()) parts.push(heading[1].trim());
      continue;
    }

    const bullet = /^[-*]\s+(.*)$/.exec(trimmed);
    if (bullet) {
      if (bullet[1].trim()) parts.push(`• ${bullet[1].trim()}`);
      continue;
    }

    parts.push(trimmed);
  }

  return parts.join(" · ");
}
