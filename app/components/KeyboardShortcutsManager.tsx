"use client";

import { usePathname, useRouter } from "next/navigation";
import { useCallback, useEffect, useId, useRef, useState } from "react";
import { Icon } from "../assets/icons";
import { useAgent } from "../lib/agent-store";
import { useDocs } from "../lib/docs-store";
import {
  buildDatabaseHref,
  buildDocHref,
  buildFinanceAccountHref,
  buildTodoProjectSlugHref,
  extractDatabaseIdFromPathname,
  extractDocIdFromPathname,
  extractFinanceAccountIdFromPathname,
  extractTodoProjectIdFromPathname,
} from "../lib/entity-urls";
import { useFinance } from "../lib/finance-store";
import { useTodos } from "../lib/todos-store";
import { updateUiPrefs } from "../lib/ui-prefs";

type ThemeMode = "system" | "light" | "dark";

const OPEN_SHORTCUTS_EVENT = "maa:open-keyboard-shortcuts";

export function openKeyboardShortcutsDialog() {
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent(OPEN_SHORTCUTS_EVENT));
  }
}

function isEditableElement(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  if (!el) return false;
  if (
    el.tagName === "INPUT" ||
    el.tagName === "TEXTAREA" ||
    el.tagName === "SELECT" ||
    el.isContentEditable
  ) {
    return true;
  }
  return Boolean(el.closest("[contenteditable='true'], [role='textbox']"));
}

function hasOpenModalOrDialog(): boolean {
  if (typeof document === "undefined") return false;
  return Boolean(document.querySelector("dialog[open]"));
}

function cycleTheme(): ThemeMode {
  let current: ThemeMode = "system";
  try {
    const stored = localStorage.getItem("color-scheme");
    if (stored === "light" || stored === "dark") current = stored;
  } catch {
    // ignore storage errors
  }

  const next: ThemeMode =
    current === "system" ? "light" : current === "light" ? "dark" : "system";

  try {
    if (next === "system") {
      localStorage.removeItem("color-scheme");
    } else {
      localStorage.setItem("color-scheme", next);
    }
  } catch {
    // ignore storage errors
  }

  if (next === "light" || next === "dark") {
    document.documentElement.dataset.theme = next;
  } else {
    delete document.documentElement.dataset.theme;
  }

  const metaContent = next === "system" ? "light dark" : next;
  const metas = document.querySelectorAll<HTMLMetaElement>(
    'meta[name="color-scheme"]'
  );
  metas.forEach((meta) => {
    meta.content = metaContent;
  });

  window.dispatchEvent(
    new StorageEvent("storage", {
      key: "color-scheme",
      newValue: next === "system" ? null : next,
    })
  );

  return next;
}

function focusAgentComposer(preferHome: boolean): boolean {
  const selector = preferHome
    ? '[data-agent-composer="home"], [data-agent-composer="companion"]'
    : '[data-agent-composer="companion"], [data-agent-composer="home"]';
  const el = document.querySelector<HTMLTextAreaElement>(selector);
  if (el) {
    el.focus();
    const len = el.value.length;
    el.setSelectionRange(len, len);
    return true;
  }
  return false;
}

interface ShortcutItem {
  keys: string[];
  description: string;
}

interface ShortcutGroup {
  title: string;
  items: ShortcutItem[];
}

const SHORTCUT_GROUPS: ShortcutGroup[] = [
  {
    title: "Navigation (press G, then key)",
    items: [
      { keys: ["G", "A"], description: "Go to Agent Chat" },
      { keys: ["G", "D"], description: "Go to Docs" },
      { keys: ["G", "T"], description: "Go to Todos" },
      { keys: ["G", "I"], description: "Go to Todos Inbox" },
      { keys: ["G", "F"], description: "Go to Finance" },
    ],
  },
  {
    title: "Workspace & Layout",
    items: [
      { keys: ["⌘", "K"], description: "Workspace search" },
      { keys: ["⌘", "\\"], description: "Toggle left sidebar" },
      { keys: ["⌘", "."], description: "Toggle Agent companion panel" },
      { keys: ["⌘", ","], description: "Open Settings" },
      { keys: ["⌘", "⇧", "L"], description: "Cycle theme (System / Light / Dark)" },
      { keys: ["⌘", "⇧", "C"], description: "Copy canonical link" },
      { keys: ["?"], description: "Show keyboard shortcuts (or ⌘ /)" },
    ],
  },
  {
    title: "Quick Create",
    items: [
      { keys: ["Q"], description: "Quick add task (anywhere)" },
      { keys: ["⌘", "⇧", "O"], description: "New Agent chat session" },
      { keys: ["⌥", "N"], description: "New document (or C on Docs)" },
      { keys: ["⌥", "T"], description: "New transaction (or T on Finance)" },
    ],
  },
  {
    title: "Agent Chat",
    items: [
      { keys: ["⌘", "⇧", "K"], description: "Focus Agent composer" },
      { keys: ["Esc"], description: "Stop streaming run or close floating widget" },
    ],
  },
];

export function KeyboardShortcutsManager({
  onToggleMobileSidebar,
}: {
  onToggleMobileSidebar: () => void;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const titleId = useId();
  const dialogRef = useRef<HTMLDialogElement>(null);

  const { docs, createDoc, getDatabase } = useDocs();
  const { accounts, openTransactionDialog } = useFinance();
  const { projects, openQuickAdd } = useTodos();
  const {
    createSession,
    stopRun,
    isStreaming,
    widgetMode,
    setWidgetMode,
    openSettings,
    closeSettings,
    settingsOpen,
  } = useAgent();

  const [helpOpen, setHelpOpen] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const chordArmedRef = useRef(false);
  const chordTimerRef = useRef<number | null>(null);
  const lastOpenWidgetModeRef = useRef<"sidebar" | "floating">("sidebar");

  useEffect(() => {
    if (widgetMode === "sidebar" || widgetMode === "floating") {
      lastOpenWidgetModeRef.current = widgetMode;
    }
  }, [widgetMode]);

  const showToast = useCallback((message: string, durationMs = 1800) => {
    setToast(message);
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
    }
    toastTimerRef.current = window.setTimeout(() => {
      setToast((curr) => (curr === message ? null : curr));
      toastTimerRef.current = null;
    }, durationMs);
  }, []);

  const clearChord = useCallback(() => {
    chordArmedRef.current = false;
    if (chordTimerRef.current !== null) {
      window.clearTimeout(chordTimerRef.current);
      chordTimerRef.current = null;
    }
  }, []);

  const copyCanonicalLink = useCallback(async () => {
    try {
      const origin = window.location.origin;
      const suffix = `${window.location.search}${window.location.hash}`;

      const docId = extractDocIdFromPathname(pathname);
      const doc = docId ? docs.find((d) => d.id === docId) : undefined;
      const dbId = extractDatabaseIdFromPathname(pathname);
      const db = dbId ? getDatabase(dbId) : undefined;
      const accountId = extractFinanceAccountIdFromPathname(pathname);
      const account = accountId
        ? accounts.find((a) => a.id === accountId)
        : undefined;
      const projectId = extractTodoProjectIdFromPathname(pathname);
      const project = projectId
        ? projects.find((p) => p.id === projectId)
        : undefined;

      const canonicalPath = doc
        ? buildDocHref(doc)
        : db
          ? buildDatabaseHref(db)
          : account
            ? buildFinanceAccountHref(account)
            : project
              ? buildTodoProjectSlugHref(project)
              : null;

      const urlToCopy = canonicalPath
        ? `${origin}${canonicalPath}${suffix}`
        : window.location.href;

      await navigator.clipboard.writeText(urlToCopy);
      showToast("Copied link");
    } catch {
      showToast("Copy failed");
    }
  }, [accounts, docs, getDatabase, pathname, projects, showToast]);

  // Sync native <dialog> open state
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (helpOpen) {
      if (!dialog.open) {
        dialog.showModal();
      }
    } else if (dialog.open) {
      dialog.close();
    }
  }, [helpOpen]);

  // Listen for imperative open event
  useEffect(() => {
    const onOpen = () => setHelpOpen(true);
    window.addEventListener(OPEN_SHORTCUTS_EVENT, onOpen);
    return () => window.removeEventListener(OPEN_SHORTCUTS_EVENT, onOpen);
  }, []);

  // Main global keyboard handler
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.isComposing) return;

      const mod = event.metaKey || event.ctrlKey;
      const key = event.key.toLowerCase();
      const editable = isEditableElement(event.target);
      const dialogOpen = hasOpenModalOrDialog();

      // 1. Modifier shortcuts (work even while focused in inputs unless a dialog blocks them)
      if (mod && !event.altKey) {
        // Cmd/Ctrl + \ -> Toggle left sidebar
        if (!event.shiftKey && event.key === "\\") {
          event.preventDefault();
          clearChord();
          if (window.matchMedia("(min-width: 768px)").matches) {
            updateUiPrefs((prev) => ({
              ...prev,
              desktopSidebarOpen: !(prev.desktopSidebarOpen ?? true),
            }));
          } else {
            onToggleMobileSidebar();
          }
          return;
        }

        // Cmd/Ctrl + . -> Toggle Agent companion panel
        if (!event.shiftKey && event.key === ".") {
          event.preventDefault();
          clearChord();
          if (pathname === "/") {
            focusAgentComposer(true);
          } else {
            setWidgetMode(
              widgetMode === "closed" ? lastOpenWidgetModeRef.current : "closed"
            );
          }
          return;
        }

        // Cmd/Ctrl + , -> Open / toggle Settings
        if (!event.shiftKey && event.key === ",") {
          event.preventDefault();
          clearChord();
          if (settingsOpen) {
            closeSettings();
          } else {
            setHelpOpen(false);
            openSettings();
          }
          return;
        }

        // Cmd/Ctrl + / -> Toggle Keyboard Shortcuts dialog
        if (!event.shiftKey && event.key === "/") {
          event.preventDefault();
          clearChord();
          setHelpOpen((prev) => !prev);
          return;
        }

        // Cmd/Ctrl + Shift + L -> Cycle theme
        if (event.shiftKey && key === "l") {
          event.preventDefault();
          clearChord();
          const next = cycleTheme();
          const label =
            next === "system" ? "System" : next === "light" ? "Light" : "Dark";
          showToast(`Theme: ${label}`);
          return;
        }

        // Cmd/Ctrl + Shift + C -> Copy canonical link
        if (event.shiftKey && key === "c") {
          event.preventDefault();
          clearChord();
          void copyCanonicalLink();
          return;
        }

        // Cmd/Ctrl + Shift + O -> New Agent chat session
        if (event.shiftKey && key === "o") {
          event.preventDefault();
          clearChord();
          createSession();
          showToast("New agent session");
          if (pathname !== "/" && widgetMode === "closed") {
            router.push("/");
          } else {
            requestAnimationFrame(() => focusAgentComposer(pathname === "/"));
          }
          return;
        }

        // Cmd/Ctrl + Shift + K -> Focus Agent composer
        if (event.shiftKey && key === "k") {
          event.preventDefault();
          clearChord();
          if (pathname === "/") {
            focusAgentComposer(true);
          } else {
            if (widgetMode === "closed") {
              setWidgetMode(lastOpenWidgetModeRef.current);
              requestAnimationFrame(() => {
                requestAnimationFrame(() => focusAgentComposer(false));
              });
            } else {
              focusAgentComposer(false);
            }
          }
          return;
        }
      }

      // 2. Alt shortcuts (safe on macOS/Windows/Linux, avoid browser-reserved Cmd+N / Cmd+T)
      if (event.altKey && !mod && !event.shiftKey && !dialogOpen) {
        if (event.code === "KeyN") {
          event.preventDefault();
          clearChord();
          const doc = createDoc();
          router.push(buildDocHref(doc));
          showToast("Created new document");
          return;
        }
        if (event.code === "KeyT") {
          event.preventDefault();
          clearChord();
          const accountId =
            extractFinanceAccountIdFromPathname(pathname) ?? undefined;
          openTransactionDialog({ mode: "new", accountId });
          return;
        }
      }

      // 3. Esc -> Stop active Agent streaming run or close floating widget
      if (
        event.key === "Escape" &&
        !mod &&
        !event.altKey &&
        !event.shiftKey &&
        !dialogOpen
      ) {
        if (chordArmedRef.current) {
          clearChord();
          return;
        }
        if (isStreaming && (pathname === "/" || widgetMode !== "closed")) {
          event.preventDefault();
          void stopRun();
          showToast("Stopped agent run");
          return;
        }
        if (widgetMode === "floating" && !editable) {
          event.preventDefault();
          setWidgetMode("closed");
          return;
        }
      }

      // 4. Single-key & chord shortcuts (only when not typing and no dialog is open)
      if (editable || dialogOpen || mod || event.altKey) {
        if (chordArmedRef.current && key !== "shift") {
          clearChord();
        }
        return;
      }

      // Handle second key of "G" navigation chord
      if (chordArmedRef.current) {
        clearChord();
        if (!event.shiftKey) {
          if (key === "a") {
            event.preventDefault();
            router.push("/");
            return;
          }
          if (key === "d") {
            event.preventDefault();
            router.push("/docs");
            return;
          }
          if (key === "t") {
            event.preventDefault();
            router.push("/todos");
            return;
          }
          if (key === "i") {
            event.preventDefault();
            router.push("/todos/inbox");
            return;
          }
          if (key === "f") {
            event.preventDefault();
            router.push("/finance");
            return;
          }
        }
        return;
      }

      // ? -> Open Keyboard Shortcuts cheat-sheet
      if (event.key === "?") {
        event.preventDefault();
        setHelpOpen(true);
        return;
      }

      if (event.shiftKey) return;

      // G -> Arm navigation chord
      if (key === "g") {
        event.preventDefault();
        chordArmedRef.current = true;
        showToast("Go to: A Agent · D Docs · T Todos · I Inbox · F Finance", 1200);
        chordTimerRef.current = window.setTimeout(() => {
          chordArmedRef.current = false;
          chordTimerRef.current = null;
        }, 1000);
        return;
      }

      // Q -> Global Quick Add Task
      if (key === "q") {
        event.preventDefault();
        const activeProjectId = extractTodoProjectIdFromPathname(pathname);
        openQuickAdd(
          activeProjectId
            ? { defaultProjectId: activeProjectId }
            : pathname === "/todos/inbox"
              ? { defaultProjectId: null }
              : {}
        );
        return;
      }

      // C on /docs* -> New Document
      if (
        key === "c" &&
        (pathname === "/docs" || pathname.startsWith("/docs/"))
      ) {
        event.preventDefault();
        const doc = createDoc();
        router.push(buildDocHref(doc));
        showToast("Created new document");
        return;
      }

      // T on /finance* -> New Transaction
      if (
        key === "t" &&
        (pathname === "/finance" || pathname.startsWith("/finance/"))
      ) {
        event.preventDefault();
        const accountId =
          extractFinanceAccountIdFromPathname(pathname) ?? undefined;
        openTransactionDialog({ mode: "new", accountId });
        return;
      }
    };

    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      clearChord();
    };
  }, [
    clearChord,
    closeSettings,
    copyCanonicalLink,
    createDoc,
    createSession,
    isStreaming,
    onToggleMobileSidebar,
    openQuickAdd,
    openSettings,
    openTransactionDialog,
    pathname,
    router,
    setWidgetMode,
    settingsOpen,
    showToast,
    stopRun,
    widgetMode,
  ]);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current !== null) {
        window.clearTimeout(toastTimerRef.current);
      }
    };
  }, []);

  return (
    <>
      {toast && (
        <div
          role="status"
          aria-live="polite"
          className="pointer-events-none fixed bottom-4 left-1/2 z-50 -translate-x-1/2 rounded-full border border-border bg-surface px-3.5 py-1.5 text-xs font-medium text-foreground shadow-md"
        >
          {toast}
        </div>
      )}

      <dialog
        ref={dialogRef}
        aria-labelledby={titleId}
        onCancel={(event) => {
          event.preventDefault();
          setHelpOpen(false);
        }}
        onClick={(event) => {
          if (event.target === dialogRef.current) {
            setHelpOpen(false);
          }
        }}
        className="m-auto w-[min(36rem,calc(100vw-2rem))] max-h-[min(80dvh,42rem)] overflow-hidden rounded-xl border border-border bg-canvas p-0 text-foreground shadow-xl backdrop:bg-black/50"
      >
        <div className="flex items-center justify-between border-b border-border px-4 py-3">
          <div>
            <h2 id={titleId} className="text-sm font-semibold text-foreground">
              Keyboard Shortcuts
            </h2>
            <p className="text-xs text-muted">
              On Windows/Linux, use Ctrl instead of ⌘ and Alt instead of ⌥.
            </p>
          </div>
          <button
            type="button"
            aria-label="Close keyboard shortcuts"
            onClick={() => setHelpOpen(false)}
            className="inline-flex size-7 items-center justify-center rounded-md text-muted transition-colors hover:bg-secondary hover:text-foreground focus-visible:outline-2 focus-visible:outline-primary"
          >
            <Icon name="x" className="size-4" />
          </button>
        </div>

        <div className="scroll-region max-h-[calc(min(80dvh,42rem)-4rem)] space-y-5 p-4">
          {SHORTCUT_GROUPS.map((group) => (
            <section key={group.title}>
              <h3 className="mb-2 text-xs font-semibold tracking-wide text-muted uppercase">
                {group.title}
              </h3>
              <ul className="divide-y divide-border rounded-lg border border-border bg-surface/50">
                {group.items.map((item) => (
                  <li
                    key={item.description}
                    className="flex items-center justify-between gap-4 px-3 py-2 text-xs"
                  >
                    <span className="text-foreground">{item.description}</span>
                    <span className="flex shrink-0 items-center gap-1">
                      {item.keys.map((k, idx) => (
                        <kbd
                          key={`${item.description}-${k}-${idx}`}
                          className="min-w-5 rounded border border-border bg-canvas px-1.5 py-0.5 text-center font-mono text-[11px] font-medium text-foreground shadow-2xs"
                        >
                          {k}
                        </kbd>
                      ))}
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      </dialog>
    </>
  );
}
