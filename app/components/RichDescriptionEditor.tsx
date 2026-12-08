"use client";

import { useRouter } from "next/navigation";
import {
  type ClipboardEvent,
  type FocusEvent,
  type FormEvent,
  type KeyboardEvent,
  type MouseEvent,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { Icon } from "../assets/icons";
import { createId, isSafeHref, sanitizeInlineHtml } from "../lib/docs-utils";
import { isInternalAppHref } from "../lib/inline-links";
import {
  insertSmartLinkInRichEditor,
  parsePastedStandaloneUrl,
  resolveInternalLinkTitle,
} from "../lib/link-title";
import { useDocs } from "../lib/docs-store";
import { useFinance } from "../lib/finance-store";
import { useTodos } from "../lib/todos-store";
import {
  computeRichBlockNumbers,
  matchRichBlockShortcut,
  parseMarkdownToRichBlocks,
  type RichBlock,
  type RichBlockType,
  serializeRichBlocksToMarkdown,
} from "../lib/rich-markdown";
import { isImeConfirming, placeCaretAtEnd } from "./editor/block-tree";

interface RichDescriptionEditorProps {
  id?: string;
  ariaLabel?: string;
  value: string;
  onChange: (nextMarkdown: string) => void;
  onCommit?: (nextMarkdown: string) => void;
  onSubmitShortcut?: () => void;
  onEscape?: () => void;
  onBeforeNavigate?: () => void;
  placeholder?: string;
  compact?: boolean;
  className?: string;
}

const COMPACT_BLOCK_CLASSES: Record<Exclude<RichBlockType, "divider">, string> =
  {
    paragraph: "text-xs leading-5 text-foreground",
    h1: "pt-1 text-base font-bold leading-snug text-foreground",
    h2: "pt-0.5 text-sm font-semibold leading-snug text-foreground",
    h3: "pt-0.5 text-xs font-semibold leading-snug text-foreground",
    bullet: "text-xs leading-5 text-foreground",
    numbered: "text-xs leading-5 text-foreground",
  };

const STANDARD_BLOCK_CLASSES: Record<
  Exclude<RichBlockType, "divider">,
  string
> = {
  paragraph: "text-sm leading-6 text-foreground",
  h1: "pt-1.5 text-xl font-bold leading-snug tracking-tight text-foreground",
  h2: "pt-1 text-lg font-semibold leading-snug tracking-tight text-foreground",
  h3: "pt-0.5 text-base font-semibold leading-snug text-foreground",
  bullet: "text-sm leading-6 text-foreground",
  numbered: "text-sm leading-6 text-foreground",
};

const BLOCK_PLACEHOLDERS: Partial<Record<RichBlockType, string>> = {
  h1: "Heading 1",
  h2: "Heading 2",
  h3: "Heading 3",
  bullet: "List item",
  numbered: "List item",
};

function stripLeadingCharsFromDom(el: HTMLElement, count: number): string {
  let remaining = count;
  const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  let textNode = walker.nextNode() as Text | null;
  while (textNode && remaining > 0) {
    const len = textNode.data.length;
    if (len <= remaining) {
      textNode.data = "";
      remaining -= len;
    } else {
      textNode.data = textNode.data.slice(remaining);
      remaining = 0;
    }
    textNode = walker.nextNode() as Text | null;
  }
  const clean = sanitizeInlineHtml(el.innerHTML).replace(
    /^(?:<br\s*\/?>)+/i,
    ""
  );
  el.innerHTML = clean;
  return clean;
}

function isSelectionAtStart(el: HTMLElement): boolean {
  const sel = window.getSelection();
  if (!sel || !sel.isCollapsed || sel.rangeCount === 0) return false;
  const range = sel.getRangeAt(0);
  if (!el.contains(range.startContainer)) return false;
  const before = document.createRange();
  before.selectNodeContents(el);
  before.setEnd(range.startContainer, range.startOffset);
  return before.toString().length === 0;
}

function splitHtmlAtCaret(el: HTMLElement): { before: string; after: string } | null {
  const sel = window.getSelection();
  if (!sel || sel.rangeCount === 0) return null;
  const range = sel.getRangeAt(0);
  if (!el.contains(range.startContainer)) return null;

  const afterRange = document.createRange();
  afterRange.selectNodeContents(el);
  afterRange.setStart(range.endContainer, range.endOffset);
  const afterFragment = afterRange.extractContents();

  const afterBox = document.createElement("div");
  afterBox.appendChild(afterFragment);

  if (!range.collapsed) {
    range.deleteContents();
  }

  const before = sanitizeInlineHtml(el.innerHTML);
  const after = sanitizeInlineHtml(afterBox.innerHTML);
  el.innerHTML = before;
  return { before, after };
}

interface RichBlockRowProps {
  block: RichBlock;
  isFirst: boolean;
  inputId?: string;
  ariaLabel?: string;
  placeholder?: string;
  compact: boolean;
  syncVersion: number;
  numberLabel?: number;
  onRegisterRef: (id: string, el: HTMLDivElement | null) => void;
  onBeforeInputBlock: (id: string, event: FormEvent<HTMLDivElement>) => void;
  onInputBlock: (id: string, el: HTMLDivElement) => void;
  onKeyDownBlock: (id: string, event: KeyboardEvent<HTMLDivElement>) => void;
  onPasteBlock: (id: string, event: ClipboardEvent<HTMLDivElement>) => void;
  onRemoveDivider: (id: string) => void;
  onLinkClick: (event: MouseEvent<HTMLDivElement>) => void;
}

function RichBlockRow({
  block,
  isFirst,
  inputId,
  ariaLabel,
  placeholder,
  compact,
  syncVersion,
  numberLabel,
  onRegisterRef,
  onBeforeInputBlock,
  onInputBlock,
  onKeyDownBlock,
  onPasteBlock,
  onRemoveDivider,
  onLinkClick,
}: RichBlockRowProps) {
  const editableRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    onRegisterRef(block.id, editableRef.current);
    return () => onRegisterRef(block.id, null);
  }, [block.id, onRegisterRef]);

  useEffect(() => {
    const el = editableRef.current;
    if (!el) return;
    if (document.activeElement === el && syncVersion === 0) return;
    if (el.innerHTML !== block.html) {
      el.innerHTML = block.html;
    }
  }, [block.html, block.type, syncVersion]);

  if (block.type === "divider") {
    return (
      <div
        data-rich-block-type="divider"
        className="group/divider flex items-center gap-2 py-1.5"
      >
        <hr className="flex-1 border-border" />
        <button
          type="button"
          aria-label="Remove horizontal line"
          title="Remove horizontal line"
          onClick={() => onRemoveDivider(block.id)}
          className="inline-flex size-5 shrink-0 items-center justify-center rounded text-muted opacity-0 transition-opacity group-hover/divider:opacity-100 hover:bg-secondary hover:text-foreground focus-visible:opacity-100 focus-visible:outline-2 focus-visible:outline-primary"
        >
          <Icon name="x" className="size-3" />
        </button>
      </div>
    );
  }

  const styleMap = compact ? COMPACT_BLOCK_CLASSES : STANDARD_BLOCK_CLASSES;
  const blockPlaceholder =
    BLOCK_PLACEHOLDERS[block.type] ?? (isFirst ? (placeholder ?? "") : "");

  return (
    <div
      data-rich-block-type={block.type}
      className="flex items-start gap-2 py-0.5"
    >
      {block.type === "bullet" && (
        <span
          aria-hidden="true"
          className={`inline-flex min-w-4 shrink-0 items-center justify-end pe-0.5 select-none ${
            compact ? "h-5" : "h-6"
          }`}
        >
          <span
            className={`rounded-full bg-current ${
              compact ? "size-1" : "size-1.5"
            }`}
          />
        </span>
      )}

      {block.type === "numbered" && (
        <span
          aria-hidden="true"
          className={`min-w-4 shrink-0 text-end font-medium text-muted select-none ${
            compact ? "text-xs leading-5" : "text-sm leading-6"
          }`}
        >
          {numberLabel ?? 1}.
        </span>
      )}

      <div
        ref={editableRef}
        id={isFirst ? inputId : undefined}
        role="textbox"
        aria-multiline="true"
        aria-label={isFirst ? ariaLabel : undefined}
        contentEditable
        suppressContentEditableWarning
        data-linkable="rich"
        data-placeholder={blockPlaceholder}
        onBeforeInput={(e) => onBeforeInputBlock(block.id, e)}
        onInput={(e) => onInputBlock(block.id, e.currentTarget)}
        onKeyDown={(e) => onKeyDownBlock(block.id, e)}
        onPaste={(e) => onPasteBlock(block.id, e)}
        onClick={onLinkClick}
        className={`editor-block min-w-0 flex-1 break-words outline-none ${styleMap[block.type]}`}
      />
    </div>
  );
}

/**
 * Compact Notion-style rich Markdown editor for Finance notes and Todo descriptions.
 * Supports live shortcuts (`#`, `##`, `###`, `- ` bullets, `1. ` numbered lists, `---` horizontal lines)
 * and inline WYSIWYG links via `SelectionLinkToolbar`, while storing portable Markdown strings.
 */
export function RichDescriptionEditor({
  id,
  ariaLabel,
  value,
  onChange,
  onCommit,
  onSubmitShortcut,
  onEscape,
  onBeforeNavigate,
  placeholder = "Add description…",
  compact = false,
  className = "",
}: RichDescriptionEditorProps) {
  const router = useRouter();
  const { docs, databases } = useDocs();
  const { accounts, transactions } = useFinance();
  const { projects, sections, tasks } = useTodos();
  const internalStoresRef = useRef({
    docs,
    databases,
    accounts,
    transactions,
    projects,
    sections,
    tasks,
  });
  useEffect(() => {
    internalStoresRef.current = {
      docs,
      databases,
      accounts,
      transactions,
      projects,
      sections,
      tasks,
    };
  }, [accounts, databases, docs, projects, sections, tasks, transactions]);
  const containerRef = useRef<HTMLDivElement>(null);
  const blockRefs = useRef<Map<string, HTMLDivElement>>(new Map());
  const shiftEnterBlockIdRef = useRef<string | null>(null);
  const pendingFocusRef = useRef<{
    id: string;
    position: "start" | "end";
  } | null>(null);

  const [editorState, setEditorState] = useState<{
    syncedValue: string;
    blocks: RichBlock[];
    syncVersion: number;
  }>(() => ({
    syncedValue: value,
    blocks: parseMarkdownToRichBlocks(value),
    syncVersion: 0,
  }));
  const [isFocused, setIsFocused] = useState(false);

  if (value !== editorState.syncedValue) {
    setEditorState((prev) => ({
      syncedValue: value,
      blocks: parseMarkdownToRichBlocks(value),
      syncVersion: prev.syncVersion + 1,
    }));
  }

  const { blocks, syncVersion } = editorState;

  const blocksRef = useRef(blocks);
  useEffect(() => {
    blocksRef.current = blocks;
  }, [blocks]);

  const numberedMap = useMemo(() => computeRichBlockNumbers(blocks), [blocks]);

  const emitBlocks = useCallback(
    (next: RichBlock[], bumpDomSync = false) => {
      const normalized =
        next.length > 0
          ? next
          : [{ id: createId(), type: "paragraph" as const, html: "" }];
      const markdown = serializeRichBlocksToMarkdown(normalized);
      blocksRef.current = normalized;
      setEditorState((prev) => ({
        syncedValue: markdown,
        blocks: normalized,
        syncVersion: bumpDomSync ? prev.syncVersion + 1 : prev.syncVersion,
      }));
      onChange(markdown);
      return markdown;
    },
    [onChange]
  );

  // Immediately commit when SelectionLinkToolbar applies or removes a link inside this editor
  useEffect(() => {
    const container = containerRef.current;
    if (!container || !onCommit) return;
    const onLinkApplied = () => {
      requestAnimationFrame(() => {
        onCommit(serializeRichBlocksToMarkdown(blocksRef.current));
      });
    };
    container.addEventListener("maa-link-applied", onLinkApplied);
    return () => {
      container.removeEventListener("maa-link-applied", onLinkApplied);
    };
  }, [onCommit]);

  const focusBlock = useCallback(
    (blockId: string, position: "start" | "end" = "end") => {
      const el = blockRefs.current.get(blockId);
      if (!el) {
        pendingFocusRef.current = { id: blockId, position };
        return;
      }
      if (position === "end") {
        placeCaretAtEnd(el);
      } else {
        el.focus();
        const sel = window.getSelection();
        if (sel) {
          const range = document.createRange();
          range.selectNodeContents(el);
          range.collapse(true);
          sel.removeAllRanges();
          sel.addRange(range);
        }
      }
    },
    []
  );

  const registerRef = useCallback(
    (blockId: string, el: HTMLDivElement | null) => {
      if (el) {
        blockRefs.current.set(blockId, el);
        if (pendingFocusRef.current?.id === blockId) {
          const pos = pendingFocusRef.current.position;
          pendingFocusRef.current = null;
          focusBlock(blockId, pos);
        }
      } else {
        blockRefs.current.delete(blockId);
      }
    },
    [focusBlock]
  );

  const handleBeforeInputBlock = useCallback(
    (blockId: string, event: FormEvent<HTMLDivElement>) => {
      const native = event.nativeEvent as InputEvent;
      const inputType = native.inputType;
      if (
        inputType === "insertParagraph" ||
        (inputType === "insertLineBreak" &&
          shiftEnterBlockIdRef.current !== blockId) ||
        (inputType === "insertText" &&
          (native.data === "\n" || native.data === "\r"))
      ) {
        event.preventDefault();
      }
      shiftEnterBlockIdRef.current = null;
    },
    []
  );

  const handleInputBlock = useCallback(
    (blockId: string, el: HTMLDivElement) => {
      const current = blocksRef.current;
      const idx = current.findIndex((b) => b.id === blockId);
      if (idx === -1) return;
      const block = current[idx];

      const rawText = el.textContent ?? "";
      if (
        el.innerHTML === "<br>" ||
        el.innerHTML === "\n" ||
        (rawText.length === 0 && !el.querySelector("a, img"))
      ) {
        el.innerHTML = "";
      }

      if (block.type === "paragraph") {
        const match = matchRichBlockShortcut(rawText);
        if (match) {
          if (match.type === "divider") {
            const nextParagraph: RichBlock = {
              id: createId(),
              type: "paragraph",
              html: "",
            };
            const next = [...current];
            next[idx] = { id: block.id, type: "divider", html: "" };
            const afterExisting = next[idx + 1];
            let focusId = nextParagraph.id;
            if (
              afterExisting &&
              afterExisting.type === "paragraph" &&
              !afterExisting.html
            ) {
              focusId = afterExisting.id;
              emitBlocks(next, true);
              focusBlock(focusId, "start");
            } else {
              next.splice(idx + 1, 0, nextParagraph);
              pendingFocusRef.current = { id: focusId, position: "start" };
              emitBlocks(next, true);
            }
            return;
          }

          const nextHtml = stripLeadingCharsFromDom(el, match.prefixLength);
          const next = [...current];
          next[idx] = {
            id: block.id,
            type: match.type,
            html: nextHtml,
            ...(match.type === "numbered" && match.startNumber
              ? { startNumber: match.startNumber }
              : {}),
          };
          emitBlocks(next);
          // Place caret synchronously so rapid typing right after the prefix is never yanked back.
          focusBlock(block.id, "end");
          return;
        }
      }

      let cleanHtml = sanitizeInlineHtml(el.innerHTML);
      if (el.querySelector("div")) {
        cleanHtml = cleanHtml.replace(/^(?:<br\s*\/?>)+/i, "");
        el.innerHTML = cleanHtml;
        placeCaretAtEnd(el);
      }
      const next = [...current];
      next[idx] = { ...block, html: cleanHtml };
      emitBlocks(next);
    },
    [emitBlocks, focusBlock]
  );

  const handleKeyDownBlock = useCallback(
    (blockId: string, event: KeyboardEvent<HTMLDivElement>) => {
      const current = blocksRef.current;
      const idx = current.findIndex((b) => b.id === blockId);
      if (idx === -1) return;
      const block = current[idx];
      const el = blockRefs.current.get(blockId);

      if (event.key === "Escape" && onEscape) {
        event.preventDefault();
        event.stopPropagation();
        onEscape();
        return;
      }

      if (event.key === "Enter") {
        if (isImeConfirming(event)) return;
        if (event.metaKey || event.ctrlKey) {
          if (onSubmitShortcut) {
            event.preventDefault();
            onSubmitShortcut();
          }
          return;
        }

        if (event.shiftKey) {
          shiftEnterBlockIdRef.current = blockId;
          return;
        }
        shiftEnterBlockIdRef.current = null;
        event.preventDefault();

        const isEmpty = (el?.textContent ?? "").length === 0;
        if (isEmpty && block.type !== "paragraph") {
          if (el) {
            el.innerHTML = "";
          }
          const next = [...current];
          next[idx] = { id: block.id, type: "paragraph", html: "" };
          emitBlocks(next);
          return;
        }

        let beforeHtml = block.html;
        let afterHtml = "";
        if (el && !isEmpty) {
          const split = splitHtmlAtCaret(el);
          if (split) {
            beforeHtml = split.before;
            afterHtml = split.after;
          }
        }

        const nextType: RichBlockType =
          block.type === "bullet" || block.type === "numbered"
            ? block.type
            : "paragraph";
        const newBlock: RichBlock = {
          id: createId(),
          type: nextType,
          html: afterHtml,
        };
        const next = [...current];
        next[idx] = { ...block, html: beforeHtml };
        next.splice(idx + 1, 0, newBlock);
        pendingFocusRef.current = { id: newBlock.id, position: "start" };
        emitBlocks(next, Boolean(afterHtml));
        return;
      }

      if (event.key === "Backspace" && el) {
        const isEmpty = (el.textContent ?? "").length === 0;
        const atStart = isEmpty || isSelectionAtStart(el);
        if (!atStart) return;

        if (block.type !== "paragraph") {
          event.preventDefault();
          const next = [...current];
          next[idx] = { id: block.id, type: "paragraph", html: block.html };
          emitBlocks(next);
          requestAnimationFrame(() => focusBlock(block.id, "start"));
          return;
        }

        if (idx > 0) {
          const prev = current[idx - 1];
          if (prev.type === "divider") {
            event.preventDefault();
            const next = current.filter((_, i) => i !== idx - 1);
            emitBlocks(next);
            requestAnimationFrame(() => focusBlock(block.id, "start"));
            return;
          }

          if (isEmpty) {
            event.preventDefault();
            const next = current.filter((_, i) => i !== idx);
            emitBlocks(next);
            requestAnimationFrame(() => focusBlock(prev.id, "end"));
          }
        }
        return;
      }

      if (event.key === "ArrowUp" && el && isSelectionAtStart(el)) {
        for (let i = idx - 1; i >= 0; i -= 1) {
          if (current[i].type !== "divider") {
            event.preventDefault();
            focusBlock(current[i].id, "end");
            return;
          }
        }
      } else if (event.key === "ArrowDown" && el) {
        const sel = window.getSelection();
        const textLen = (el.textContent ?? "").length;
        if (sel && sel.isCollapsed && (textLen === 0 || sel.anchorOffset >= textLen)) {
          for (let i = idx + 1; i < current.length; i += 1) {
            if (current[i].type !== "divider") {
              event.preventDefault();
              focusBlock(current[i].id, "start");
              return;
            }
          }
        }
      }
    },
    [emitBlocks, focusBlock, onEscape, onSubmitShortcut]
  );

  const handlePasteBlock = useCallback(
    (blockId: string, event: ClipboardEvent<HTMLDivElement>) => {
      event.preventDefault();
      const plain = event.clipboardData.getData("text/plain");
      const current = blocksRef.current;
      const idx = current.findIndex((b) => b.id === blockId);
      if (idx === -1) return;

      if (plain.includes("\n")) {
        const pastedBlocks = parseMarkdownToRichBlocks(plain);
        const target = current[idx];
        const isTargetEmpty =
          target.type === "paragraph" &&
          (blockRefs.current.get(blockId)?.textContent ?? "").trim().length ===
            0;
        const next = [...current];
        if (isTargetEmpty) {
          next.splice(idx, 1, ...pastedBlocks);
        } else {
          next.splice(idx + 1, 0, ...pastedBlocks);
        }
        emitBlocks(next, true);
        const lastEditable = [...pastedBlocks]
          .reverse()
          .find((b) => b.type !== "divider");
        if (lastEditable) {
          pendingFocusRef.current = { id: lastEditable.id, position: "end" };
        }
        return;
      }

      const pastedUrl = parsePastedStandaloneUrl(
        plain,
        typeof window !== "undefined" ? window.location.origin : undefined
      );
      const html = event.clipboardData.getData("text/html");
      const safeHtml = html ? sanitizeInlineHtml(html) : "";
      const el = blockRefs.current.get(blockId);
      if (pastedUrl && el) {
        const htmlPlain = safeHtml
          ? safeHtml.replace(/<[^>]+>/g, "").trim()
          : "";
        const hasCustomHtmlLabel =
          Boolean(safeHtml) &&
          /<a\b/i.test(safeHtml) &&
          htmlPlain.length > 0 &&
          htmlPlain !== plain.trim() &&
          htmlPlain !== pastedUrl.href;
        if (!hasCustomHtmlLabel) {
          const internalTitle = pastedUrl.isInternal
            ? resolveInternalLinkTitle(
                pastedUrl.href,
                internalStoresRef.current
              )
            : null;
          insertSmartLinkInRichEditor(
            el,
            pastedUrl,
            () => handleInputBlock(blockId, el),
            internalTitle
          );
          return;
        }
      }
      if (safeHtml) {
        document.execCommand("insertHTML", false, safeHtml);
      } else {
        document.execCommand("insertText", false, plain);
      }
      if (el) {
        handleInputBlock(blockId, el);
      }
    },
    [emitBlocks, handleInputBlock]
  );

  const handleRemoveDivider = useCallback(
    (dividerId: string) => {
      const current = blocksRef.current;
      const idx = current.findIndex((b) => b.id === dividerId);
      if (idx === -1) return;
      const next = current.filter((b) => b.id !== dividerId);
      emitBlocks(next, true);
      const fallback = next[Math.min(idx, next.length - 1)];
      if (fallback && fallback.type !== "divider") {
        requestAnimationFrame(() => focusBlock(fallback.id, "end"));
      }
    },
    [emitBlocks, focusBlock]
  );

  const handleLinkClick = useCallback(
    (event: MouseEvent<HTMLDivElement>) => {
      if (window.getSelection()?.toString()) return;
      const anchor = (event.target as HTMLElement | null)?.closest("a");
      if (!anchor) return;
      const href = anchor.getAttribute("href");
      if (!href || !isSafeHref(href)) return;
      event.preventDefault();
      event.stopPropagation();
      if (isInternalAppHref(href)) {
        onBeforeNavigate?.();
        router.push(href);
      } else {
        window.open(href, "_blank", "noopener,noreferrer");
      }
    },
    [onBeforeNavigate, router]
  );

  const handleContainerBlur = (event: FocusEvent<HTMLDivElement>) => {
    const nextFocus = event.relatedTarget as Element | null;
    if (nextFocus && containerRef.current?.contains(nextFocus)) return;
    if (nextFocus?.closest("[data-selection-link-toolbar]")) return;
    if (nextFocus?.closest("[data-inline-mention-menu]")) return;
    setIsFocused(false);
    onCommit?.(serializeRichBlocksToMarkdown(blocksRef.current));
  };

  const isEmptySingleParagraph =
    blocks.length === 1 &&
    blocks[0].type === "paragraph" &&
    blocks[0].html.trim().length === 0;

  return (
    <div
      ref={containerRef}
      onFocus={() => setIsFocused(true)}
      onBlur={handleContainerBlur}
      onClick={(event) => {
        if (event.target === containerRef.current) {
          const lastEditable = [...blocks]
            .reverse()
            .find((b) => b.type !== "divider");
          if (lastEditable) {
            focusBlock(lastEditable.id, "end");
          }
        }
      }}
      className={`cursor-text ${className}`}
    >
      <div className="relative space-y-0.5">
        {isEmptySingleParagraph && !isFocused && placeholder && (
          <span
            aria-hidden="true"
            className={`pointer-events-none absolute inset-x-0 top-0.5 select-none text-muted/65 ${
              compact ? "text-xs leading-5" : "text-sm leading-6"
            }`}
          >
            {placeholder}
          </span>
        )}
        {blocks.map((block, index) => (
          <RichBlockRow
            key={block.id}
            block={block}
            isFirst={index === 0}
            inputId={index === 0 ? id : undefined}
            ariaLabel={index === 0 ? ariaLabel : undefined}
            placeholder={placeholder}
            compact={compact}
            syncVersion={syncVersion}
            numberLabel={numberedMap.get(block.id)}
            onRegisterRef={registerRef}
            onBeforeInputBlock={handleBeforeInputBlock}
            onInputBlock={handleInputBlock}
            onKeyDownBlock={handleKeyDownBlock}
            onPasteBlock={handlePasteBlock}
            onRemoveDivider={handleRemoveDivider}
            onLinkClick={handleLinkClick}
          />
        ))}
      </div>
    </div>
  );
}
