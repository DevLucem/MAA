import type { InlineDatabase } from "./database-types";
import type { Doc } from "./docs-utils";
import {
  extractDatabaseIdFromPathname,
  extractDocIdFromPathname,
  extractEntityId,
  extractFinanceAccountIdFromPathname,
  extractTodoProjectIdFromPathname,
} from "./entity-urls";
import {
  accountDisplayName,
  type FinanceAccount,
  type FinanceTransaction,
} from "./finance-utils";
import {
  isInternalAppHref,
  normalizeLinkHref,
  stripMarkdownLinks,
} from "./inline-links";
import {
  getSectionPathLabel,
  projectDisplayName,
  type TodoProject,
  type TodoSection,
  type TodoTask,
} from "./todos-utils";

export interface PastedStandaloneUrl {
  href: string;
  isInternal: boolean;
  /** Original http(s) URL to query `/api/link-title` when external. */
  externalUrl: string | null;
}

export interface InternalTitleStores {
  docs: Doc[];
  databases: InlineDatabase[];
  accounts: FinanceAccount[];
  transactions: FinanceTransaction[];
  projects: TodoProject[];
  sections: TodoSection[];
  tasks: TodoTask[];
}

const EXPLICIT_URL_RE = /^(?:https?:\/\/\S+|\/(?:docs|todos|finance)(?:$|[/?#]\S*))$/i;

/**
 * Recognizes when a pasted clipboard string is a single standalone URL
 * (`https://...`, `http://...`, or an internal `/docs|todos|finance/...` path).
 */
export function parsePastedStandaloneUrl(
  raw: string,
  origin?: string
): PastedStandaloneUrl | null {
  const trimmed = raw.trim();
  if (!trimmed || /\s/.test(trimmed) || !EXPLICIT_URL_RE.test(trimmed)) {
    return null;
  }

  const href = normalizeLinkHref(trimmed, origin);
  if (!href) return null;

  const isInternal = isInternalAppHref(href);
  return {
    href,
    isInternal,
    externalUrl: isInternal ? null : href,
  };
}

/** Sanitizes a fetched page title so it safely fits inside Markdown `[label](href)` syntax. */
export function escapeMarkdownLinkLabel(label: string): string {
  return label
    .replace(/[\r\n]+/g, " ")
    .replace(/\[/g, "(")
    .replace(/\]/g, ")")
    .replace(/\s+/g, " ")
    .trim();
}

/** Compact human-readable fallback label shown while fetching or if a page title cannot be fetched. */
export function formatFallbackLinkLabel(href: string): string {
  const trimmed = href.trim();
  if (isInternalAppHref(trimmed)) {
    return trimmed;
  }
  try {
    const parsed = new URL(trimmed);
    const host = parsed.hostname.replace(/^www\./i, "");
    const path = parsed.pathname === "/" ? "" : parsed.pathname.replace(/\/+$/, "");
    const combined = `${host}${path}`;
    return combined.length > 64 ? `${combined.slice(0, 63)}…` : combined;
  } catch {
    return trimmed;
  }
}

/** Resolves a human-readable title synchronously for internal workspace routes. */
export function resolveInternalLinkTitle(
  href: string,
  stores: InternalTitleStores
): string | null {
  if (!isInternalAppHref(href)) return null;
  let parsed: URL;
  try {
    parsed = new URL(href, "http://local.maa");
  } catch {
    return null;
  }

  const pathname = parsed.pathname;

  const dbId = extractDatabaseIdFromPathname(pathname);
  if (dbId) {
    const db = stores.databases.find((d) => d.id === dbId);
    if (db) return db.title.trim() || "Untitled database";
  }

  const docId = extractDocIdFromPathname(pathname);
  if (docId) {
    const doc = stores.docs.find((d) => d.id === docId);
    if (doc) return stripMarkdownLinks(doc.title).trim() || "Untitled";
  }

  const accountId = extractFinanceAccountIdFromPathname(pathname);
  if (accountId) {
    const rawTx = parsed.searchParams.get("tx");
    if (rawTx) {
      const txId = extractEntityId(rawTx);
      const tx = stores.transactions.find((t) => t.id === txId);
      if (tx) return stripMarkdownLinks(tx.name).trim() || "Untitled transaction";
    }
    const account = stores.accounts.find((a) => a.id === accountId);
    if (account) return accountDisplayName(account);
  }

  const rawTask = parsed.searchParams.get("task");
  if (rawTask) {
    const taskId = extractEntityId(rawTask);
    const task = stores.tasks.find((t) => t.id === taskId);
    if (task) return stripMarkdownLinks(task.title).trim() || "Untitled task";
  }

  const projectId = extractTodoProjectIdFromPathname(pathname);
  const rawSection = parsed.searchParams.get("section");
  if (rawSection) {
    const secId = extractEntityId(rawSection);
    const sec = stores.sections.find((s) => s.id === secId);
    if (sec) {
      const containerSecs = stores.sections.filter(
        (s) => s.projectId === sec.projectId
      );
      return getSectionPathLabel(containerSecs, sec.id) || sec.name;
    }
  }

  if (projectId) {
    const project = stores.projects.find((p) => p.id === projectId);
    if (project) return projectDisplayName(project);
  }

  if (pathname === "/docs") return "Docs";
  if (pathname === "/finance") return "Finance";
  if (pathname === "/todos" || pathname === "/todos/today") return "Todos";
  if (pathname === "/todos/inbox") return "Inbox";

  return null;
}

const clientTitleCache = new Map<string, Promise<string | null>>();

/** Fetches an external page's `<title>` / `og:title` via `/api/link-title`, cached per session. */
export function fetchExternalLinkTitle(url: string): Promise<string | null> {
  const existing = clientTitleCache.get(url);
  if (existing) return existing;

  const promise = fetch(`/api/link-title?url=${encodeURIComponent(url)}`)
    .then(async (res) => {
      if (!res.ok) return null;
      const data = (await res.json()) as { title?: unknown };
      return typeof data.title === "string" && data.title.trim()
        ? data.title.trim()
        : null;
    })
    .catch(() => null);

  clientTitleCache.set(url, promise);
  return promise;
}

let autoLinkCounter = 0;

/**
 * Inserts a smart link into a `contentEditable` rich editor (`EditableBlock` / `RichDescriptionEditor`).
 * - If text is selected, wraps that selection in `<a href="...">` and keeps the selected text.
 * - If caret is collapsed, inserts `<a href="...">fallback</a>` and asynchronously replaces its
 *   text with the fetched page title when available.
 */
export function insertSmartLinkInRichEditor(
  hostEl: HTMLElement,
  pasted: PastedStandaloneUrl,
  onSync: () => void,
  internalTitle?: string | null
): void {
  const selection = window.getSelection();
  if (!selection || selection.rangeCount === 0) return;

  const range = selection.getRangeAt(0);
  if (!hostEl.contains(range.commonAncestorContainer)) return;

  const selectedText = range.toString();
  const hasSelection = selectedText.trim().length > 0;

  const anchor = document.createElement("a");
  anchor.href = pasted.href;
  if (!pasted.isInternal) {
    anchor.target = "_blank";
    anchor.rel = "noopener noreferrer";
  }

  const initialLabel = hasSelection
    ? selectedText
    : internalTitle || formatFallbackLinkLabel(pasted.href);
  anchor.textContent = initialLabel;

  let markerId: string | null = null;
  if (!hasSelection && pasted.externalUrl) {
    autoLinkCounter += 1;
    markerId = `lt-${Date.now()}-${autoLinkCounter}`;
    anchor.setAttribute("data-auto-title-id", markerId);
  }

  range.deleteContents();
  range.insertNode(anchor);

  const afterRange = document.createRange();
  afterRange.setStartAfter(anchor);
  afterRange.collapse(true);
  selection.removeAllRanges();
  selection.addRange(afterRange);

  onSync();

  if (markerId && pasted.externalUrl) {
    const targetMarker = markerId;
    const expectedFallback = initialLabel;
    const targetHref = pasted.href;
    void fetchExternalLinkTitle(pasted.externalUrl).then((fetchedTitle) => {
      if (!fetchedTitle || !hostEl.isConnected) return;
      let liveAnchor = hostEl.querySelector<HTMLAnchorElement>(
        `a[data-auto-title-id="${targetMarker}"]`
      );
      if (!liveAnchor) {
        const anchors = Array.from(hostEl.querySelectorAll<HTMLAnchorElement>("a"));
        liveAnchor =
          anchors.find(
            (a) =>
              (a.getAttribute("href") === targetHref || a.href === targetHref) &&
              a.textContent === expectedFallback
          ) ?? null;
      }
      if (!liveAnchor) return;
      liveAnchor.removeAttribute("data-auto-title-id");
      if (liveAnchor.textContent === expectedFallback) {
        liveAnchor.textContent = fetchedTitle;
        onSync();
      }
    });
  }
}
