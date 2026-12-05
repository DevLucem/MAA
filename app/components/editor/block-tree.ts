import type React from "react";
import { duplicateBlocksWithFreshIds } from "../../lib/docs-storage";
import { createId, type DocBlock } from "../../lib/docs-utils";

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
