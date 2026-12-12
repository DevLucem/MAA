import type { InlineDatabase, PropertyValue } from "./database-types";
import {
  type BlockType,
  createId,
  type Doc,
  type DocBlock,
  isDocDescendant,
  isSafeHref,
  type MoveDocTarget,
  resolveCoverBackground,
  sanitizeInlineHtml,
  type TodoEmbedConfig,
  type TodoEmbedLayout,
  type TodoEmbedRange,
} from "./docs-utils";
import { sanitizeIconValue } from "./icon-utils";
import {
  cloneTableData,
  normalizeTableData,
} from "./table-types";
import {
  clampWhiteboardHeight,
  clampWhiteboardWidth,
  cloneWhiteboardData,
  type WhiteboardBackground,
  type WhiteboardData,
  type WhiteboardItem,
  type WhiteboardPoint,
} from "./whiteboard-types";

export const STORAGE_KEY = "maa-docs-v1";
export const DATABASES_STORAGE_KEY = "maa-databases-v1";

const VALID_BLOCK_TYPES = new Set<BlockType>([
  "paragraph",
  "h1",
  "h2",
  "h3",
  "bullet",
  "numbered",
  "todo",
  "quote",
  "callout",
  "code",
  "divider",
  "database",
  "page-link",
  "columns",
  "bookmark",
  "todo-embed",
  "whiteboard",
  "table",
]);

const VALID_TODO_EMBED_RANGES = new Set<TodoEmbedRange>([
  "all",
  "day",
  "week",
  "month",
]);
const VALID_TODO_EMBED_LAYOUTS = new Set<TodoEmbedLayout>(["list", "board"]);

function normalizeTodoEmbed(raw: unknown): TodoEmbedConfig | undefined {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return undefined;
  const obj = raw as Record<string, unknown>;
  const projectId =
    typeof obj.projectId === "string" && obj.projectId.trim()
      ? obj.projectId.trim()
      : "";
  if (!projectId) return undefined;

  const cfg: TodoEmbedConfig = { projectId };
  if (typeof obj.sectionId === "string" && obj.sectionId.trim()) {
    cfg.sectionId = obj.sectionId.trim();
  }
  if (VALID_TODO_EMBED_RANGES.has(obj.range as TodoEmbedRange)) {
    cfg.range = obj.range as TodoEmbedRange;
  }
  if (VALID_TODO_EMBED_LAYOUTS.has(obj.layout as TodoEmbedLayout)) {
    cfg.layout = obj.layout as TodoEmbedLayout;
  }
  if (obj.fullWidth === true) {
    cfg.fullWidth = true;
  }
  return cfg;
}

const VALID_WHITEBOARD_BACKGROUNDS = new Set<WhiteboardBackground>([
  "dots",
  "grid",
  "blank",
]);

function normalizeWhiteboardItem(raw: unknown): WhiteboardItem | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const obj = raw as Record<string, unknown>;
  const id = typeof obj.id === "string" && obj.id ? obj.id : createId();
  const kind = obj.kind;

  if (kind === "freehand") {
    if (!Array.isArray(obj.points)) return null;
    const points: WhiteboardPoint[] = [];
    for (const pt of obj.points) {
      if (
        pt &&
        typeof pt === "object" &&
        typeof (pt as { x: unknown }).x === "number" &&
        Number.isFinite((pt as { x: number }).x) &&
        typeof (pt as { y: unknown }).y === "number" &&
        Number.isFinite((pt as { y: number }).y)
      ) {
        points.push({
          x: Math.round((pt as { x: number }).x * 10) / 10,
          y: Math.round((pt as { y: number }).y * 10) / 10,
        });
      }
    }
    if (points.length === 0) return null;
    return {
      id,
      kind: "freehand",
      points,
      stroke:
        typeof obj.stroke === "string" && obj.stroke
          ? obj.stroke
          : "currentColor",
      strokeWidth:
        typeof obj.strokeWidth === "number" &&
        Number.isFinite(obj.strokeWidth) &&
        obj.strokeWidth > 0
          ? Math.min(24, obj.strokeWidth)
          : 2.5,
    };
  }

  if (kind === "rectangle" || kind === "ellipse" || kind === "diamond") {
    if (
      typeof obj.x !== "number" ||
      !Number.isFinite(obj.x) ||
      typeof obj.y !== "number" ||
      !Number.isFinite(obj.y) ||
      typeof obj.width !== "number" ||
      !Number.isFinite(obj.width) ||
      typeof obj.height !== "number" ||
      !Number.isFinite(obj.height)
    ) {
      return null;
    }
    return {
      id,
      kind,
      x: obj.x,
      y: obj.y,
      width: obj.width,
      height: obj.height,
      stroke:
        typeof obj.stroke === "string" && obj.stroke
          ? obj.stroke
          : "currentColor",
      fill:
        typeof obj.fill === "string" && obj.fill ? obj.fill : "transparent",
      strokeWidth:
        typeof obj.strokeWidth === "number" &&
        Number.isFinite(obj.strokeWidth) &&
        obj.strokeWidth > 0
          ? Math.min(24, obj.strokeWidth)
          : 2,
    };
  }

  if (kind === "line" || kind === "arrow") {
    if (
      typeof obj.x1 !== "number" ||
      !Number.isFinite(obj.x1) ||
      typeof obj.y1 !== "number" ||
      !Number.isFinite(obj.y1) ||
      typeof obj.x2 !== "number" ||
      !Number.isFinite(obj.x2) ||
      typeof obj.y2 !== "number" ||
      !Number.isFinite(obj.y2)
    ) {
      return null;
    }
    return {
      id,
      kind,
      x1: obj.x1,
      y1: obj.y1,
      x2: obj.x2,
      y2: obj.y2,
      stroke:
        typeof obj.stroke === "string" && obj.stroke
          ? obj.stroke
          : "currentColor",
      strokeWidth:
        typeof obj.strokeWidth === "number" &&
        Number.isFinite(obj.strokeWidth) &&
        obj.strokeWidth > 0
          ? Math.min(24, obj.strokeWidth)
          : 2,
    };
  }

  if (kind === "text") {
    if (
      typeof obj.x !== "number" ||
      !Number.isFinite(obj.x) ||
      typeof obj.y !== "number" ||
      !Number.isFinite(obj.y) ||
      typeof obj.text !== "string"
    ) {
      return null;
    }
    return {
      id,
      kind: "text",
      x: obj.x,
      y: obj.y,
      text: obj.text,
      color:
        typeof obj.color === "string" && obj.color
          ? obj.color
          : "currentColor",
      fontSize:
        typeof obj.fontSize === "number" &&
        Number.isFinite(obj.fontSize) &&
        obj.fontSize >= 10
          ? Math.min(72, Math.round(obj.fontSize))
          : 16,
    };
  }

  return null;
}

function normalizeWhiteboard(raw: unknown): WhiteboardData {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return { items: [] };
  }
  const obj = raw as Record<string, unknown>;
  const items = Array.isArray(obj.items)
    ? obj.items
        .map(normalizeWhiteboardItem)
        .filter((item): item is WhiteboardItem => item !== null)
    : [];

  const data: WhiteboardData = { items };
  if (typeof obj.width === "number" && Number.isFinite(obj.width)) {
    data.width = clampWhiteboardWidth(obj.width);
  }
  if (typeof obj.height === "number" && Number.isFinite(obj.height)) {
    data.height = clampWhiteboardHeight(obj.height);
  }
  if (obj.fullWidth === true) {
    data.fullWidth = true;
  }
  if (
    VALID_WHITEBOARD_BACKGROUNDS.has(obj.background as WhiteboardBackground)
  ) {
    data.background = obj.background as WhiteboardBackground;
  }
  if (typeof obj.panX === "number" && Number.isFinite(obj.panX)) {
    data.panX = Math.round(obj.panX * 10) / 10;
  }
  if (typeof obj.panY === "number" && Number.isFinite(obj.panY)) {
    data.panY = Math.round(obj.panY * 10) / 10;
  }
  if (
    typeof obj.zoom === "number" &&
    Number.isFinite(obj.zoom) &&
    obj.zoom >= 0.25 &&
    obj.zoom <= 3
  ) {
    data.zoom = Math.round(obj.zoom * 100) / 100;
  }
  return data;
}

export interface NormalizeDocOptions {
  /** Skip browser-only DOM HTML sanitization (used on Node server store read/write). */
  preserveHtml?: boolean;
}

export function normalizeBlock(
  raw: unknown,
  options?: NormalizeDocOptions
): DocBlock | null {
  if (!raw || typeof raw !== "object") return null;
  const b = raw as Record<string, unknown>;
  if (b.type === "routine") return null;
  const type = VALID_BLOCK_TYPES.has(b.type as BlockType)
    ? (b.type as BlockType)
    : "paragraph";
  const content =
    typeof b.content === "string"
      ? type === "code" || options?.preserveHtml
        ? b.content
        : sanitizeInlineHtml(b.content)
      : "";

  const normalized: DocBlock = {
    id: typeof b.id === "string" && b.id ? b.id : createId(),
    type,
    content,
  };

  if (type === "todo") {
    normalized.checked = Boolean(b.checked);
  }
  if (
    type === "numbered" &&
    typeof b.startNumber === "number" &&
    Number.isFinite(b.startNumber) &&
    b.startNumber > 1
  ) {
    normalized.startNumber = Math.floor(b.startNumber);
  }
  if (typeof b.indent === "number" && b.indent > 0) {
    normalized.indent = Math.min(3, Math.floor(b.indent));
  }
  if (typeof b.color === "string" && b.color) {
    normalized.color = b.color as DocBlock["color"];
  }
  if (typeof b.calloutIcon === "string" && b.calloutIcon) {
    normalized.calloutIcon = b.calloutIcon;
  }
  if (typeof b.databaseId === "string" && b.databaseId) {
    normalized.databaseId = b.databaseId;
  }
  if (typeof b.linkedDocId === "string" && b.linkedDocId) {
    normalized.linkedDocId = b.linkedDocId;
  }
  if (typeof b.url === "string" && isSafeHref(b.url)) {
    normalized.url = b.url.trim();
  }
  if (typeof b.syncGroupId === "string" && b.syncGroupId) {
    normalized.syncGroupId = b.syncGroupId;
  }
  if (type === "todo-embed") {
    const todoEmbed = normalizeTodoEmbed(b.todoEmbed);
    if (todoEmbed) {
      normalized.todoEmbed = todoEmbed;
    }
  }
  if (type === "whiteboard") {
    normalized.whiteboard = normalizeWhiteboard(b.whiteboard);
  }
  if (type === "table") {
    normalized.table = normalizeTableData(b.table);
  }
  if (type === "columns" && Array.isArray(b.columns)) {
    normalized.columns = b.columns.map((col) =>
      Array.isArray(col)
        ? col
            .map((entry) => normalizeBlock(entry, options))
            .filter((entry): entry is DocBlock => entry !== null)
        : []
    );
  }

  return normalized;
}

export function normalizeProperties(
  raw: unknown
): Record<string, PropertyValue> | undefined {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return undefined;
  const result: Record<string, PropertyValue> = {};
  for (const [key, val] of Object.entries(raw as Record<string, unknown>)) {
    if (
      val === null ||
      typeof val === "string" ||
      typeof val === "number" ||
      typeof val === "boolean"
    ) {
      result[key] = val;
    } else if (
      Array.isArray(val) &&
      val.every((item) => typeof item === "string")
    ) {
      result[key] = val;
    } else if (
      val &&
      typeof val === "object" &&
      "start" in val &&
      typeof (val as { start: unknown }).start === "string"
    ) {
      const dateObj = val as { start: string; end?: unknown };
      result[key] = {
        start: dateObj.start,
        ...(typeof dateObj.end === "string" && dateObj.end
          ? { end: dateObj.end }
          : {}),
      };
    }
  }
  return result;
}

export function normalizeDoc(
  raw: unknown,
  options?: NormalizeDocOptions
): Doc | null {
  if (!raw || typeof raw !== "object") return null;
  const item = raw as Record<string, unknown>;
  if (typeof item.id !== "string" || !item.id) return null;

  const rawBlocks = Array.isArray(item.blocks) ? item.blocks : [];
  const blocks = rawBlocks
    .map((block) => normalizeBlock(block, options))
    .filter((b): b is DocBlock => b !== null);

  const normalizedProps = normalizeProperties(item.properties);
  const docIcon = sanitizeIconValue(item.icon);
  const coverStr =
    typeof item.cover === "string" && resolveCoverBackground(item.cover)
      ? item.cover
      : undefined;

  const normalizedTags = Array.isArray(item.tags)
    ? Array.from(
        new Set(
          item.tags
            .filter((t): t is string => typeof t === "string")
            .map((t) => t.trim().replace(/^#+/, "").toLowerCase())
            .filter(Boolean)
        )
      )
    : [];

  return {
    id: item.id,
    title: typeof item.title === "string" ? item.title : "",
    blocks:
      blocks.length > 0
        ? blocks
        : [{ id: createId(), type: "paragraph", content: "" }],
    createdAt:
      typeof item.createdAt === "string"
        ? item.createdAt
        : "2026-11-21T09:00:00.000Z",
    updatedAt:
      typeof item.updatedAt === "string"
        ? item.updatedAt
        : "2026-11-21T09:00:00.000Z",
    ...(typeof item.parentId === "string" && item.parentId
      ? { parentId: item.parentId }
      : {}),
    ...(typeof item.databaseId === "string" && item.databaseId
      ? { databaseId: item.databaseId }
      : {}),
    ...(normalizedProps ? { properties: normalizedProps } : {}),
    ...(item.favorite ? { favorite: true } : {}),
    ...(docIcon ? { icon: docIcon } : {}),
    ...(coverStr ? { cover: coverStr } : {}),
    ...(item.fullWidth ? { fullWidth: true } : {}),
    ...(item.peekSubPages ? { peekSubPages: true } : {}),
    ...(normalizedTags.length > 0 ? { tags: normalizedTags } : {}),
    ...(typeof item.trashedAt === "string" && item.trashedAt
      ? { trashedAt: item.trashedAt }
      : {}),
  };
}

export function normalizeDatabase(raw: unknown): InlineDatabase | null {
  if (!raw || typeof raw !== "object") return null;
  const db = raw as Record<string, unknown>;
  if (
    typeof db.id !== "string" ||
    !db.id ||
    typeof db.parentDocId !== "string" ||
    !Array.isArray(db.properties) ||
    !Array.isArray(db.views)
  ) {
    return null;
  }
  const dbIcon = sanitizeIconValue(db.icon);
  return {
    id: db.id,
    title: typeof db.title === "string" ? db.title : "Database",
    ...(dbIcon ? { icon: dbIcon } : {}),
    ...(typeof db.description === "string" && db.description
      ? { description: db.description }
      : {}),
    ...(typeof db.locked === "boolean" ? { locked: db.locked } : {}),
    ...(db.fullWidth === true ? { fullWidth: true } : {}),
    ...(typeof db.trashedAt === "string" && db.trashedAt
      ? { trashedAt: db.trashedAt }
      : {}),
    parentDocId: db.parentDocId,
    titlePropertyId:
      typeof db.titlePropertyId === "string" && db.titlePropertyId
        ? db.titlePropertyId
        : "Name",
    properties: db.properties as InlineDatabase["properties"],
    views: db.views as InlineDatabase["views"],
  };
}

export function collectDeletedTree(
  docs: Doc[],
  databases: InlineDatabase[],
  rootDocId: string
): { deletedDocIds: Set<string>; deletedDbIds: Set<string> } {
  const deletedDocIds = new Set<string>([rootDocId]);
  const deletedDbIds = new Set<string>();

  let changed = true;
  while (changed) {
    changed = false;
    for (const db of databases) {
      if (deletedDocIds.has(db.parentDocId) && !deletedDbIds.has(db.id)) {
        deletedDbIds.add(db.id);
        changed = true;
      }
    }
    for (const doc of docs) {
      if (deletedDocIds.has(doc.id)) continue;
      const hitParent = doc.parentId && deletedDocIds.has(doc.parentId);
      const hitDb = doc.databaseId && deletedDbIds.has(doc.databaseId);
      if (hitParent || hitDb) {
        deletedDocIds.add(doc.id);
        changed = true;
      }
    }
  }

  return { deletedDocIds, deletedDbIds };
}

export type BlockChildRef =
  | { kind: "doc"; id: string }
  | { kind: "db"; id: string };

/** Collects ordered unique `linkedDocId`s from `page-link` blocks across a block tree (including columns). */
export function collectPageLinkDocIds(
  blocks: DocBlock[],
  out: string[] = []
): string[] {
  for (const block of blocks) {
    if (
      block.type === "page-link" &&
      block.linkedDocId &&
      !out.includes(block.linkedDocId)
    ) {
      out.push(block.linkedDocId);
    }
    if (block.type === "columns" && Array.isArray(block.columns)) {
      for (const col of block.columns) {
        collectPageLinkDocIds(col, out);
      }
    }
  }
  return out;
}

/** Collects ordered unique child page (`page-link`) and inline database (`database`) references from a block tree. */
export function collectBlockTreeChildRefs(
  blocks: DocBlock[],
  out: BlockChildRef[] = []
): BlockChildRef[] {
  for (const block of blocks) {
    if (
      block.type === "page-link" &&
      block.linkedDocId &&
      !out.some((item) => item.kind === "doc" && item.id === block.linkedDocId)
    ) {
      out.push({ kind: "doc", id: block.linkedDocId });
    } else if (
      block.type === "database" &&
      block.databaseId &&
      !out.some((item) => item.kind === "db" && item.id === block.databaseId)
    ) {
      out.push({ kind: "db", id: block.databaseId });
    }
    if (block.type === "columns" && Array.isArray(block.columns)) {
      for (const col of block.columns) {
        collectBlockTreeChildRefs(col, out);
      }
    }
  }
  return out;
}

function isEmptyUnsyncedParagraph(block: DocBlock): boolean {
  if (block.type !== "paragraph" || block.syncGroupId) return false;
  return block.content.replace(/<[^>]*>/g, "").trim().length === 0;
}

function removePageLinksInList(
  blocks: DocBlock[],
  targetDocIds: ReadonlySet<string>,
  removedOut: DocBlock[],
  ensureNonEmpty: boolean
): { blocks: DocBlock[]; changed: boolean } {
  let listChanged = false;
  const next: DocBlock[] = [];

  for (const block of blocks) {
    if (
      block.type === "page-link" &&
      block.linkedDocId &&
      targetDocIds.has(block.linkedDocId)
    ) {
      removedOut.push(block);
      listChanged = true;
      continue;
    }

    if (block.type === "columns" && Array.isArray(block.columns)) {
      let colsChanged = false;
      const nextCols = block.columns.map((col) => {
        const res = removePageLinksInList(col, targetDocIds, removedOut, true);
        if (res.changed) colsChanged = true;
        return res.blocks;
      });
      if (colsChanged) {
        listChanged = true;
        next.push({ ...block, columns: nextCols });
        continue;
      }
    }

    next.push(block);
  }

  if (!listChanged) {
    return { blocks, changed: false };
  }

  if (ensureNonEmpty && next.length === 0) {
    return {
      blocks: [{ id: createId(), type: "paragraph", content: "" }],
      changed: true,
    };
  }

  return { blocks: next, changed: true };
}

/** Removes any `page-link` blocks targeting `targetDocIds` from a block tree, keeping lists non-empty. */
export function removePageLinkBlocksForIds(
  blocks: DocBlock[],
  targetDocIds: ReadonlySet<string>
): { blocks: DocBlock[]; changed: boolean; removedBlocks: DocBlock[] } {
  const removedBlocks: DocBlock[] = [];
  if (targetDocIds.size === 0) {
    return { blocks, changed: false, removedBlocks };
  }
  const res = removePageLinksInList(blocks, targetDocIds, removedBlocks, true);
  return {
    blocks: res.blocks,
    changed: res.changed,
    removedBlocks,
  };
}

/** Appends a `page-link` block for `childDocId` as the last element of `blocks`, trimming trailing blank paragraphs. */
export function appendPageLinkToBlocks(
  blocks: DocBlock[],
  childDocId: string,
  childTitle: string,
  existingBlock?: DocBlock
): DocBlock[] {
  const { blocks: withoutExisting, removedBlocks } = removePageLinkBlocksForIds(
    blocks,
    new Set([childDocId])
  );
  const template = existingBlock ?? removedBlocks[0];
  const linkBlock: DocBlock = template
    ? {
        ...template,
        type: "page-link",
        linkedDocId: childDocId,
        content: childTitle.trim() || "Untitled",
      }
    : {
        id: createId(),
        type: "page-link",
        linkedDocId: childDocId,
        content: childTitle.trim() || "Untitled",
      };

  const trimmed = [...withoutExisting];
  while (
    trimmed.length > 0 &&
    isEmptyUnsyncedParagraph(trimmed[trimmed.length - 1])
  ) {
    trimmed.pop();
  }

  return [...trimmed, linkBlock];
}

function insertRelativeToPageLinkInList(
  blocks: DocBlock[],
  anchorDocId: string,
  placement: "before" | "after",
  linkBlock: DocBlock
): { blocks: DocBlock[]; inserted: boolean } {
  const idx = blocks.findIndex(
    (b) => b.type === "page-link" && b.linkedDocId === anchorDocId
  );
  if (idx !== -1) {
    const next = [...blocks];
    next.splice(placement === "before" ? idx : idx + 1, 0, linkBlock);
    return { blocks: next, inserted: true };
  }

  for (let i = 0; i < blocks.length; i += 1) {
    const block = blocks[i];
    if (block.type === "columns" && Array.isArray(block.columns)) {
      for (let c = 0; c < block.columns.length; c += 1) {
        const res = insertRelativeToPageLinkInList(
          block.columns[c],
          anchorDocId,
          placement,
          linkBlock
        );
        if (res.inserted) {
          const nextCols = [...block.columns];
          nextCols[c] = res.blocks;
          const next = [...blocks];
          next[i] = { ...block, columns: nextCols };
          return { blocks: next, inserted: true };
        }
      }
    }
  }

  return { blocks, inserted: false };
}

/** Moves or inserts a `page-link` block for `childDocId` immediately before or after `anchorDocId`'s `page-link` block. */
export function insertPageLinkRelativeInBlocks(
  blocks: DocBlock[],
  childDocId: string,
  childTitle: string,
  anchorDocId: string,
  placement: "before" | "after",
  existingBlock?: DocBlock
): DocBlock[] {
  if (childDocId === anchorDocId) return blocks;
  const { blocks: withoutChild, removedBlocks } = removePageLinkBlocksForIds(
    blocks,
    new Set([childDocId])
  );
  const template = existingBlock ?? removedBlocks[0];
  const linkBlock: DocBlock = template
    ? {
        ...template,
        type: "page-link",
        linkedDocId: childDocId,
        content: childTitle.trim() || "Untitled",
      }
    : {
        id: createId(),
        type: "page-link",
        linkedDocId: childDocId,
        content: childTitle.trim() || "Untitled",
      };

  const res = insertRelativeToPageLinkInList(
    withoutChild,
    anchorDocId,
    placement,
    linkBlock
  );
  if (res.inserted) {
    return res.blocks;
  }
  return appendPageLinkToBlocks(withoutChild, childDocId, childTitle, linkBlock);
}

/**
 * Ensures every active non-database sub-page (`doc.parentId && !doc.databaseId`) has a corresponding
 * `page-link` block inside its parent document, and orders sibling sub-pages in `activeDocs`
 * to match the exact order their `page-link` blocks appear in the parent document.
 */
export function reconcileSubpagesWithBlocks(
  activeDocs: Doc[],
  activeDatabases: InlineDatabase[] = []
): { docs: Doc[]; changed: boolean } {
  if (activeDocs.length === 0) {
    return { docs: activeDocs, changed: false };
  }

  const idSet = new Set(activeDocs.map((doc) => doc.id));
  const dbSet = new Set(activeDatabases.map((db) => db.id));
  const childrenByParent = new Map<string, Doc[]>();

  for (const doc of activeDocs) {
    if (doc.databaseId && dbSet.has(doc.databaseId)) continue;
    if (doc.parentId && idSet.has(doc.parentId) && doc.parentId !== doc.id) {
      const list = childrenByParent.get(doc.parentId) ?? [];
      list.push(doc);
      childrenByParent.set(doc.parentId, list);
    }
  }

  if (childrenByParent.size === 0) {
    return { docs: activeDocs, changed: false };
  }

  let changed = false;
  const nextDocs = activeDocs.map((doc) => {
    const children = childrenByParent.get(doc.id);
    if (!children || children.length === 0) return doc;

    const existingLinkedIds = new Set(collectPageLinkDocIds(doc.blocks));
    const missingChildren = children.filter(
      (child) => !existingLinkedIds.has(child.id)
    );
    if (missingChildren.length === 0) return doc;

    let updatedBlocks = doc.blocks;
    for (const child of missingChildren) {
      updatedBlocks = appendPageLinkToBlocks(
        updatedBlocks,
        child.id,
        child.title
      );
    }
    changed = true;
    return { ...doc, blocks: updatedBlocks };
  });

  const docById = new Map(nextDocs.map((doc) => [doc.id, doc]));
  const reordered = [...nextDocs];

  for (const [parentId] of childrenByParent) {
    const parentDoc = docById.get(parentId);
    if (!parentDoc) continue;

    const slotIndices: number[] = [];
    const currentChildren: Doc[] = [];
    for (let i = 0; i < reordered.length; i += 1) {
      const candidate = reordered[i];
      if (
        candidate.parentId === parentId &&
        candidate.id !== parentId &&
        !(candidate.databaseId && dbSet.has(candidate.databaseId))
      ) {
        slotIndices.push(i);
        currentChildren.push(candidate);
      }
    }

    if (currentChildren.length <= 1) continue;

    const orderedLinkedIds = collectPageLinkDocIds(parentDoc.blocks);
    const orderRank = new Map(orderedLinkedIds.map((id, idx) => [id, idx]));
    const sortedChildren = [...currentChildren].sort(
      (a, b) =>
        (orderRank.get(a.id) ?? Number.MAX_SAFE_INTEGER) -
        (orderRank.get(b.id) ?? Number.MAX_SAFE_INTEGER)
    );

    for (let k = 0; k < slotIndices.length; k += 1) {
      if (reordered[slotIndices[k]].id !== sortedChildren[k].id) {
        reordered[slotIndices[k]] = sortedChildren[k];
        changed = true;
      }
    }
  }

  return changed ? { docs: reordered, changed: true } : { docs: activeDocs, changed: false };
}

export function applyMoveDoc(
  prev: Doc[],
  docId: string,
  target: MoveDocTarget,
  activeDatabases: InlineDatabase[] = []
): { next: Doc[]; changed: boolean } {
  const sourceIndex = prev.findIndex((doc) => doc.id === docId);
  if (sourceIndex === -1) return { next: prev, changed: false };
  const sourceDoc = prev[sourceIndex];
  const oldParentId = sourceDoc.parentId;

  const remaining = prev.filter((doc) => doc.id !== docId);
  let nextParentId: string | undefined;
  let insertAt: number;

  if (target.type === "doc") {
    if (isDocDescendant(prev, target.targetId, docId)) {
      return { next: prev, changed: false };
    }
    const targetDoc = prev.find((doc) => doc.id === target.targetId);
    if (!targetDoc) return { next: prev, changed: false };

    nextParentId =
      target.placement === "inside" ? targetDoc.id : targetDoc.parentId;
    const targetIdx = remaining.findIndex((doc) => doc.id === target.targetId);
    if (targetIdx === -1) return { next: prev, changed: false };
    if (target.placement === "inside") {
      let lastChildIdx = targetIdx;
      for (let i = targetIdx + 1; i < remaining.length; i += 1) {
        if (remaining[i].parentId === targetDoc.id) {
          lastChildIdx = i;
        }
      }
      insertAt = lastChildIdx + 1;
    } else {
      insertAt = target.placement === "before" ? targetIdx : targetIdx + 1;
    }
  } else {
    nextParentId = undefined;
    insertAt = target.position === "start" ? 0 : remaining.length;
  }

  const { parentId: _prevParent, ...rest } = sourceDoc;
  void _prevParent;
  const movedDoc: Doc = nextParentId
    ? { ...rest, parentId: nextParentId }
    : rest;

  const draft = [...remaining];
  draft.splice(insertAt, 0, movedDoc);

  let extractedLinkBlock: DocBlock | undefined;
  let blocksChanged = false;
  const now = new Date().toISOString();

  let withParentBlocks = draft.map((doc) => {
    if (oldParentId && doc.id === oldParentId && oldParentId !== nextParentId) {
      const removed = removePageLinkBlocksForIds(
        doc.blocks,
        new Set([docId])
      );
      if (removed.removedBlocks[0]) {
        extractedLinkBlock = removed.removedBlocks[0];
      }
      if (removed.changed) {
        blocksChanged = true;
        return { ...doc, blocks: removed.blocks, updatedAt: now };
      }
    }
    return doc;
  });

  if (nextParentId) {
    withParentBlocks = withParentBlocks.map((doc) => {
      if (doc.id !== nextParentId) return doc;
      const beforeIds = collectPageLinkDocIds(doc.blocks);
      let nextBlocks: DocBlock[];
      if (
        target.type === "doc" &&
        (target.placement === "before" || target.placement === "after")
      ) {
        nextBlocks = insertPageLinkRelativeInBlocks(
          doc.blocks,
          docId,
          sourceDoc.title,
          target.targetId,
          target.placement,
          extractedLinkBlock
        );
      } else {
        nextBlocks = appendPageLinkToBlocks(
          doc.blocks,
          docId,
          sourceDoc.title,
          extractedLinkBlock
        );
      }
      const afterIds = collectPageLinkDocIds(nextBlocks);
      const orderOrCountChanged =
        beforeIds.length !== afterIds.length ||
        beforeIds.some((id, idx) => id !== afterIds[idx]);
      if (orderOrCountChanged) {
        blocksChanged = true;
        return { ...doc, blocks: nextBlocks, updatedAt: now };
      }
      return doc;
    });
  }

  const reconciled = reconcileSubpagesWithBlocks(
    withParentBlocks,
    activeDatabases
  );
  const next = reconciled.docs;

  const changed =
    blocksChanged ||
    reconciled.changed ||
    next.length !== prev.length ||
    next.some(
      (doc, idx) =>
        doc.id !== prev[idx].id || doc.parentId !== prev[idx].parentId
    );

  return changed ? { next, changed: true } : { next: prev, changed: false };
}

export function toggleTodoInBlockList(
  blocks: DocBlock[],
  blockId: string
): DocBlock[] {
  return blocks.map((block) => {
    if (block.id === blockId && block.type === "todo") {
      return { ...block, checked: !block.checked };
    }
    if (block.type === "columns" && Array.isArray(block.columns)) {
      return {
        ...block,
        columns: block.columns.map((col) =>
          toggleTodoInBlockList(col, blockId)
        ),
      };
    }
    return block;
  });
}

export function duplicateBlocksWithFreshIds(blocks: DocBlock[]): DocBlock[] {
  return blocks.map((block) => {
    const nextBlock: DocBlock = {
      ...block,
      id: createId(),
      ...(block.todoEmbed ? { todoEmbed: { ...block.todoEmbed } } : {}),
      ...(block.whiteboard
        ? { whiteboard: cloneWhiteboardData(block.whiteboard) }
        : {}),
      ...(block.table ? { table: cloneTableData(block.table) } : {}),
    };
    delete nextBlock.syncGroupId;
    if (block.columns) {
      nextBlock.columns = block.columns.map(duplicateBlocksWithFreshIds);
    }
    return nextBlock;
  });
}
