import { isSafeHref } from "./docs-utils";

export type InlineLinkSegment =
  | { type: "text"; text: string }
  | { type: "link"; label: string; href: string };

export interface EnclosingMarkdownLink {
  fullStart: number;
  fullEnd: number;
  label: string;
  href: string;
}

const MARKDOWN_LINK_RE = /\[([^\]\n]+)\]\(([^)\s]+)\)/g;
const INTERNAL_ROUTE_RE = /^\/(?:docs|todos|finance)(?:$|[/?#])/;

/** Returns true when `href` points to an internal Docs, Finance, or Todos route. */
export function isInternalAppHref(href: string): boolean {
  return INTERNAL_ROUTE_RE.test(href.trim());
}

/**
 * Normalizes a user-entered URL or internal app path into a safe href.
 * Auto-prefixes `https://` for bare domains (e.g. `example.com/docs`),
 * collapses same-origin workspace links to relative paths, and rejects unsafe schemes.
 */
export function normalizeLinkHref(
  raw: string,
  origin?: string
): string | null {
  const trimmed = raw.trim();
  if (!trimmed || /\s/.test(trimmed)) return null;

  if (isInternalAppHref(trimmed)) {
    return trimmed;
  }

  if (/^mailto:[^\s@]+@[^\s@]+/i.test(trimmed)) {
    return trimmed;
  }

  if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(trimmed)) {
    if (!/^https?:\/\//i.test(trimmed)) {
      return null;
    }
    try {
      const parsed = new URL(trimmed);
      if (origin && parsed.origin === origin) {
        const relative = `${parsed.pathname}${parsed.search}${parsed.hash}`;
        if (isInternalAppHref(relative)) {
          return relative;
        }
      }
      return parsed.href;
    } catch {
      return null;
    }
  }

  // Bare hostname / path without protocol (e.g. example.com or localhost:3000/docs)
  if (/^(localhost(?::\d+)?|[\w-]+(?:\.[\w-]+)+)(?:[/?#].*)?$/i.test(trimmed)) {
    const scheme = /^localhost(?::\d+)?(?:$|[/?#])/i.test(trimmed)
      ? "http://"
      : "https://";
    try {
      const parsed = new URL(`${scheme}${trimmed}`);
      if (origin && parsed.origin === origin) {
        const relative = `${parsed.pathname}${parsed.search}${parsed.hash}`;
        if (isInternalAppHref(relative)) {
          return relative;
        }
      }
      return parsed.href;
    } catch {
      return null;
    }
  }

  return null;
}

/** Parses inline Markdown links `[label](href)` into safe renderable segments. */
export function parseMarkdownLinks(text: string): InlineLinkSegment[] {
  if (!text || !text.includes("[") || !text.includes("](")) {
    return [{ type: "text", text }];
  }

  const segments: InlineLinkSegment[] = [];
  let lastIndex = 0;
  MARKDOWN_LINK_RE.lastIndex = 0;

  let match = MARKDOWN_LINK_RE.exec(text);
  while (match !== null) {
    const [full, label, href] = match;
    const start = match.index;
    const end = start + full.length;

    if (isSafeHref(href)) {
      if (start > lastIndex) {
        segments.push({ type: "text", text: text.slice(lastIndex, start) });
      }
      segments.push({ type: "link", label, href: href.trim() });
      lastIndex = end;
    }

    match = MARKDOWN_LINK_RE.exec(text);
  }

  if (lastIndex === 0) {
    return [{ type: "text", text }];
  }
  if (lastIndex < text.length) {
    segments.push({ type: "text", text: text.slice(lastIndex) });
  }
  return segments;
}

/** Returns true if `text` contains at least one safe Markdown link. */
export function hasMarkdownLinks(text: string): boolean {
  if (!text || !text.includes("[") || !text.includes("](")) return false;
  return parseMarkdownLinks(text).some((seg) => seg.type === "link");
}

/** Extracts all safe Markdown links from `text`. */
export function extractMarkdownLinks(
  text: string
): Array<{ label: string; href: string }> {
  return parseMarkdownLinks(text)
    .filter(
      (seg): seg is Extract<InlineLinkSegment, { type: "link" }> =>
        seg.type === "link"
    )
    .map(({ label, href }) => ({ label, href }));
}

/** Strips safe Markdown link syntax `[label](href)` down to plain `label` text. */
export function stripMarkdownLinks(text: string): string {
  if (!text || !text.includes("[") || !text.includes("](")) return text;
  return parseMarkdownLinks(text)
    .map((seg) => (seg.type === "link" ? seg.label : seg.text))
    .join("");
}

/** Finds a Markdown link `[label](href)` enclosing or overlapping `[selStart, selEnd]`. */
export function findEnclosingMarkdownLink(
  text: string,
  selStart: number,
  selEnd: number
): EnclosingMarkdownLink | null {
  if (!text || !text.includes("[") || !text.includes("](")) return null;
  MARKDOWN_LINK_RE.lastIndex = 0;
  let match = MARKDOWN_LINK_RE.exec(text);
  while (match !== null) {
    const [full, label, href] = match;
    const fullStart = match.index;
    const fullEnd = fullStart + full.length;
    if (
      isSafeHref(href) &&
      selStart >= fullStart &&
      selEnd <= fullEnd
    ) {
      return { fullStart, fullEnd, label, href: href.trim() };
    }
    match = MARKDOWN_LINK_RE.exec(text);
  }
  return null;
}

/** Wraps `[start, end]` in a Markdown link `[label](href)` or updates an enclosing link. */
export function applyMarkdownLinkToRange(
  text: string,
  start: number,
  end: number,
  href: string
): { nextValue: string; nextStart: number; nextEnd: number } {
  const existing = findEnclosingMarkdownLink(text, start, end);
  if (existing) {
    const replacement = `[${existing.label}](${href})`;
    const nextValue =
      text.slice(0, existing.fullStart) +
      replacement +
      text.slice(existing.fullEnd);
    return {
      nextValue,
      nextStart: existing.fullStart,
      nextEnd: existing.fullStart + replacement.length,
    };
  }

  const rawSelected = text.slice(start, end);
  const leadingSpaces = rawSelected.match(/^\s*/)?.[0] ?? "";
  const trailingSpaces = rawSelected.match(/\s*$/)?.[0] ?? "";
  const innerStart = start + leadingSpaces.length;
  const innerEnd = Math.max(innerStart, end - trailingSpaces.length);
  const label = text
    .slice(innerStart, innerEnd)
    .replace(/[\r\n]+/g, " ")
    .replace(/\]/g, ")");

  const replacement = `[${label}](${href})`;
  const nextValue =
    text.slice(0, innerStart) + replacement + text.slice(innerEnd);
  return {
    nextValue,
    nextStart: innerStart,
    nextEnd: innerStart + replacement.length,
  };
}

/** Removes an enclosing Markdown link around `[start, end]`, restoring plain label text. */
export function removeMarkdownLinkAtRange(
  text: string,
  start: number,
  end: number
): { nextValue: string; nextStart: number; nextEnd: number } | null {
  const existing = findEnclosingMarkdownLink(text, start, end);
  if (!existing) return null;
  const nextValue =
    text.slice(0, existing.fullStart) +
    existing.label +
    text.slice(existing.fullEnd);
  return {
    nextValue,
    nextStart: existing.fullStart,
    nextEnd: existing.fullStart + existing.label.length,
  };
}

/** Sets a controlled `<input>` or `<textarea>` value via its native setter and dispatches `input`. */
export function setNativeInputValue(
  el: HTMLInputElement | HTMLTextAreaElement,
  nextValue: string
): void {
  const proto =
    el instanceof HTMLTextAreaElement
      ? HTMLTextAreaElement.prototype
      : HTMLInputElement.prototype;
  const setter = Object.getOwnPropertyDescriptor(proto, "value")?.set;
  if (setter) {
    setter.call(el, nextValue);
  } else {
    el.value = nextValue;
  }
  el.dispatchEvent(new Event("input", { bubbles: true }));
}

const INPUT_MIRROR_STYLE_PROPS = [
  "boxSizing",
  "width",
  "fontFamily",
  "fontSize",
  "fontWeight",
  "fontStyle",
  "letterSpacing",
  "textTransform",
  "textIndent",
  "lineHeight",
  "paddingTop",
  "paddingRight",
  "paddingBottom",
  "paddingLeft",
  "borderTopWidth",
  "borderRightWidth",
  "borderBottomWidth",
  "borderLeftWidth",
  "tabSize",
] as const;

/** Measures the viewport bounding rect of a selection or caret range inside an `<input>` or `<textarea>`. */
export function measureInputSelectionRect(
  el: HTMLInputElement | HTMLTextAreaElement,
  start: number,
  end: number
): { top: number; bottom: number; left: number; width: number } {
  const elRect = el.getBoundingClientRect();
  if (typeof window === "undefined") {
    return {
      top: elRect.top,
      bottom: elRect.bottom,
      left: elRect.left,
      width: elRect.width,
    };
  }

  const mirror = document.createElement("div");
  const computed = window.getComputedStyle(el);
  mirror.style.position = "fixed";
  mirror.style.visibility = "hidden";
  mirror.style.pointerEvents = "none";
  mirror.style.top = `${elRect.top}px`;
  mirror.style.left = `${elRect.left}px`;
  mirror.style.overflow = "hidden";
  mirror.style.whiteSpace =
    el instanceof HTMLTextAreaElement ? "pre-wrap" : "pre";
  mirror.style.wordWrap =
    el instanceof HTMLTextAreaElement ? "break-word" : "normal";

  for (const prop of INPUT_MIRROR_STYLE_PROPS) {
    mirror.style[prop] = computed[prop];
  }

  const value = el.value;
  const beforeNode = document.createTextNode(value.slice(0, start));
  const selectedSpan = document.createElement("span");
  selectedSpan.textContent = value.slice(start, end) || "\u200B";
  const afterNode = document.createTextNode(value.slice(end));

  mirror.append(beforeNode, selectedSpan, afterNode);
  document.body.appendChild(mirror);
  mirror.scrollTop = el.scrollTop;
  mirror.scrollLeft = el.scrollLeft;

  const spanRect = selectedSpan.getBoundingClientRect();
  document.body.removeChild(mirror);

  const clampedTop = Math.max(
    elRect.top,
    Math.min(spanRect.top, elRect.bottom - 16)
  );
  const clampedBottom = Math.max(
    clampedTop + 16,
    Math.min(spanRect.bottom, elRect.bottom)
  );
  const clampedLeft = Math.max(
    elRect.left,
    Math.min(spanRect.left, elRect.right - 8)
  );
  const clampedRight = Math.max(
    clampedLeft + 8,
    Math.min(spanRect.right, elRect.right)
  );

  return {
    top: clampedTop,
    bottom: clampedBottom,
    left: clampedLeft,
    width: clampedRight - clampedLeft,
  };
}
