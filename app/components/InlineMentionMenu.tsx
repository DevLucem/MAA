"use client";

import { usePathname } from "next/navigation";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import { Icon } from "../assets/icons";
import { useDocs } from "../lib/docs-store";
import {
  buildDatabaseHref,
  buildDocHref,
  buildFinanceAccountHref,
  buildTodoProjectSlugHref,
  extractDocIdFromPathname,
  extractFinanceAccountIdFromPathname,
  extractTodoProjectIdFromPathname,
} from "../lib/entity-urls";
import { useFinance } from "../lib/finance-store";
import {
  accountDisplayName,
  formatMoney,
  transactionNet,
} from "../lib/finance-utils";
import {
  measureInputSelectionRect,
  setNativeInputValue,
  stripMarkdownLinks,
} from "../lib/inline-links";
import {
  collectDocHeadings,
  detectInlineMentionTrigger,
  type MentionTriggerKind,
} from "../lib/inline-mentions";
import { useTodos } from "../lib/todos-store";
import { useWorkspaceTags } from "../lib/use-workspace-tags";
import {
  buildTodoInboxHref,
  buildTodoProjectHref,
  flattenSectionTree,
  getSectionPathLabel,
  projectDisplayName,
} from "../lib/todos-utils";
import { ItemIcon } from "./ItemIcon";

type MentionDomainContext = "docs" | "finance" | "todos" | null;

interface MentionSuggestion {
  id: string;
  label: string;
  badge: string;
  subtitle?: string;
  href: string;
  icon?: string;
  fallbackIcon:
    | "document"
    | "wallet"
    | "hash"
    | "list"
    | "database"
    | "inbox"
    | "tag";
  tagName?: string;
  moveAction?: {
    projectId?: string | null;
    sectionId?: string | null;
  };
  isMoveAction?: boolean;
}

interface RichMentionTarget {
  kind: "rich";
  hostEl: HTMLElement;
  caretRange: Range;
  trigger: MentionTriggerKind;
  triggerOffset: number;
  query: string;
  context: MentionDomainContext;
  anchorRect: { top: number; bottom: number; left: number; width: number };
  portalTarget: HTMLElement;
}

interface MarkdownMentionTarget {
  kind: "markdown";
  inputEl: HTMLInputElement | HTMLTextAreaElement;
  trigger: MentionTriggerKind;
  triggerOffset: number;
  caretOffset: number;
  query: string;
  context: MentionDomainContext;
  isTaskTitle: boolean;
  taskCanMove: boolean;
  taskProjectId: string | null;
  anchorRect: { top: number; bottom: number; left: number; width: number };
  portalTarget: HTMLElement;
}

type ActiveMentionTarget = RichMentionTarget | MarkdownMentionTarget;

function resolveDomainContext(
  el: HTMLElement,
  pathname: string
): MentionDomainContext {
  const attr = el
    .closest<HTMLElement>("[data-mention-context]")
    ?.getAttribute("data-mention-context");
  if (attr === "docs" || attr === "finance" || attr === "todos") {
    return attr;
  }
  if (pathname.startsWith("/finance")) return "finance";
  if (pathname.startsWith("/todos")) return "todos";
  if (pathname.startsWith("/docs")) return "docs";
  return null;
}

function findEnclosingAnchor(node: Node | null, hostEl: HTMLElement): boolean {
  let curr: Node | null = node;
  while (curr && curr !== hostEl) {
    if (curr instanceof HTMLAnchorElement) return true;
    curr = curr.parentNode;
  }
  return false;
}

/** Builds a DOM Range covering the trailing `charCount` UTF-16 code units before `caretRange` inside `hostEl`. */
function buildRangeForTrailingChars(
  hostEl: HTMLElement,
  caretRange: Range,
  charCount: number
): Range | null {
  const endContainer = caretRange.startContainer;
  const endOffset = caretRange.startOffset;

  const walker = document.createTreeWalker(hostEl, NodeFilter.SHOW_TEXT);
  const textNodes: Text[] = [];
  let node = walker.nextNode() as Text | null;
  while (node) {
    textNodes.push(node);
    node = walker.nextNode() as Text | null;
  }

  // Case when caret sits on an Element node (between child nodes).
  let targetEndNode: Text | null = null;
  let targetEndOffset = 0;

  if (endContainer.nodeType === Node.TEXT_NODE) {
    targetEndNode = endContainer as Text;
    targetEndOffset = endOffset;
  } else {
    const beforeRange = document.createRange();
    beforeRange.selectNodeContents(hostEl);
    beforeRange.setEnd(endContainer, endOffset);
    for (let i = textNodes.length - 1; i >= 0; i -= 1) {
      const tn = textNodes[i];
      if (
        beforeRange.comparePoint(tn, tn.data.length) <= 0 ||
        endContainer.contains(tn)
      ) {
        const nodeEndPos = document.createRange();
        nodeEndPos.setStart(tn, tn.data.length);
        nodeEndPos.collapse(true);
        if (
          nodeEndPos.compareBoundaryPoints(Range.START_TO_END, caretRange) <= 0
        ) {
          targetEndNode = tn;
          targetEndOffset = tn.data.length;
          break;
        }
      }
    }
  }

  if (!targetEndNode) return null;

  let remaining = charCount;
  const endIdx = textNodes.indexOf(targetEndNode);
  if (endIdx === -1) return null;

  let startNode: Text = targetEndNode;
  let startOffset = Math.max(0, targetEndOffset - remaining);
  remaining -= targetEndOffset - startOffset;

  for (let i = endIdx - 1; i >= 0 && remaining > 0; i -= 1) {
    const tn = textNodes[i];
    const len = tn.data.length;
    if (len >= remaining) {
      startNode = tn;
      startOffset = len - remaining;
      remaining = 0;
    } else {
      remaining -= len;
    }
  }

  if (remaining > 0) return null;

  const out = document.createRange();
  out.setStart(startNode, startOffset);
  out.setEnd(targetEndNode, targetEndOffset);
  return out;
}

/**
 * Workspace-wide floating mention suggestions for mid-sentence `#` (Pages, Accounts, Projects)
 * and context-aware `/` (Todos Sections, Finance Transactions, Docs Headings/Databases).
 */
export function InlineMentionMenu() {
  const pathname = usePathname();
  const { docs, databases } = useDocs();
  const { accounts, transactions } = useFinance();
  const { projects, sections } = useTodos();
  const { tagEntries } = useWorkspaceTags();

  const [active, setActive] = useState<ActiveMentionTarget | null>(null);
  const [selectionState, setSelectionState] = useState<{
    key: string;
    index: number;
  }>({ key: "", index: 0 });

  const activeRef = useRef<ActiveMentionTarget | null>(null);
  const dismissedRef = useRef<{
    el: HTMLElement;
    triggerOffset: number;
  } | null>(null);

  useEffect(() => {
    activeRef.current = active;
  }, [active]);

  const readCurrentTrigger = useCallback((): ActiveMentionTarget | null => {
    if (typeof document === "undefined") return null;
    const activeEl = document.activeElement;

    if (
      (activeEl instanceof HTMLInputElement ||
        activeEl instanceof HTMLTextAreaElement) &&
      activeEl.dataset.linkable === "markdown" &&
      !activeEl.readOnly &&
      !activeEl.disabled
    ) {
      const start = activeEl.selectionStart;
      const end = activeEl.selectionEnd;
      if (start === null || end === null || start !== end) return null;
      const detected = detectInlineMentionTrigger(activeEl.value.slice(0, start));
      if (!detected) return null;

      if (
        dismissedRef.current?.el === activeEl &&
        dismissedRef.current.triggerOffset === detected.triggerOffset
      ) {
        return null;
      }

      return {
        kind: "markdown",
        inputEl: activeEl,
        trigger: detected.trigger,
        triggerOffset: detected.triggerOffset,
        caretOffset: start,
        query: detected.query,
        context: resolveDomainContext(activeEl, pathname),
        isTaskTitle: activeEl.dataset.taskTitle === "true",
        taskCanMove: activeEl.dataset.taskCanMove === "true",
        taskProjectId: activeEl.dataset.taskProjectId || null,
        anchorRect: measureInputSelectionRect(activeEl, start, start),
        portalTarget: activeEl.closest("dialog") ?? document.body,
      };
    }

    const sel = window.getSelection();
    if (!sel || !sel.isCollapsed || sel.rangeCount === 0) return null;
    const range = sel.getRangeAt(0);
    const startEl =
      range.startContainer.nodeType === Node.ELEMENT_NODE
        ? (range.startContainer as HTMLElement)
        : range.startContainer.parentElement;
    const hostEl = startEl?.closest<HTMLElement>('[data-linkable="rich"]');
    if (!hostEl || !hostEl.isContentEditable) return null;
    if (findEnclosingAnchor(range.startContainer, hostEl)) return null;

    const beforeRange = document.createRange();
    beforeRange.selectNodeContents(hostEl);
    beforeRange.setEnd(range.startContainer, range.startOffset);
    const detected = detectInlineMentionTrigger(beforeRange.toString());
    if (!detected) return null;

    if (
      dismissedRef.current?.el === hostEl &&
      dismissedRef.current.triggerOffset === detected.triggerOffset
    ) {
      return null;
    }

    const rect =
      range.getClientRects()[0] ??
      range.getBoundingClientRect() ??
      hostEl.getBoundingClientRect();
    const fallbackRect =
      rect.width === 0 && rect.height === 0 && rect.top === 0
        ? hostEl.getBoundingClientRect()
        : rect;

    return {
      kind: "rich",
      hostEl,
      caretRange: range.cloneRange(),
      trigger: detected.trigger,
      triggerOffset: detected.triggerOffset,
      query: detected.query,
      context: resolveDomainContext(hostEl, pathname),
      anchorRect: {
        top: fallbackRect.top,
        bottom: fallbackRect.bottom,
        left: fallbackRect.left,
        width: fallbackRect.width,
      },
      portalTarget: hostEl.closest("dialog") ?? document.body,
    };
  }, [pathname]);

  useEffect(() => {
    const sync = () => {
      const next = readCurrentTrigger();
      if (!next) {
        // Reset dismissed state once the caret moves away from the dismissed trigger.
        const currentFocused = document.activeElement;
        if (
          dismissedRef.current &&
          currentFocused !== dismissedRef.current.el
        ) {
          dismissedRef.current = null;
        }
      }
      setActive(next);
    };

    const handleFocusOut = (event: FocusEvent) => {
      const nextFocus = event.relatedTarget as HTMLElement | null;
      if (nextFocus?.closest("[data-inline-mention-menu]")) return;
      dismissedRef.current = null;
      setActive(null);
    };

    document.addEventListener("input", sync, true);
    document.addEventListener("keyup", sync, true);
    document.addEventListener("click", sync, true);
    document.addEventListener("selectionchange", sync);
    document.addEventListener("focusout", handleFocusOut, true);
    window.addEventListener("scroll", sync, true);
    window.addEventListener("resize", sync);

    return () => {
      document.removeEventListener("input", sync, true);
      document.removeEventListener("keyup", sync, true);
      document.removeEventListener("click", sync, true);
      document.removeEventListener("selectionchange", sync);
      document.removeEventListener("focusout", handleFocusOut, true);
      window.removeEventListener("scroll", sync, true);
      window.removeEventListener("resize", sync);
    };
  }, [readCurrentTrigger]);

  const currentDocId = useMemo(
    () => extractDocIdFromPathname(pathname),
    [pathname]
  );

  const currentAccountId = useMemo(
    () => extractFinanceAccountIdFromPathname(pathname),
    [pathname]
  );

  const currentProjectId = useMemo(
    () => extractTodoProjectIdFromPathname(pathname),
    [pathname]
  );

  const candidateItems = useMemo<MentionSuggestion[]>(() => {
    if (!active) return [];

    const inTaskTitle = active.kind === "markdown" && active.isTaskTitle;
    const canMoveTaskProject = inTaskTitle && active.taskCanMove;

    if (active.trigger === "#") {
      const tagItems: MentionSuggestion[] = tagEntries.map((entry) => ({
        id: `tag:${entry.tag}`,
        label: `#${entry.tag}`,
        badge: "Tag",
        subtitle:
          entry.count > 0
            ? `${entry.count} ${entry.count === 1 ? "item" : "items"}`
            : undefined,
        href: "",
        fallbackIcon: "tag" as const,
        tagName: entry.tag,
      }));

      const projectItems: MentionSuggestion[] = [
        ...(canMoveTaskProject
          ? [
              {
                id: "proj:__inbox__",
                label: "Inbox",
                badge: "Move to Inbox",
                href: "/todos/inbox",
                fallbackIcon: "inbox" as const,
                moveAction: { projectId: null },
                isMoveAction: true,
              },
            ]
          : []),
        ...projects
          .filter((p) => !p.trashedAt)
          .map((project) => ({
            id: `proj:${project.id}`,
            label: projectDisplayName(project),
            badge: canMoveTaskProject ? "Move to project" : "Project",
            href: buildTodoProjectSlugHref(project),
            icon: project.icon,
            fallbackIcon: "hash" as const,
            ...(canMoveTaskProject
              ? {
                  moveAction: { projectId: project.id },
                  isMoveAction: true,
                }
              : {}),
          })),
      ];

      const otherEntityItems: MentionSuggestion[] = [
        ...docs
          .filter((d) => !d.trashedAt)
          .map((doc) => ({
            id: `doc:${doc.id}`,
            label: stripMarkdownLinks(doc.title).trim() || "Untitled",
            badge: "Page",
            href: buildDocHref(doc),
            icon: doc.icon,
            fallbackIcon: "document" as const,
          })),
        ...accounts
          .filter((a) => !a.trashedAt)
          .map((account) => ({
            id: `acc:${account.id}`,
            label: accountDisplayName(account),
            badge: "Account",
            href: buildFinanceAccountHref(account),
            icon: account.icon,
            fallbackIcon: "wallet" as const,
          })),
      ];

      return inTaskTitle
        ? [...projectItems, ...tagItems, ...otherEntityItems]
        : [...tagItems, ...otherEntityItems, ...projectItems];
    }

    // Trigger is "/" -> context-specific sub-entities
    if (active.context === "todos") {
      const activeProjects = new Map(
        projects.filter((p) => !p.trashedAt).map((p) => [p.id, p])
      );
      const priorityProjectId: string | null = inTaskTitle
        ? active.taskProjectId
        : currentProjectId;

      const containerSectionsMap = new Map<string, typeof sections>();
      for (const sec of sections) {
        if (sec.projectId !== null && !activeProjects.has(sec.projectId)) {
          continue;
        }
        const key = sec.projectId ?? "__inbox__";
        const list = containerSectionsMap.get(key) ?? [];
        list.push(sec);
        containerSectionsMap.set(key, list);
      }

      const orderedContainerKeys = Array.from(containerSectionsMap.keys()).sort(
        (a, b) => {
          const priorityKey = priorityProjectId ?? "__inbox__";
          const aCur = a === priorityKey ? 0 : 1;
          const bCur = b === priorityKey ? 0 : 1;
          if (aCur !== bCur) return aCur - bCur;
          if (a === "__inbox__") return -1;
          if (b === "__inbox__") return 1;
          return 0;
        }
      );

      const out: MentionSuggestion[] = [];
      for (const key of orderedContainerKeys) {
        const containerSecs = containerSectionsMap.get(key) ?? [];
        const proj = key === "__inbox__" ? undefined : activeProjects.get(key);
        for (const { section: sec } of flattenSectionTree(containerSecs)) {
          const isInbox = sec.projectId === null;
          const isInTaskProject =
            canMoveTaskProject && sec.projectId === active.taskProjectId;
          const isCurrentContainer = sec.projectId === priorityProjectId;
          const containerLabel = isInbox
            ? "Inbox"
            : proj
              ? projectDisplayName(proj)
              : "Project";

          out.push({
            id: `sec:${sec.id}`,
            label: getSectionPathLabel(containerSecs, sec.id),
            badge: isInTaskProject
              ? "Move to section"
              : inTaskTitle
                ? "Link section"
                : "Section",
            subtitle: isCurrentContainer
              ? `${containerLabel} (current)`
              : containerLabel,
            href: isInbox
              ? buildTodoInboxHref(sec)
              : buildTodoProjectHref(proj!, sec),
            ...(proj?.icon ? { icon: proj.icon } : {}),
            fallbackIcon: isInbox ? ("inbox" as const) : ("list" as const),
            ...(isInTaskProject
              ? {
                  moveAction: {
                    projectId: sec.projectId,
                    sectionId: sec.id,
                  },
                  isMoveAction: true,
                }
              : {}),
          });
        }
      }
      return out;
    }

    if (active.context === "finance") {
      const activeAccounts = new Map(
        accounts.filter((a) => !a.trashedAt).map((a) => [a.id, a])
      );
      return [...transactions]
        .filter((tx) => activeAccounts.has(tx.accountId))
        .sort((a, b) => {
          const aCur = a.accountId === currentAccountId ? 0 : 1;
          const bCur = b.accountId === currentAccountId ? 0 : 1;
          return (
            aCur - bCur ||
            b.occurredAt.localeCompare(a.occurredAt) ||
            b.recordedAt.localeCompare(a.recordedAt)
          );
        })
        .map((tx) => {
          const account = activeAccounts.get(tx.accountId)!;
          return {
            id: `tx:${tx.id}`,
            label: stripMarkdownLinks(tx.name).trim() || "Untitled transaction",
            badge: "Transaction",
            subtitle: `${accountDisplayName(account)} · ${formatMoney(
              transactionNet(tx),
              tx.currency,
              { signed: true }
            )}`,
            href: buildFinanceAccountHref(account, tx),
            icon: account.icon,
            fallbackIcon: "wallet" as const,
          };
        });
    }

    if (active.context === "docs") {
      const activeDocs = docs.filter((d) => !d.trashedAt);
      const docsById = new Map(activeDocs.map((d) => [d.id, d]));

      const sortedDocs = [...activeDocs].sort((a, b) => {
        const aCur = a.id === currentDocId ? 0 : 1;
        const bCur = b.id === currentDocId ? 0 : 1;
        return aCur - bCur;
      });

      const headingItems: MentionSuggestion[] = [];
      for (const doc of sortedDocs) {
        const docTitle = stripMarkdownLinks(doc.title).trim() || "Untitled";
        for (const h of collectDocHeadings(doc.blocks)) {
          headingItems.push({
            id: `hd:${doc.id}:${h.blockId}`,
            label: h.text,
            badge: `H${h.level}`,
            subtitle: doc.id === currentDocId ? "This page" : docTitle,
            href: buildDocHref(doc, h.blockId),
            icon: doc.icon,
            fallbackIcon: "document" as const,
          });
        }
      }

      const dbItems: MentionSuggestion[] = [...databases]
        .filter((db) => !db.trashedAt)
        .sort((a, b) => {
          const aCur = a.parentDocId === currentDocId ? 0 : 1;
          const bCur = b.parentDocId === currentDocId ? 0 : 1;
          return aCur - bCur;
        })
        .map((db) => {
          const parentDoc = docsById.get(db.parentDocId);
          return {
            id: `db:${db.id}`,
            label: db.title.trim() || "Untitled database",
            badge: "Database",
            subtitle: parentDoc
              ? db.parentDocId === currentDocId
                ? "In this page"
                : stripMarkdownLinks(parentDoc.title).trim() || "Untitled"
              : undefined,
            href: buildDatabaseHref(db),
            icon: db.icon,
            fallbackIcon: "database" as const,
          };
        });

      return [...headingItems, ...dbItems];
    }

    return [];
  }, [
    accounts,
    active,
    currentAccountId,
    currentDocId,
    currentProjectId,
    databases,
    docs,
    projects,
    sections,
    tagEntries,
    transactions,
  ]);

  const filteredItems = useMemo(() => {
    if (!active) return [];
    const q = active.query.trim().toLowerCase();
    if (!q) {
      if (active.trigger === "#") {
        const tags = candidateItems.filter((item) => Boolean(item.tagName));
        const others = candidateItems.filter((item) => !item.tagName);
        const topTags = tags.slice(0, 4);
        const topOthers = others.slice(0, 8 - topTags.length);
        return active.kind === "markdown" && active.isTaskTitle
          ? [...topOthers.slice(0, 4), ...topTags, ...topOthers.slice(4)].slice(
              0,
              8
            )
          : [...topTags, ...topOthers].slice(0, 8);
      }
      return candidateItems.slice(0, 8);
    }
    return candidateItems
      .filter(
        (item) =>
          (item.tagName?.includes(q) ?? false) ||
          item.label.toLowerCase().includes(q) ||
          (item.subtitle?.toLowerCase().includes(q) ?? false) ||
          item.badge.toLowerCase().includes(q)
      )
      .slice(0, 8);
  }, [active, candidateItems]);

  // Do not show a "/" menu outside supported contexts, and close cleanly once an unmatched tag has a trailing space.
  const isVisible = Boolean(
    active &&
      !(active.trigger === "/" && active.context === null) &&
      !(active.query.includes(" ") && filteredItems.length === 0)
  );

  const selectionKey = active ? `${active.trigger}:${active.query}` : "";
  const safeActiveIndex =
    selectionState.key === selectionKey
      ? Math.min(selectionState.index, Math.max(0, filteredItems.length - 1))
      : 0;

  const applyMention = useCallback(
    (item: MentionSuggestion) => {
      const current = activeRef.current;
      if (!current) return;

      dismissedRef.current = null;

      if (current.kind === "rich") {
        const { hostEl, caretRange, query } = current;
        if (!hostEl.isConnected) {
          setActive(null);
          return;
        }
        const replaceRange = buildRangeForTrailingChars(
          hostEl,
          caretRange,
          1 + query.length
        );
        if (!replaceRange) {
          setActive(null);
          return;
        }

        replaceRange.deleteContents();
        if (item.tagName) {
          const tagNode = document.createTextNode(`#${item.tagName} `);
          replaceRange.insertNode(tagNode);
          const sel = window.getSelection();
          if (sel) {
            const nextRange = document.createRange();
            nextRange.setStartAfter(tagNode);
            nextRange.collapse(true);
            sel.removeAllRanges();
            sel.addRange(nextRange);
          }
          hostEl.focus();
          hostEl.dispatchEvent(new Event("input", { bubbles: true }));
          setActive(null);
          return;
        }

        const anchor = document.createElement("a");
        anchor.setAttribute("href", item.href);
        anchor.textContent = item.label;
        const spaceNode = document.createTextNode(" ");

        replaceRange.insertNode(spaceNode);
        replaceRange.insertNode(anchor);

        const sel = window.getSelection();
        if (sel) {
          const nextRange = document.createRange();
          nextRange.setStartAfter(spaceNode);
          nextRange.collapse(true);
          sel.removeAllRanges();
          sel.addRange(nextRange);
        }

        hostEl.focus();
        hostEl.dispatchEvent(new Event("input", { bubbles: true }));
        hostEl.dispatchEvent(
          new CustomEvent("maa-link-applied", { bubbles: true })
        );
        setActive(null);
        return;
      }

      const { inputEl, triggerOffset, caretOffset } = current;
      if (!inputEl.isConnected) {
        setActive(null);
        return;
      }

      if (item.tagName) {
        const inserted = `#${item.tagName} `;
        const val = inputEl.value;
        const nextValue =
          val.slice(0, triggerOffset) + inserted + val.slice(caretOffset);
        const nextCaret = triggerOffset + inserted.length;

        setNativeInputValue(inputEl, nextValue);
        setActive(null);

        requestAnimationFrame(() => {
          if (!inputEl.isConnected) return;
          inputEl.focus();
          inputEl.setSelectionRange(nextCaret, nextCaret);
        });
        return;
      }

      if (current.isTaskTitle && item.moveAction) {
        const val = inputEl.value;
        const before = val.slice(0, triggerOffset);
        const after = val.slice(caretOffset);
        const nextValue =
          before.endsWith(" ") && after.startsWith(" ")
            ? before + after.slice(1)
            : before + after;
        const nextCaret = before.length;

        setNativeInputValue(inputEl, nextValue);
        inputEl.dispatchEvent(
          new CustomEvent("maa-task-mention-move", {
            bubbles: true,
            detail: item.moveAction,
          })
        );
        setActive(null);

        requestAnimationFrame(() => {
          if (!inputEl.isConnected) return;
          inputEl.focus();
          inputEl.setSelectionRange(nextCaret, nextCaret);
        });
        return;
      }

      const safeLabel = item.label.replace(/[\[\]]/g, "").trim() || item.label;
      const inserted = `[${safeLabel}](${item.href}) `;
      const val = inputEl.value;
      const nextValue =
        val.slice(0, triggerOffset) + inserted + val.slice(caretOffset);
      const nextCaret = triggerOffset + inserted.length;

      setNativeInputValue(inputEl, nextValue);
      inputEl.dispatchEvent(
        new CustomEvent("maa-link-applied", {
          bubbles: true,
          detail: { value: nextValue },
        })
      );
      setActive(null);

      requestAnimationFrame(() => {
        if (!inputEl.isConnected) return;
        inputEl.focus();
        inputEl.setSelectionRange(nextCaret, nextCaret);
      });
    },
    []
  );

  useEffect(() => {
    if (!isVisible || !active) return;

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.isComposing) return;

      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        dismissedRef.current = {
          el: active.kind === "rich" ? active.hostEl : active.inputEl,
          triggerOffset: active.triggerOffset,
        };
        setActive(null);
        return;
      }

      if (filteredItems.length === 0) return;

      if (event.key === "ArrowDown") {
        event.preventDefault();
        event.stopPropagation();
        setSelectionState({
          key: selectionKey,
          index: (safeActiveIndex + 1) % filteredItems.length,
        });
        return;
      }

      if (event.key === "ArrowUp") {
        event.preventDefault();
        event.stopPropagation();
        setSelectionState({
          key: selectionKey,
          index:
            (safeActiveIndex - 1 + filteredItems.length) % filteredItems.length,
        });
        return;
      }

      if (event.key === "Enter" || event.key === "Tab") {
        const chosen = filteredItems[safeActiveIndex];
        if (!chosen) return;
        event.preventDefault();
        event.stopPropagation();
        applyMention(chosen);
      }
    };

    document.addEventListener("keydown", handleKeyDown, true);
    return () => {
      document.removeEventListener("keydown", handleKeyDown, true);
    };
  }, [
    active,
    applyMention,
    filteredItems,
    isVisible,
    safeActiveIndex,
    selectionKey,
  ]);

  if (!isVisible || !active || typeof window === "undefined") {
    return null;
  }

  const menuWidth = 300;
  const left = Math.max(
    12,
    Math.min(active.anchorRect.left, window.innerWidth - menuWidth - 12)
  );
  const flipAbove =
    active.anchorRect.bottom + 260 > window.innerHeight &&
    active.anchorRect.top > 220;
  const top = flipAbove
    ? Math.max(12, active.anchorRect.top - 6)
    : active.anchorRect.bottom + 6;

  const emptyContextLabel =
    active.context === "todos"
      ? "sections"
      : active.context === "finance"
        ? "transactions"
        : "headings or databases";

  const headerLabel =
    active.trigger === "#"
      ? "Mention page, account or project"
      : active.context === "todos"
        ? "Mention section"
        : active.context === "finance"
          ? "Mention transaction"
          : "Mention heading or database";

  return createPortal(
    <div
      data-inline-mention-menu="true"
      role="listbox"
      aria-label={headerLabel}
      style={{
        position: "fixed",
        left: `${left}px`,
        top: `${top}px`,
        width: `${menuWidth}px`,
        transform: flipAbove ? "translateY(-100%)" : undefined,
        zIndex: 60,
      }}
      className="overflow-hidden rounded-lg border border-border bg-canvas shadow-xl"
    >
      <div className="border-b border-border/70 px-2.5 py-1.5 text-[11px] font-medium text-muted">
        {headerLabel}
      </div>

      {filteredItems.length > 0 ? (
        <div className="max-h-60 overflow-y-auto p-1">
          {filteredItems.map((item, idx) => {
            const isSelected = idx === safeActiveIndex;
            return (
              <button
                key={item.id}
                type="button"
                role="option"
                aria-selected={isSelected}
                onMouseDown={(e) => e.preventDefault()}
                onMouseEnter={() =>
                  setSelectionState({ key: selectionKey, index: idx })
                }
                onClick={() => applyMention(item)}
                className={`flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-start text-xs transition-colors ${
                  isSelected
                    ? "bg-secondary text-foreground"
                    : "text-foreground/90 hover:bg-secondary/60"
                }`}
              >
                <span className="inline-flex size-5 shrink-0 items-center justify-center">
                  {item.icon ? (
                    <ItemIcon
                      icon={item.icon}
                      imageClassName="size-4 rounded-sm"
                      textClassName="text-sm leading-none"
                      compactTextClassName="text-[11px] font-semibold leading-none"
                    />
                  ) : (
                    <Icon
                      name={item.fallbackIcon}
                      className="size-3.5 text-muted"
                    />
                  )}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-medium">
                    {item.label}
                  </span>
                  {item.subtitle && (
                    <span className="block truncate text-[11px] text-muted">
                      {item.subtitle}
                    </span>
                  )}
                </span>
                <span
                  className={`shrink-0 rounded px-1.5 py-0.5 text-[10px] font-medium ${
                    item.isMoveAction
                      ? "bg-primary/10 text-primary"
                      : "bg-surface text-muted"
                  }`}
                >
                  {item.badge}
                </span>
              </button>
            );
          })}
        </div>
      ) : (
        <div className="px-2.5 py-2 text-xs text-muted">
          {active.trigger === "#"
            ? active.query.trim()
              ? `No matches · Keep typing to use #${active.query.trim()} as a tag`
              : "Type to mention a page, account, or project"
            : `No matching ${emptyContextLabel}`}
        </div>
      )}
    </div>,
    active.portalTarget
  );
}
