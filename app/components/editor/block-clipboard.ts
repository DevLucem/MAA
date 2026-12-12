import {
  duplicateBlocksWithFreshIds,
  normalizeBlock,
} from "../../lib/docs-storage";
import {
  type BlockType,
  createId,
  type DocBlock,
  htmlToPlainText,
  isSafeHref,
  sanitizeInlineHtml,
  serializeBlocksToMarkdown,
} from "../../lib/docs-utils";

export const MAA_BLOCKS_MIME = "application/x-maa-blocks";

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

function escapeAttr(text: string): string {
  return escapeHtml(text).replace(/"/g, "&quot;");
}

/** Converts DocBlock[] into clean semantic HTML so pasting into external apps preserves formatting. */
export function serializeBlocksToHtml(blocks: DocBlock[]): string {
  const out: string[] = [];
  let i = 0;

  while (i < blocks.length) {
    const block = blocks[i];

    if (block.type === "bullet") {
      const items: string[] = [];
      while (i < blocks.length && blocks[i].type === "bullet") {
        items.push(`<li>${blocks[i].content}</li>`);
        i += 1;
      }
      out.push(`<ul>${items.join("")}</ul>`);
      continue;
    }

    if (block.type === "numbered") {
      const start = block.startNumber && block.startNumber > 1 ? block.startNumber : undefined;
      const items: string[] = [];
      while (i < blocks.length && blocks[i].type === "numbered") {
        items.push(`<li>${blocks[i].content}</li>`);
        i += 1;
      }
      out.push(`<ol${start ? ` start="${start}"` : ""}>${items.join("")}</ol>`);
      continue;
    }

    if (block.type === "todo") {
      const items: string[] = [];
      while (i < blocks.length && blocks[i].type === "todo") {
        const b = blocks[i];
        const prefix = b.checked ? "&#9745; " : "&#9744; ";
        items.push(
          `<li data-todo="${b.checked ? "checked" : "unchecked"}">${prefix}${b.content}</li>`
        );
        i += 1;
      }
      out.push(`<ul>${items.join("")}</ul>`);
      continue;
    }

    switch (block.type) {
      case "h1":
        out.push(`<h1>${block.content}</h1>`);
        break;
      case "h2":
        out.push(`<h2>${block.content}</h2>`);
        break;
      case "h3":
        out.push(`<h3>${block.content}</h3>`);
        break;
      case "quote":
        out.push(`<blockquote>${block.content}</blockquote>`);
        break;
      case "callout":
        out.push(
          `<blockquote>${block.calloutIcon ? `${escapeHtml(block.calloutIcon)} ` : ""}${block.content}</blockquote>`
        );
        break;
      case "code":
        out.push(`<pre><code>${escapeHtml(block.content)}</code></pre>`);
        break;
      case "divider":
        out.push("<hr>");
        break;
      case "bookmark": {
        const label = htmlToPlainText(block.content) || block.url || "Bookmark";
        if (block.url && isSafeHref(block.url)) {
          out.push(
            `<p><a href="${escapeAttr(block.url)}">${escapeHtml(label)}</a></p>`
          );
        } else {
          out.push(`<p>${escapeHtml(label)}</p>`);
        }
        break;
      }
      case "page-link": {
        const label = htmlToPlainText(block.content) || "Sub-page";
        out.push(`<p>${escapeHtml(label)}</p>`);
        break;
      }
      case "columns":
        if (Array.isArray(block.columns)) {
          for (const col of block.columns) {
            out.push(serializeBlocksToHtml(col));
          }
        }
        break;
      case "database":
      case "todo-embed":
      case "whiteboard": {
        const label =
          htmlToPlainText(block.content) ||
          (block.type === "whiteboard" ? "Whiteboard" : "");
        if (label) out.push(`<p>${escapeHtml(label)}</p>`);
        break;
      }
      case "table": {
        const rows = block.table?.rows ?? [];
        if (rows.length > 0) {
          const headerRow = block.table?.headerRow !== false;
          const trs = rows
            .map((row, rIdx) => {
              const tag = headerRow && rIdx === 0 ? "th" : "td";
              const cells = row.cells
                .map((c) => `<${tag}>${escapeHtml(c)}</${tag}>`)
                .join("");
              return `<tr>${cells}</tr>`;
            })
            .join("");
          out.push(`<table>${trs}</table>`);
        }
        break;
      }
      case "paragraph":
      default:
        out.push(`<p>${block.content || "<br>"}</p>`);
        break;
    }
    i += 1;
  }

  return out.join("");
}

/** Builds all three clipboard formats (rich app JSON, semantic HTML, Markdown plain text). */
export function serializeBlocksToClipboard(blocks: DocBlock[]): {
  customJson: string;
  html: string;
  plainText: string;
} {
  const cleanCopies = duplicateBlocksWithFreshIds(blocks);
  const customJson = JSON.stringify({ version: 1, blocks: cleanCopies });
  const html = serializeBlocksToHtml(cleanCopies);
  const plainText = serializeBlocksToMarkdown(cleanCopies).join("\n").trim();
  return { customJson, html, plainText };
}

const BLOCK_ELEMENT_TAGS = new Set([
  "H1",
  "H2",
  "H3",
  "H4",
  "H5",
  "H6",
  "P",
  "DIV",
  "UL",
  "OL",
  "LI",
  "BLOCKQUOTE",
  "PRE",
  "HR",
  "SECTION",
  "ARTICLE",
]);

function extractBlocksFromHtmlElement(
  container: Element,
  indent = 0
): DocBlock[] {
  const result: DocBlock[] = [];

  for (const child of Array.from(container.childNodes)) {
    if (child.nodeType === Node.TEXT_NODE) {
      const text = child.textContent?.trim() ?? "";
      if (text) {
        result.push({
          id: createId(),
          type: "paragraph",
          content: escapeHtml(text),
        });
      }
      continue;
    }

    if (child.nodeType !== Node.ELEMENT_NODE) continue;
    const el = child as Element;
    const tag = el.tagName.toUpperCase();

    if (tag === "SCRIPT" || tag === "STYLE" || tag === "META" || tag === "LINK") {
      continue;
    }

    if (tag === "H1") {
      result.push({
        id: createId(),
        type: "h1",
        content: sanitizeInlineHtml(el.innerHTML),
      });
      continue;
    }
    if (tag === "H2") {
      result.push({
        id: createId(),
        type: "h2",
        content: sanitizeInlineHtml(el.innerHTML),
      });
      continue;
    }
    if (tag === "H3" || tag === "H4" || tag === "H5" || tag === "H6") {
      result.push({
        id: createId(),
        type: "h3",
        content: sanitizeInlineHtml(el.innerHTML),
      });
      continue;
    }
    if (tag === "HR") {
      result.push({ id: createId(), type: "divider", content: "" });
      continue;
    }
    if (tag === "PRE") {
      result.push({
        id: createId(),
        type: "code",
        content: (el.textContent ?? "").replace(/\r\n/g, "\n"),
      });
      continue;
    }
    if (tag === "BLOCKQUOTE") {
      result.push({
        id: createId(),
        type: "quote",
        content: sanitizeInlineHtml(el.innerHTML),
      });
      continue;
    }
    if (tag === "UL" || tag === "OL") {
      const listType: BlockType = tag === "OL" ? "numbered" : "bullet";
      const startAttr =
        tag === "OL" ? Number.parseInt(el.getAttribute("start") ?? "", 10) : NaN;
      let isFirstItem = true;
      for (const li of Array.from(el.children)) {
        if (li.tagName.toUpperCase() !== "LI") continue;
        const nestedLists: Element[] = [];
        const clone = li.cloneNode(true) as Element;
        for (const nested of Array.from(clone.querySelectorAll(":scope > ul, :scope > ol"))) {
          nestedLists.push(nested);
          nested.remove();
        }
        const todoAttr = li.getAttribute("data-todo");
        const checkbox = clone.querySelector<HTMLInputElement>(
          'input[type="checkbox"]'
        );
        let itemType: BlockType = listType;
        let checked: boolean | undefined;
        if (todoAttr === "checked" || todoAttr === "unchecked") {
          itemType = "todo";
          checked = todoAttr === "checked";
        } else if (checkbox) {
          itemType = "todo";
          checked = checkbox.checked;
          checkbox.remove();
        }
        let content = sanitizeInlineHtml(clone.innerHTML);
        if (itemType === "todo") {
          content = content.replace(/^(?:&#9745;|&#9744;|☑|☐)\s*/, "");
        }
        const block: DocBlock = {
          id: createId(),
          type: itemType,
          content,
          ...(itemType === "todo" ? { checked: Boolean(checked) } : {}),
          ...(indent > 0 ? { indent: Math.min(3, indent) } : {}),
          ...(isFirstItem &&
          itemType === "numbered" &&
          Number.isFinite(startAttr) &&
          startAttr > 1
            ? { startNumber: startAttr }
            : {}),
        };
        result.push(block);
        isFirstItem = false;

        for (const nested of nestedLists) {
          result.push(...extractBlocksFromHtmlElement(nested, indent + 1));
        }
      }
      continue;
    }

    if (tag === "P" || tag === "DIV" || tag === "SECTION" || tag === "ARTICLE") {
      const hasBlockChild = Array.from(el.children).some((c) =>
        BLOCK_ELEMENT_TAGS.has(c.tagName.toUpperCase())
      );
      if (hasBlockChild) {
        result.push(...extractBlocksFromHtmlElement(el, indent));
      } else {
        const content = sanitizeInlineHtml(el.innerHTML);
        if (content || tag === "P") {
          result.push({
            id: createId(),
            type: "paragraph",
            content: content === "<br>" ? "" : content,
          });
        }
      }
      continue;
    }

    const inlineHtml = sanitizeInlineHtml(el.outerHTML);
    if (inlineHtml) {
      result.push({
        id: createId(),
        type: "paragraph",
        content: inlineHtml,
      });
    }
  }

  return result;
}

/** Parses pasted multi-line plain text (with Markdown prefix recognition) into blocks. */
function parseMultiLinePlainText(plain: string): DocBlock[] | null {
  const normalized = plain.replace(/\r\n/g, "\n");
  if (!normalized.includes("\n")) return null;

  const lines = normalized.split("\n");
  const blocks: DocBlock[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];

    if (line.trim().startsWith("```")) {
      const codeLines: string[] = [];
      i += 1;
      while (i < lines.length && !lines[i].trim().startsWith("```")) {
        codeLines.push(lines[i]);
        i += 1;
      }
      if (i < lines.length) i += 1; // skip closing ```
      blocks.push({
        id: createId(),
        type: "code",
        content: codeLines.join("\n"),
      });
      continue;
    }

    const trimmed = line.trim();
    if (!trimmed) {
      i += 1;
      continue;
    }

    if (/^[-*_]{3,}$/.test(trimmed)) {
      blocks.push({ id: createId(), type: "divider", content: "" });
      i += 1;
      continue;
    }

    const h3 = /^###\s+(.*)$/.exec(trimmed);
    if (h3) {
      blocks.push({ id: createId(), type: "h3", content: escapeHtml(h3[1]) });
      i += 1;
      continue;
    }
    const h2 = /^##\s+(.*)$/.exec(trimmed);
    if (h2) {
      blocks.push({ id: createId(), type: "h2", content: escapeHtml(h2[1]) });
      i += 1;
      continue;
    }
    const h1 = /^#\s+(.*)$/.exec(trimmed);
    if (h1) {
      blocks.push({ id: createId(), type: "h1", content: escapeHtml(h1[1]) });
      i += 1;
      continue;
    }

    const leadingSpaces = /^(\s*)/.exec(line)?.[1].length ?? 0;
    const indent = Math.min(3, Math.floor(leadingSpaces / 2));

    const todoMatch = /^[-*]\s+\[([ xX])\]\s+(.*)$/.exec(trimmed);
    if (todoMatch) {
      blocks.push({
        id: createId(),
        type: "todo",
        checked: todoMatch[1].toLowerCase() === "x",
        content: escapeHtml(todoMatch[2]),
        ...(indent > 0 ? { indent } : {}),
      });
      i += 1;
      continue;
    }

    const bulletMatch = /^[-*•]\s+(.*)$/.exec(trimmed);
    if (bulletMatch) {
      blocks.push({
        id: createId(),
        type: "bullet",
        content: escapeHtml(bulletMatch[1]),
        ...(indent > 0 ? { indent } : {}),
      });
      i += 1;
      continue;
    }

    const numMatch = /^(\d+)\.\s+(.*)$/.exec(trimmed);
    if (numMatch) {
      const num = Number.parseInt(numMatch[1], 10);
      const prev = blocks[blocks.length - 1];
      blocks.push({
        id: createId(),
        type: "numbered",
        content: escapeHtml(numMatch[2]),
        ...(indent > 0 ? { indent } : {}),
        ...(prev?.type !== "numbered" && num > 1 ? { startNumber: num } : {}),
      });
      i += 1;
      continue;
    }

    const quoteMatch = /^>\s?(.*)$/.exec(trimmed);
    if (quoteMatch) {
      blocks.push({
        id: createId(),
        type: "quote",
        content: escapeHtml(quoteMatch[1]),
      });
      i += 1;
      continue;
    }

    blocks.push({
      id: createId(),
      type: "paragraph",
      content: escapeHtml(line),
    });
    i += 1;
  }

  return blocks.length > 1 ? blocks : null;
}

/**
 * Extracts structured DocBlocks from a clipboard paste event.
 * Returns null when the paste is a simple inline snippet that should be inserted inside the active block.
 */
export function parseBlocksFromClipboard(
  clipboardData: DataTransfer
): DocBlock[] | null {
  // 1. Exact native blocks copied from MAA Docs
  const customRaw = clipboardData.getData(MAA_BLOCKS_MIME);
  if (customRaw) {
    try {
      const parsed = JSON.parse(customRaw) as {
        version?: number;
        blocks?: unknown[];
      };
      if (Array.isArray(parsed?.blocks) && parsed.blocks.length > 0) {
        const normalized = parsed.blocks
          .map((item) => normalizeBlock(item))
          .filter((b): b is DocBlock => b !== null);
        if (normalized.length > 0) {
          return duplicateBlocksWithFreshIds(normalized);
        }
      }
    } catch {
      // Fall through to HTML/plain parsing
    }
  }

  // 2. Rich HTML copied from external apps (Notion, Google Docs, web pages, etc.)
  const html = clipboardData.getData("text/html");
  if (html && typeof DOMParser !== "undefined") {
    const parsedDoc = new DOMParser().parseFromString(html, "text/html");
    const hasBlockElements = Boolean(
      parsedDoc.body.querySelector(
        "h1, h2, h3, h4, h5, h6, ul, ol, li, blockquote, pre, hr, p, div"
      )
    );
    if (hasBlockElements) {
      const extracted = extractBlocksFromHtmlElement(parsedDoc.body);
      const hasRichBlockType = extracted.some((b) => b.type !== "paragraph");
      if (extracted.length > 1 || hasRichBlockType) {
        return extracted;
      }
    }
  }

  // 3. Multi-line plain text (including Markdown lists/headings/code)
  const plain = clipboardData.getData("text/plain");
  if (plain) {
    const parsedLines = parseMultiLinePlainText(plain);
    if (parsedLines) return parsedLines;
  }

  return null;
}
