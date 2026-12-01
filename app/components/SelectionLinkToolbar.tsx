"use client";

import { useRouter } from "next/navigation";
import {
  type FormEvent,
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import { Icon } from "../assets/icons";
import { useDocs } from "../lib/docs-store";
import {
  buildDocHref,
  buildFinanceAccountHref,
  buildTodoProjectSlugHref,
  buildTodoTaskHref,
} from "../lib/entity-urls";
import { useFinance } from "../lib/finance-store";
import { accountDisplayName } from "../lib/finance-utils";
import {
  applyMarkdownLinkToRange,
  findEnclosingMarkdownLink,
  isInternalAppHref,
  measureInputSelectionRect,
  normalizeLinkHref,
  removeMarkdownLinkAtRange,
  setNativeInputValue,
} from "../lib/inline-links";
import { ItemIcon } from "./ItemIcon";
import { useTodos } from "../lib/todos-store";
import { projectDisplayName } from "../lib/todos-utils";

interface RichSelectionTarget {
  kind: "rich";
  hostEl: HTMLElement;
  range: Range;
  selectedText: string;
  existingAnchor: HTMLAnchorElement | null;
  existingHref: string | null;
  anchorRect: { top: number; bottom: number; left: number; width: number };
  portalTarget: HTMLElement;
}

interface MarkdownSelectionTarget {
  kind: "markdown";
  inputEl: HTMLInputElement | HTMLTextAreaElement;
  start: number;
  end: number;
  selectedText: string;
  existingHref: string | null;
  anchorRect: { top: number; bottom: number; left: number; width: number };
  portalTarget: HTMLElement;
}

type SelectionTarget = RichSelectionTarget | MarkdownSelectionTarget;

interface WorkspaceSuggestion {
  id: string;
  kind: "doc" | "finance" | "todo";
  label: string;
  href: string;
  icon?: string;
}

/** Finds an enclosing `<a>` inside `hostEl` that wraps the given DOM range. */
function findEnclosingAnchor(
  range: Range,
  hostEl: HTMLElement
): HTMLAnchorElement | null {
  const toElement = (node: Node): Element | null =>
    node.nodeType === Node.ELEMENT_NODE
      ? (node as Element)
      : node.parentElement;

  const startAnchor = toElement(range.startContainer)?.closest("a") ?? null;
  const endAnchor = toElement(range.endContainer)?.closest("a") ?? null;

  if (
    startAnchor &&
    startAnchor === endAnchor &&
    hostEl.contains(startAnchor)
  ) {
    return startAnchor;
  }

  const ancestorAnchor =
    toElement(range.commonAncestorContainer)?.closest("a") ?? null;
  if (ancestorAnchor && hostEl.contains(ancestorAnchor)) {
    return ancestorAnchor;
  }

  return null;
}

/** Reads the current active selection inside any `[data-linkable]` surface across Docs, Finance, or Todos. */
function readCurrentLinkableSelection(): SelectionTarget | null {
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
    if (start === null || end === null || start === end) return null;
    const selectedText = activeEl.value.slice(start, end);
    if (!selectedText.trim()) return null;

    const existing = findEnclosingMarkdownLink(activeEl.value, start, end);
    const portalTarget =
      (activeEl.closest("dialog[open]") as HTMLElement | null) ?? document.body;

    return {
      kind: "markdown",
      inputEl: activeEl,
      start,
      end,
      selectedText: existing?.label ?? selectedText.trim(),
      existingHref: existing?.href ?? null,
      anchorRect: measureInputSelectionRect(activeEl, start, end),
      portalTarget,
    };
  }

  const selection = window.getSelection();
  if (!selection || selection.isCollapsed || selection.rangeCount === 0) {
    return null;
  }

  const selectedText = selection.toString();
  if (!selectedText.trim()) return null;

  const range = selection.getRangeAt(0);
  const startNode =
    range.startContainer.nodeType === Node.ELEMENT_NODE
      ? (range.startContainer as Element)
      : range.startContainer.parentElement;
  const endNode =
    range.endContainer.nodeType === Node.ELEMENT_NODE
      ? (range.endContainer as Element)
      : range.endContainer.parentElement;

  const startHost = startNode?.closest<HTMLElement>('[data-linkable="rich"]');
  const endHost = endNode?.closest<HTMLElement>('[data-linkable="rich"]');
  if (!startHost || startHost !== endHost || !startHost.isContentEditable) {
    return null;
  }

  let rect = range.getBoundingClientRect();
  if (rect.width === 0 && rect.height === 0) {
    const firstClientRect = range.getClientRects()[0];
    if (!firstClientRect) return null;
    rect = firstClientRect;
  }

  const existingAnchor = findEnclosingAnchor(range, startHost);
  const existingHref = existingAnchor?.getAttribute("href")?.trim() || null;
  const portalTarget =
    (startHost.closest("dialog[open]") as HTMLElement | null) ?? document.body;

  return {
    kind: "rich",
    hostEl: startHost,
    range: range.cloneRange(),
    selectedText: selectedText.trim(),
    existingAnchor,
    existingHref,
    anchorRect: {
      top: rect.top,
      bottom: rect.bottom,
      left: rect.left,
      width: rect.width,
    },
    portalTarget,
  };
}

/**
 * Floating selection-to-link toolbar that works across Docs (`contentEditable` blocks),
 * Finance (transaction name & note), and Todos (task titles, descriptions, & comments).
 */
export function SelectionLinkToolbar() {
  const router = useRouter();
  const urlInputId = useId();
  const errorId = useId();

  const { docs } = useDocs();
  const { accounts } = useFinance();
  const { projects, sections, tasks } = useTodos();

  const [target, setTarget] = useState<SelectionTarget | null>(null);
  const [editing, setEditing] = useState(false);
  const [urlDraft, setUrlDraft] = useState("");
  const [urlError, setUrlError] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState("");
  const [coords, setCoords] = useState<{ top: number; left: number }>({
    top: -9999,
    left: -9999,
  });

  const popoverRef = useRef<HTMLDivElement>(null);
  const toolbarRef = useRef<HTMLDivElement>(null);
  const urlInputRef = useRef<HTMLInputElement>(null);
  const editingRef = useRef(false);
  const targetRef = useRef<SelectionTarget | null>(null);
  const isPointerSelectingRef = useRef(false);

  useEffect(() => {
    editingRef.current = editing;
  }, [editing]);

  useEffect(() => {
    targetRef.current = target;
  }, [target]);

  const announce = useCallback((message: string) => {
    setStatusMessage("");
    requestAnimationFrame(() => setStatusMessage(message));
  }, []);

  const dismiss = useCallback(() => {
    setEditing(false);
    setUrlDraft("");
    setUrlError(null);
    setTarget(null);
  }, []);

  const refreshSelection = useCallback(() => {
    if (editingRef.current) return;
    const next = readCurrentLinkableSelection();
    setTarget(next);
  }, []);

  const openLinkEditor = useCallback((current: SelectionTarget) => {
    setTarget(current);
    setUrlDraft(current.existingHref ?? "");
    setUrlError(null);
    setEditing(true);
    requestAnimationFrame(() => {
      urlInputRef.current?.focus();
      urlInputRef.current?.select();
    });
  }, []);

  // Global selection & keyboard shortcut (Cmd/Ctrl+K) listeners
  useEffect(() => {
    const onPointerDown = (event: PointerEvent) => {
      const node = event.target as Node | null;
      if (node && popoverRef.current?.contains(node)) {
        return;
      }
      if (editingRef.current) {
        dismiss();
      }
      isPointerSelectingRef.current = true;
    };

    const onPointerUp = (event: PointerEvent) => {
      const node = event.target as Node | null;
      if (node && popoverRef.current?.contains(node)) {
        return;
      }
      isPointerSelectingRef.current = false;
      requestAnimationFrame(() => {
        refreshSelection();
      });
    };

    const onSelectionChange = () => {
      if (isPointerSelectingRef.current || editingRef.current) return;
      refreshSelection();
    };

    const onSelect = () => {
      if (isPointerSelectingRef.current || editingRef.current) return;
      refreshSelection();
    };

    const onKeyUp = (event: KeyboardEvent) => {
      if (editingRef.current) return;
      if (
        event.shiftKey ||
        event.key === "Shift" ||
        event.key.startsWith("Arrow") ||
        event.key === "Home" ||
        event.key === "End" ||
        (event.key.toLowerCase() === "a" && (event.metaKey || event.ctrlKey))
      ) {
        refreshSelection();
      }
    };

    const onKeyDown = (event: KeyboardEvent) => {
      if (
        (event.metaKey || event.ctrlKey) &&
        !event.shiftKey &&
        !event.altKey &&
        event.key.toLowerCase() === "k"
      ) {
        const live = readCurrentLinkableSelection() ?? targetRef.current;
        if (!live) return;
        event.preventDefault();
        openLinkEditor(live);
        return;
      }

      if (event.key === "Escape" && (editingRef.current || targetRef.current)) {
        const current = targetRef.current;
        event.preventDefault();
        event.stopPropagation();
        dismiss();
        if (current?.kind === "markdown") {
          current.inputEl.focus();
          current.inputEl.setSelectionRange(current.start, current.end);
        } else if (current?.kind === "rich") {
          current.hostEl.focus();
        }
      }
    };

    const onScrollOrResize = () => {
      if (editingRef.current) return;
      if (targetRef.current) {
        refreshSelection();
      }
    };

    document.addEventListener("pointerdown", onPointerDown, true);
    document.addEventListener("pointerup", onPointerUp, true);
    document.addEventListener("selectionchange", onSelectionChange);
    document.addEventListener("select", onSelect, true);
    document.addEventListener("keyup", onKeyUp, true);
    document.addEventListener("keydown", onKeyDown, true);
    window.addEventListener("scroll", onScrollOrResize, true);
    window.addEventListener("resize", onScrollOrResize);

    return () => {
      document.removeEventListener("pointerdown", onPointerDown, true);
      document.removeEventListener("pointerup", onPointerUp, true);
      document.removeEventListener("selectionchange", onSelectionChange);
      document.removeEventListener("select", onSelect, true);
      document.removeEventListener("keyup", onKeyUp, true);
      document.removeEventListener("keydown", onKeyDown, true);
      window.removeEventListener("scroll", onScrollOrResize, true);
      window.removeEventListener("resize", onScrollOrResize);
    };
  }, [dismiss, openLinkEditor, refreshSelection]);

  // Promote floating toolbar into top layer via native manual Popover API
  useLayoutEffect(() => {
    const el = popoverRef.current;
    if (!el || !target) return;

    const supportsPopover = Object.hasOwn(HTMLElement.prototype, "popover");
    if (supportsPopover) {
      try {
        if (!el.matches(":popover-open")) {
          el.showPopover();
        }
      } catch {
        // Ignore if element is temporarily detached
      }
    }

    const updatePosition = () => {
      const popRect = el.getBoundingClientRect();
      const width = popRect.width || el.offsetWidth || (editing ? 320 : 120);
      const height = popRect.height || el.offsetHeight || (editing ? 96 : 38);
      const gap = 8;

      const anchor = target.anchorRect;
      const centeredLeft = anchor.left + anchor.width / 2 - width / 2;
      const left = Math.max(
        8,
        Math.min(centeredLeft, window.innerWidth - width - 8)
      );

      const aboveTop = anchor.top - height - gap;
      const belowTop = anchor.bottom + gap;
      const top =
        aboveTop >= 8
          ? aboveTop
          : Math.min(belowTop, Math.max(8, window.innerHeight - height - 8));

      setCoords({ top, left });
    };

    updatePosition();
    const raf = requestAnimationFrame(updatePosition);

    return () => {
      cancelAnimationFrame(raf);
      if (supportsPopover) {
        try {
          if (el.matches(":popover-open")) {
            el.hidePopover();
          }
        } catch {
          // Ignore cleanup errors
        }
      }
    };
  }, [editing, target, urlError, urlDraft]);

  // Roving-tabindex fallback for role="toolbar" when native focusgroup is unsupported
  useEffect(() => {
    if (!target || editing) return;
    const bar = toolbarRef.current;
    if (!bar || "focusGroup" in HTMLElement.prototype) return;

    const getItems = () =>
      Array.from(bar.querySelectorAll<HTMLButtonElement>("button"));
    const items = getItems();
    items.forEach((btn, idx) => {
      btn.tabIndex = idx === 0 ? 0 : -1;
    });

    const onFocusIn = (event: FocusEvent) => {
      const focused = event.target as HTMLButtonElement | null;
      const liveItems = getItems();
      if (focused && liveItems.includes(focused)) {
        liveItems.forEach((btn) => {
          btn.tabIndex = btn === focused ? 0 : -1;
        });
      }
    };

    const onKeyDown = (event: KeyboardEvent) => {
      const liveItems = getItems();
      if (liveItems.length === 0) return;
      const rtl = window.getComputedStyle(bar).direction === "rtl";
      const current = liveItems.indexOf(
        document.activeElement as HTMLButtonElement
      );
      if (current === -1) return;

      let nextIndex: number | null = null;
      if (event.key === "ArrowRight") {
        nextIndex = (current + (rtl ? -1 : 1) + liveItems.length) % liveItems.length;
      } else if (event.key === "ArrowLeft") {
        nextIndex = (current + (rtl ? 1 : -1) + liveItems.length) % liveItems.length;
      } else if (event.key === "Home") {
        nextIndex = 0;
      } else if (event.key === "End") {
        nextIndex = liveItems.length - 1;
      }

      if (nextIndex !== null) {
        event.preventDefault();
        liveItems[nextIndex]?.focus();
      }
    };

    bar.addEventListener("focusin", onFocusIn);
    bar.addEventListener("keydown", onKeyDown);
    return () => {
      bar.removeEventListener("focusin", onFocusIn);
      bar.removeEventListener("keydown", onKeyDown);
    };
  }, [editing, target]);

  // Workspace suggestions for quick internal linking across Docs, Finance, and Todos
  const suggestions = useMemo<WorkspaceSuggestion[]>(() => {
    if (!editing) return [];
    const trimmed = urlDraft.trim();
    if (/^(https?:\/\/|mailto:)/i.test(trimmed)) return [];

    const q = trimmed.toLowerCase();
    const projectById = new Map(projects.map((p) => [p.id, p]));
    const all: WorkspaceSuggestion[] = [
      ...docs.map((doc) => ({
        id: `doc:${doc.id}`,
        kind: "doc" as const,
        label: doc.title.trim() || "Untitled",
        href: buildDocHref(doc),
        icon: doc.icon,
      })),
      ...accounts.map((account) => ({
        id: `fin:${account.id}`,
        kind: "finance" as const,
        label: accountDisplayName(account),
        href: buildFinanceAccountHref(account),
        icon: account.icon,
      })),
      ...projects.map((project) => ({
        id: `todo:${project.id}`,
        kind: "todo" as const,
        label: projectDisplayName(project),
        href: buildTodoProjectSlugHref(project),
        icon: project.icon,
      })),
      ...tasks
        .filter((task) => !task.completed)
        .map((task) => {
          const proj = task.projectId
            ? projectById.get(task.projectId)
            : undefined;
          const sec =
            task.sectionId && task.projectId
              ? sections.find(
                  (s) =>
                    s.id === task.sectionId && s.projectId === task.projectId
                )
              : undefined;
          return {
            id: `task:${task.id}`,
            kind: "todo" as const,
            label: task.title.trim() || "Untitled task",
            href: buildTodoTaskHref(task, proj, sec),
            icon: proj?.icon,
          };
        }),
    ];

    const filtered = q
      ? all.filter(
          (item) =>
            item.label.toLowerCase().includes(q) ||
            item.href.toLowerCase().includes(q)
        )
      : all;

    return filtered.slice(0, 5);
  }, [accounts, docs, editing, projects, sections, tasks, urlDraft]);

  const applyHrefToTarget = useCallback(
    (current: SelectionTarget, href: string) => {
      if (current.kind === "rich") {
        const { hostEl, range, existingAnchor } = current;
        if (!hostEl.isConnected) {
          dismiss();
          return;
        }

        const isExternal = /^https?:\/\//i.test(href);

        if (existingAnchor && hostEl.contains(existingAnchor)) {
          existingAnchor.setAttribute("href", href);
          if (isExternal) {
            existingAnchor.setAttribute("target", "_blank");
            existingAnchor.setAttribute("rel", "noopener noreferrer");
          } else {
            existingAnchor.removeAttribute("target");
            existingAnchor.removeAttribute("rel");
          }
        } else {
          const fragment = range.extractContents();
          // Unwrap any nested anchors inside the selection so we never create nested <a> tags.
          fragment.querySelectorAll("a").forEach((nested) => {
            const parent = nested.parentNode;
            if (!parent) return;
            while (nested.firstChild) {
              parent.insertBefore(nested.firstChild, nested);
            }
            parent.removeChild(nested);
          });

          const anchor = document.createElement("a");
          anchor.setAttribute("href", href);
          if (isExternal) {
            anchor.setAttribute("target", "_blank");
            anchor.setAttribute("rel", "noopener noreferrer");
          }
          anchor.appendChild(fragment);
          range.insertNode(anchor);

          const sel = window.getSelection();
          if (sel) {
            const afterRange = document.createRange();
            afterRange.setStartAfter(anchor);
            afterRange.collapse(true);
            sel.removeAllRanges();
            sel.addRange(afterRange);
          }
        }

        hostEl.focus();
        hostEl.dispatchEvent(new Event("input", { bubbles: true }));
        hostEl.dispatchEvent(
          new CustomEvent("maa-link-applied", { bubbles: true })
        );
        announce("Link added");
        dismiss();
        return;
      }

      const { inputEl, start, end } = current;
      if (!inputEl.isConnected) {
        dismiss();
        return;
      }

      const { nextValue, nextStart, nextEnd } = applyMarkdownLinkToRange(
        inputEl.value,
        start,
        end,
        href
      );
      setNativeInputValue(inputEl, nextValue);
      inputEl.dispatchEvent(
        new CustomEvent("maa-link-applied", {
          bubbles: true,
          detail: { value: nextValue },
        })
      );
      dismiss();
      requestAnimationFrame(() => {
        inputEl.focus();
        inputEl.setSelectionRange(nextStart, nextEnd);
      });
      announce("Link added");
    },
    [announce, dismiss]
  );

  const handleRemoveLink = useCallback(() => {
    const current = targetRef.current;
    if (!current) return;

    if (current.kind === "rich") {
      const { hostEl, existingAnchor } = current;
      if (existingAnchor && hostEl.contains(existingAnchor)) {
        const parent = existingAnchor.parentNode;
        if (parent) {
          const frag = document.createDocumentFragment();
          while (existingAnchor.firstChild) {
            frag.appendChild(existingAnchor.firstChild);
          }
          parent.replaceChild(frag, existingAnchor);
          hostEl.focus();
          hostEl.dispatchEvent(new Event("input", { bubbles: true }));
          hostEl.dispatchEvent(
            new CustomEvent("maa-link-applied", { bubbles: true })
          );
          announce("Link removed");
        }
      }
      dismiss();
      return;
    }

    const { inputEl, start, end } = current;
    const removed = removeMarkdownLinkAtRange(inputEl.value, start, end);
    if (removed && inputEl.isConnected) {
      setNativeInputValue(inputEl, removed.nextValue);
      inputEl.dispatchEvent(
        new CustomEvent("maa-link-applied", {
          bubbles: true,
          detail: { value: removed.nextValue },
        })
      );
      dismiss();
      requestAnimationFrame(() => {
        inputEl.focus();
        inputEl.setSelectionRange(removed.nextStart, removed.nextEnd);
      });
      announce("Link removed");
      return;
    }
    dismiss();
  }, [announce, dismiss]);

  const handleOpenExistingLink = useCallback(() => {
    const current = targetRef.current;
    const href = current?.existingHref;
    if (!href) return;
    dismiss();
    if (isInternalAppHref(href)) {
      const openDialog = current.portalTarget.closest("dialog[open]") as
        | HTMLDialogElement
        | null;
      openDialog?.close();
      router.push(href);
    } else {
      window.open(href, "_blank", "noopener,noreferrer");
    }
  }, [dismiss, router]);

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const current = targetRef.current;
    if (!current) return;

    const origin =
      typeof window !== "undefined" ? window.location.origin : undefined;
    const normalized = normalizeLinkHref(urlDraft, origin);
    if (!normalized) {
      setUrlError(
        "Enter a valid URL (e.g. https://example.com) or pick a workspace page."
      );
      return;
    }

    applyHrefToTarget(current, normalized);
  };

  return (
    <>
      <p role="status" aria-live="polite" className="sr-only">
        {statusMessage}
      </p>

      {target &&
        createPortal(
          <div
            ref={popoverRef}
            data-selection-link-toolbar="true"
            {...({ popover: "manual" } as Record<string, string>)}
            style={{
              top: `${coords.top}px`,
              left: `${coords.left}px`,
            }}
            onPointerDown={(e) => e.stopPropagation()}
            onPointerUp={(e) => e.stopPropagation()}
            className="selection-link-popover rounded-lg border border-border bg-canvas text-foreground shadow-xl"
          >
            {!editing ? (
              <div
                key="selection-link-pill"
                ref={toolbarRef}
                role="toolbar"
                {...({ focusgroup: "toolbar wrap" } as Record<string, string>)}
                aria-label="Selection link actions"
                className="flex items-center gap-0.5 p-1"
              >
                <button
                  type="button"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => openLinkEditor(target)}
                  title={target.existingHref ? "Edit link (⌘K)" : "Add link (⌘K)"}
                  className="inline-flex min-h-7 min-w-7 items-center gap-1.5 rounded-md px-2 py-1 text-xs font-medium text-foreground transition-colors hover:bg-secondary focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-primary pointer-coarse:min-h-10 pointer-coarse:px-3"
                >
                  <Icon name="link" className="size-3.5 text-primary" />
                  <span>{target.existingHref ? "Edit link" : "Link"}</span>
                </button>

                {target.existingHref && (
                  <>
                    <span
                      role="separator"
                      aria-orientation="vertical"
                      className="mx-0.5 h-4 border-s border-border"
                    />
                    <button
                      type="button"
                      aria-label="Open link"
                      title={`Open ${target.existingHref}`}
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={handleOpenExistingLink}
                      className="inline-flex min-h-7 min-w-7 items-center justify-center rounded-md text-muted transition-colors hover:bg-secondary hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-primary pointer-coarse:min-h-10 pointer-coarse:min-w-10"
                    >
                      <Icon name="external-link" className="size-3.5" />
                    </button>
                    <button
                      type="button"
                      aria-label="Remove link"
                      title="Remove link"
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={handleRemoveLink}
                      className="inline-flex min-h-7 min-w-7 items-center justify-center rounded-md text-muted transition-colors hover:bg-secondary hover:text-danger focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-primary pointer-coarse:min-h-10 pointer-coarse:min-w-10"
                    >
                      <Icon name="unlink" className="size-3.5" />
                    </button>
                  </>
                )}
              </div>
            ) : (
              <div
                key="selection-link-editor"
                className="w-80 max-w-[calc(100vw-1rem)] p-2"
              >
                <form onSubmit={handleSubmit} noValidate className="space-y-1.5">
                  <div className="flex items-center gap-1.5">
                    <label htmlFor={urlInputId} className="sr-only">
                      Link URL or workspace page
                    </label>
                    <input
                      ref={urlInputRef}
                      id={urlInputId}
                      type="text"
                      value={urlDraft}
                      aria-invalid={urlError ? "true" : undefined}
                      aria-describedby={urlError ? errorId : undefined}
                      autoComplete="off"
                      autoCorrect="off"
                      autoCapitalize="none"
                      spellCheck={false}
                      placeholder="Paste URL or search pages…"
                      onChange={(e) => {
                        setUrlDraft(e.currentTarget.value);
                        if (urlError) setUrlError(null);
                      }}
                      className="h-8 min-w-0 flex-1 rounded-md border border-border bg-surface px-2.5 text-xs text-foreground placeholder:text-muted focus-visible:outline-2 focus-visible:outline-primary"
                    />
                    <button
                      type="submit"
                      className="primary inline-flex h-8 shrink-0 items-center rounded-md px-2.5 text-xs font-medium transition-opacity hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-primary"
                    >
                      Apply
                    </button>
                    {target.existingHref && (
                      <button
                        type="button"
                        aria-label="Remove link"
                        title="Remove link"
                        onClick={handleRemoveLink}
                        className="inline-flex size-8 shrink-0 items-center justify-center rounded-md border border-border text-muted transition-colors hover:bg-secondary hover:text-danger focus-visible:outline-2 focus-visible:outline-primary"
                      >
                        <Icon name="unlink" className="size-3.5" />
                      </button>
                    )}
                  </div>

                  {urlError && (
                    <p
                      id={errorId}
                      role="alert"
                      className="px-0.5 text-[11px] text-danger"
                    >
                      {urlError}
                    </p>
                  )}
                </form>

                {suggestions.length > 0 && (
                  <div className="mt-2 border-t border-border pt-1.5">
                    <p className="px-1.5 pb-1 text-[10px] font-semibold tracking-wider text-muted uppercase">
                      Workspace pages
                    </p>
                    <ul className="max-h-40 space-y-0.5 overflow-y-auto">
                      {suggestions.map((item) => (
                        <li key={item.id}>
                          <button
                            type="button"
                            onClick={() => applyHrefToTarget(target, item.href)}
                            className="flex w-full items-center gap-2 rounded-md px-1.5 py-1 text-start text-xs text-foreground transition-colors hover:bg-secondary focus-visible:bg-secondary focus-visible:outline-none"
                          >
                            {item.icon ? (
                              <span className="inline-flex size-4 shrink-0 items-center justify-center text-xs leading-none">
                                <ItemIcon
                                  icon={item.icon}
                                  imageClassName="size-3.5 rounded-sm"
                                  textClassName="leading-none"
                                  compactTextClassName="text-[10px] font-semibold leading-none"
                                />
                              </span>
                            ) : (
                              <Icon
                                name={
                                  item.kind === "doc"
                                    ? "document"
                                    : item.kind === "finance"
                                      ? "wallet"
                                      : "hash"
                                }
                                className="size-3.5 shrink-0 text-muted"
                              />
                            )}
                            <span className="min-w-0 flex-1 truncate">
                              {item.label}
                            </span>
                            <span className="shrink-0 text-[10px] text-muted capitalize">
                              {item.kind}
                            </span>
                          </button>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            )}
          </div>,
          target.portalTarget
        )}
    </>
  );
}
