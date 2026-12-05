import type React from "react";
import { duplicateBlocksWithFreshIds } from "../../lib/docs-storage";
import { createId, type DocBlock } from "../../lib/docs-utils";

export function placeCaretAtStart(el: HTMLElement) {
  el.focus();
  const selection = window.getSelection();
  if (!selection) return;
  const range = document.createRange();
  range.setStart(el, 0);
  range.collapse(true);
  selection.removeAllRanges();
  selection.addRange(range);
}

export function placeCaretAtEnd(el: HTMLElement) {
  el.focus();
  const selection = window.getSelection();
  if (!selection) return;
  const range = document.createRange();
  if (el.childNodes.length === 0) {
    range.setStart(el, 0);
    range.collapse(true);
  } else {
    range.selectNodeContents(el);
    range.collapse(false);
  }
  selection.removeAllRanges();
  selection.addRange(range);
}

/** Removes empty inline formatting wrappers while preserving <br> and non-empty nodes. */
function stripEmptyInlineElements(root: ParentNode) {
  for (const child of Array.from(root.childNodes)) {
    if (child.nodeType !== Node.ELEMENT_NODE) continue;
    const element = child as Element;
    if (element.tagName === "BR") continue;
    stripEmptyInlineElements(element);
    const hasText = (element.textContent ?? "").length > 0;
    const hasVoidContent = Boolean(element.querySelector("br, img"));
    if (!hasText && !hasVoidContent) {
      element.remove();
    }
  }
}

/**
 * Splits a rich contentEditable block's DOM at the active selection/caret.
 * Any non-collapsed selection is removed before splitting.
 * Returns sanitized before/after HTML, or null if the selection is outside `el`.
 */
export function splitEditableContentAtCaret(
  el: HTMLElement,
  sanitize: (html: string) => string
): { beforeHtml: string; afterHtml: string } | null {
  const selection = window.getSelection();
  if (!selection || selection.rangeCount === 0) return null;

  const caretRange = selection.getRangeAt(0);
  if (
    !el.contains(caretRange.startContainer) ||
    !el.contains(caretRange.endContainer)
  ) {
    return null;
  }

  const workingRange = caretRange.cloneRange();
  if (!workingRange.collapsed) {
    workingRange.deleteContents();
  }

  const afterRange = document.createRange();
  afterRange.setStart(workingRange.endContainer, workingRange.endOffset);
  afterRange.setEnd(el, el.childNodes.length);
  const afterFragment = afterRange.extractContents();

  stripEmptyInlineElements(el);
  stripEmptyInlineElements(afterFragment);

  const afterContainer = document.createElement("div");
  afterContainer.appendChild(afterFragment);

  const normalizeHtml = (rawHtml: string, container: ParentNode): string => {
    const sanitized = sanitize(rawHtml);
    if (
      sanitized === "<br>" ||
      sanitized === "\n" ||
      ((container.textContent ?? "").length === 0 &&
        !container.querySelector("a, img"))
    ) {
      return "";
    }
    return sanitized;
  };

  const beforeHtml = normalizeHtml(el.innerHTML, el);
  const afterHtml = normalizeHtml(afterContainer.innerHTML, afterContainer);

  el.innerHTML = beforeHtml;
  return { beforeHtml, afterHtml };
}

/** Returns true when the collapsed caret is at the very beginning of `el`. */
export function isCaretAtStart(el: HTMLElement): boolean {
  const selection = window.getSelection();
  if (!selection || selection.rangeCount === 0 || !selection.isCollapsed) {
    return false;
  }
  const caretRange = selection.getRangeAt(0);
  if (!el.contains(caretRange.startContainer)) return false;

  const beforeRange = document.createRange();
  beforeRange.setStart(el, 0);
  beforeRange.setEnd(caretRange.startContainer, caretRange.startOffset);
  return beforeRange.toString().length === 0;
}

/** Focuses `el` and places a collapsed caret at the exact plain-text character offset. */
export function placeCaretAtTextOffset(el: HTMLElement, targetOffset: number) {
  el.focus();
  const selection = window.getSelection();
  if (!selection) return;

  if (targetOffset <= 0) {
    const range = document.createRange();
    range.setStart(el, 0);
    range.collapse(true);
    selection.removeAllRanges();
    selection.addRange(range);
    return;
  }

  const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  let remaining = targetOffset;
  let currentNode = walker.nextNode();
  while (currentNode) {
    const len = currentNode.textContent?.length ?? 0;
    if (remaining <= len) {
      const range = document.createRange();
      range.setStart(currentNode, remaining);
      range.collapse(true);
      selection.removeAllRanges();
      selection.addRange(range);
      return;
    }
    remaining -= len;
    currentNode = walker.nextNode();
  }

  placeCaretAtEnd(el);
}

export function isImeConfirming(event: React.KeyboardEvent): boolean {
  return event.nativeEvent.isComposing || event.keyCode === 229;
}

/** Recursively maps blocks (including sub-blocks inside column layouts). */
export function mapBlocksTree(
  blocks: DocBlock[],
  fn: (block: DocBlock) => DocBlock
): DocBlock[] {
  return blocks.map((block) => {
    const mapped = fn(block);
    if (mapped.type === "columns" && Array.isArray(mapped.columns)) {
      return {
        ...mapped,
        columns: mapped.columns.map((col) => mapBlocksTree(col, fn)),
      };
    }
    return mapped;
  });
}

export function findBlockParentList(
  blocks: DocBlock[],
  targetId: string
): DocBlock[] | null {
  for (const b of blocks) {
    if (b.id === targetId) return blocks;
    if (b.type === "columns" && Array.isArray(b.columns)) {
      for (const col of b.columns) {
        const found = findBlockParentList(col, targetId);
        if (found) return found;
      }
    }
  }
  return null;
}

export function mutateBlockListTree(
  blocks: DocBlock[],
  targetId: string,
  mutator: (list: DocBlock[], index: number) => DocBlock[]
): DocBlock[] {
  const idx = blocks.findIndex((b) => b.id === targetId);
  if (idx !== -1) {
    return mutator(blocks, idx);
  }
  return blocks.map((block) => {
    if (block.type !== "columns" || !Array.isArray(block.columns)) return block;
    return {
      ...block,
      columns: block.columns.map((col) =>
        mutateBlockListTree(col, targetId, mutator)
      ),
    };
  });
}

/** Clones a block (and any nested column sub-blocks) with fresh unique IDs. */
export function cloneBlockWithFreshIds(block: DocBlock): DocBlock {
  return duplicateBlocksWithFreshIds([block])[0];
}

/** Moves `sourceId` to the position of `targetId` across top-level blocks and column lists. */
export function moveBlockInTree(
  blocks: DocBlock[],
  sourceId: string,
  targetId: string
): DocBlock[] {
  if (sourceId === targetId) return blocks;
  const sourceList = findBlockParentList(blocks, sourceId);
  const targetList = findBlockParentList(blocks, targetId);
  if (!sourceList || !targetList) return blocks;

  if (sourceList === targetList) {
    return mutateBlockListTree(blocks, sourceId, (list, fromIdx) => {
      const toIdx = list.findIndex((b) => b.id === targetId);
      if (toIdx === -1 || fromIdx === toIdx) return list;
      const copy = [...list];
      const [moved] = copy.splice(fromIdx, 1);
      copy.splice(toIdx, 0, moved);
      return copy;
    });
  }

  const sourceBlock = sourceList.find((b) => b.id === sourceId);
  if (!sourceBlock || sourceBlock.type === "columns") return blocks;

  const withoutSource = mutateBlockListTree(blocks, sourceId, (list) => {
    const filtered = list.filter((b) => b.id !== sourceId);
    return filtered.length > 0
      ? filtered
      : [{ id: createId(), type: "paragraph", content: "" }];
  });

  return mutateBlockListTree(withoutSource, targetId, (list, toIdx) => {
    const copy = [...list];
    copy.splice(toIdx, 0, sourceBlock);
    return copy;
  });
}

/** Returns leaf blocks in visual document order (recursing into columns). */
export function flattenSelectableBlocks(blocks: DocBlock[]): DocBlock[] {
  const out: DocBlock[] = [];
  for (const block of blocks) {
    if (block.type === "columns" && Array.isArray(block.columns)) {
      for (const col of block.columns) {
        out.push(...flattenSelectableBlocks(col));
      }
    } else {
      out.push(block);
    }
  }
  return out;
}

/** Removes all blocks whose IDs are in `ids`, keeping at least one paragraph if a list empties. */
export function removeBlocksByIds(
  blocks: DocBlock[],
  ids: ReadonlySet<string>
): { blocks: DocBlock[]; fallbackFocusId: string | null } {
  let fallbackFocusId: string | null = null;

  const filterList = (list: DocBlock[], isRoot: boolean): DocBlock[] => {
    const kept: DocBlock[] = [];
    for (let i = 0; i < list.length; i += 1) {
      const block = list[i];
      if (ids.has(block.id)) {
        if (!fallbackFocusId && kept.length > 0) {
          const prev = kept[kept.length - 1];
          fallbackFocusId =
            prev.type === "columns" && prev.columns?.[0]?.[0]
              ? prev.columns[0][0].id
              : prev.id;
        }
        continue;
      }
      if (block.type === "columns" && Array.isArray(block.columns)) {
        const nextCols = block.columns.map((col) => filterList(col, false));
        kept.push({ ...block, columns: nextCols });
      } else {
        kept.push(block);
      }
    }
    if (kept.length === 0) {
      const fresh: DocBlock = { id: createId(), type: "paragraph", content: "" };
      if (isRoot || !fallbackFocusId) {
        fallbackFocusId = fresh.id;
      }
      return [fresh];
    }
    if (!fallbackFocusId && kept.length > 0) {
      fallbackFocusId = kept[0].id;
    }
    return kept;
  };

  return { blocks: filterList(blocks, true), fallbackFocusId };
}

/** Replaces the first block in `ids` with `replacement` and removes the rest. */
export function replaceBlocksByIds(
  blocks: DocBlock[],
  ids: ReadonlySet<string>,
  replacement: DocBlock[]
): DocBlock[] {
  let inserted = false;

  const transformList = (list: DocBlock[]): DocBlock[] => {
    const out: DocBlock[] = [];
    for (const block of list) {
      if (ids.has(block.id)) {
        if (!inserted) {
          out.push(...replacement);
          inserted = true;
        }
        continue;
      }
      if (block.type === "columns" && Array.isArray(block.columns)) {
        out.push({
          ...block,
          columns: block.columns.map((col) => {
            const nextCol = transformList(col);
            return nextCol.length > 0
              ? nextCol
              : [{ id: createId(), type: "paragraph", content: "" }];
          }),
        });
      } else {
        out.push(block);
      }
    }
    return out;
  };

  const next = transformList(blocks);
  return next.length > 0
    ? next
    : [{ id: createId(), type: "paragraph", content: "" }];
}
