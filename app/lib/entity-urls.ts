const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const TRAILING_UUID_RE =
  /-([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i;
const FALLBACK_ID_RE = /^id-[a-z0-9]+-[a-z0-9]{6}$/i;
const TRAILING_FALLBACK_ID_RE = /-(id-[a-z0-9]+-[a-z0-9]{6})$/i;
const INLINE_MD_LINK_RE = /\[([^\]\n]+)\]\([^)\s]+\)/g;

function safeDecodeSegment(raw: string): string {
  try {
    return decodeURIComponent(raw);
  } catch {
    return raw;
  }
}

/** Converts a document, task, project, database, or account name into a clean URL slug without `--`. */
export function slugifyEntityName(
  raw?: string | null,
  maxLength = 48
): string {
  if (!raw) return "";
  const stripped = raw
    .replace(INLINE_MD_LINK_RE, "$1")
    .replace(/<[^>]*>/g, " ")
    .normalize("NFKD")
    .replace(/\p{M}+/gu, "")
    .toLowerCase();

  const joined = (stripped.match(/[\p{L}\p{N}]+/gu) ?? []).join("-");
  if (!joined) return "";
  if (joined.length <= maxLength) return joined;

  const sliced = joined.slice(0, maxLength).replace(/-+$/g, "");
  const lastHyphen = sliced.lastIndexOf("-");
  return lastHyphen >= 12 ? sliced.slice(0, lastHyphen) : sliced;
}

/**
 * Formats `<name-slug>-<id>` for UUID / `createId()` IDs (or `<name-slug>--<id>` for custom seed IDs)
 * so the beginning of any URL segment reveals the item name while preserving the unique ID.
 */
export function formatSlugId(
  name: string | undefined | null,
  id: string,
  fallbackSlug = "untitled"
): string {
  const cleanId = id.trim();
  if (!cleanId) return "";
  const slug = slugifyEntityName(name) || slugifyEntityName(fallbackSlug);
  if (!slug) return cleanId;
  if (UUID_RE.test(cleanId) || FALLBACK_ID_RE.test(cleanId)) {
    return `${slug}-${cleanId}`;
  }
  return `${slug}--${cleanId}`;
}

/**
 * Extracts the underlying unique entity ID from either a `<slug>-<id>` / `<slug>--<id>` segment
 * or a legacy bare `<id>` segment.
 */
export function extractEntityId(rawParam?: string | null): string {
  if (!rawParam) return "";
  const decoded = safeDecodeSegment(rawParam).trim();
  if (!decoded) return "";

  if (UUID_RE.test(decoded) || FALLBACK_ID_RE.test(decoded)) {
    return decoded;
  }

  const doubleDashIdx = decoded.indexOf("--");
  if (doubleDashIdx !== -1) {
    const after = decoded.slice(doubleDashIdx + 2).trim();
    if (after) return after;
  }

  const uuidMatch = TRAILING_UUID_RE.exec(decoded);
  if (uuidMatch) return uuidMatch[1];

  const fallbackMatch = TRAILING_FALLBACK_ID_RE.exec(decoded);
  if (fallbackMatch) return fallbackMatch[1];

  return decoded;
}

export function extractDocIdFromPathname(
  pathname?: string | null
): string | null {
  if (!pathname || !pathname.startsWith("/docs/") || pathname.startsWith("/docs/db/")) {
    return null;
  }
  const segment = pathname.slice("/docs/".length).split("/")[0] ?? "";
  const id = extractEntityId(segment);
  return id || null;
}

export function extractDatabaseIdFromPathname(
  pathname?: string | null
): string | null {
  if (!pathname || !pathname.startsWith("/docs/db/")) return null;
  const segment = pathname.slice("/docs/db/".length).split("/")[0] ?? "";
  const id = extractEntityId(segment);
  return id || null;
}

export function extractFinanceAccountIdFromPathname(
  pathname?: string | null
): string | null {
  if (!pathname || !pathname.startsWith("/finance/")) return null;
  const segment = pathname.slice("/finance/".length).split("/")[0] ?? "";
  const id = extractEntityId(segment);
  return id || null;
}

export function extractTodoProjectIdFromPathname(
  pathname?: string | null
): string | null {
  if (!pathname || !pathname.startsWith("/todos/project/")) return null;
  const segment = pathname.slice("/todos/project/".length).split("/")[0] ?? "";
  const id = extractEntityId(segment);
  return id || null;
}

export function extractAssetProjectIdFromPathname(
  pathname?: string | null
): string | null {
  if (!pathname || !pathname.startsWith("/assets/")) return null;
  const segment = pathname.slice("/assets/".length).split("/")[0] ?? "";
  const id = extractEntityId(segment);
  return id || null;
}

export function extractAssetIdFromPathname(
  pathname?: string | null
): string | null {
  if (!pathname || !pathname.startsWith("/assets/")) return null;
  const parts = pathname.slice("/assets/".length).split("/").filter(Boolean);
  if (parts.length < 2) return null;
  const id = extractEntityId(parts[1] ?? "");
  return id || null;
}

/** Compares two pathnames by logical target entity so title slug updates don't break active route matching. */
export function isSameLogicalPathname(
  a?: string | null,
  b?: string | null
): boolean {
  if (!a || !b) return a === b;
  if (a === b) return true;

  const docA = extractDocIdFromPathname(a);
  const docB = extractDocIdFromPathname(b);
  if (docA || docB) return docA !== null && docA === docB;

  const dbA = extractDatabaseIdFromPathname(a);
  const dbB = extractDatabaseIdFromPathname(b);
  if (dbA || dbB) return dbA !== null && dbA === dbB;

  const finA = extractFinanceAccountIdFromPathname(a);
  const finB = extractFinanceAccountIdFromPathname(b);
  if (finA || finB) return finA !== null && finA === finB;

  const projA = extractTodoProjectIdFromPathname(a);
  const projB = extractTodoProjectIdFromPathname(b);
  if (projA || projB) return projA !== null && projA === projB;

  const assetA = extractAssetIdFromPathname(a);
  const assetB = extractAssetIdFromPathname(b);
  if (assetA || assetB) return assetA !== null && assetA === assetB;

  const assetProjA = extractAssetProjectIdFromPathname(a);
  const assetProjB = extractAssetProjectIdFromPathname(b);
  if (assetProjA || assetProjB) {
    return assetProjA !== null && assetProjA === assetProjB;
  }

  return false;
}

/** Builds `/docs/<title-slug>-<id>` (with optional `#block-<blockId>`). */
export function buildDocHref(
  doc: { id: string; title?: string | null },
  blockHashId?: string | null
): string {
  const seg = encodeURIComponent(formatSlugId(doc.title, doc.id, "untitled"));
  return blockHashId ? `/docs/${seg}#block-${blockHashId}` : `/docs/${seg}`;
}

/** Builds `/docs/db/<title-slug>-<id>` (with optional `?view=<view-slug>-<viewId>`). */
export function buildDatabaseHref(
  db: { id: string; title?: string | null },
  view?: { id: string; name?: string | null } | string | null
): string {
  const seg = encodeURIComponent(formatSlugId(db.title, db.id, "database"));
  const base = `/docs/db/${seg}`;
  if (!view) return base;
  const viewSlugId =
    typeof view === "string"
      ? view.trim()
      : formatSlugId(view.name, view.id, "view");
  return viewSlugId ? `${base}?view=${encodeURIComponent(viewSlugId)}` : base;
}

/** Builds `/finance/<account-slug>-<id>` (with optional `?tx=<tx-slug>-<txId>`). */
export function buildFinanceAccountHref(
  account: { id: string; name?: string | null },
  tx?: { id: string; name?: string | null } | string | null
): string {
  const seg = encodeURIComponent(
    formatSlugId(account.name, account.id, "untitled-account")
  );
  const base = `/finance/${seg}`;
  if (!tx) return base;
  const txSlugId =
    typeof tx === "string"
      ? tx.trim()
      : formatSlugId(tx.name, tx.id, "transaction");
  return txSlugId ? `${base}?tx=${encodeURIComponent(txSlugId)}` : base;
}

/** Builds `/assets/<project-slug>-<id>`. */
export function buildAssetProjectHref(project: {
  id: string;
  name?: string | null;
}): string {
  const seg = encodeURIComponent(
    formatSlugId(project.name, project.id, "untitled-project")
  );
  return `/assets/${seg}`;
}

/** Builds `/assets/<project-slug>-<projectId>/<asset-slug>-<assetId>`. */
export function buildAssetDetailHref(
  project: { id: string; name?: string | null },
  asset: { id: string; name?: string | null }
): string {
  const projSeg = encodeURIComponent(
    formatSlugId(project.name, project.id, "untitled-project")
  );
  const assetSeg = encodeURIComponent(
    formatSlugId(asset.name, asset.id, "untitled-asset")
  );
  return `/assets/${projSeg}/${assetSeg}`;
}

/** Builds `/todos/project/<project-slug>-<id>` with optional `section` and `task` query params. */
export function buildTodoProjectSlugHref(
  project: { id: string; name?: string | null },
  options?: {
    section?: { id: string; name?: string | null } | string | null;
    task?: { id: string; title?: string | null } | string | null;
  }
): string {
  const seg = encodeURIComponent(
    formatSlugId(project.name, project.id, "untitled-project")
  );
  const params = new URLSearchParams();
  if (options?.section) {
    const secVal =
      typeof options.section === "string"
        ? options.section.trim()
        : formatSlugId(options.section.name, options.section.id, "section");
    if (secVal) params.set("section", secVal);
  }
  if (options?.task) {
    const taskVal =
      typeof options.task === "string"
        ? options.task.trim()
        : formatSlugId(options.task.title, options.task.id, "untitled-task");
    if (taskVal) params.set("task", taskVal);
  }
  const qs = params.toString();
  return qs ? `/todos/project/${seg}?${qs}` : `/todos/project/${seg}`;
}

/** Builds a shareable URL path for an individual Todo task (in its project or Inbox) with `<task-slug>-<taskId>`. */
export function buildTodoTaskHref(
  task: {
    id: string;
    title?: string | null;
    projectId?: string | null;
  },
  project?: { id: string; name?: string | null } | null,
  section?: { id: string; name?: string | null } | null
): string {
  if (task.projectId && project) {
    return buildTodoProjectSlugHref(project, { section, task });
  }
  const params = new URLSearchParams();
  if (section) {
    params.set("section", formatSlugId(section.name, section.id, "section"));
  }
  params.set("task", formatSlugId(task.title, task.id, "untitled-task"));
  return `/todos/inbox?${params.toString()}`;
}
