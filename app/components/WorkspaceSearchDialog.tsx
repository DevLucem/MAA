"use client";

import { useRouter } from "next/navigation";
import {
  type KeyboardEvent,
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from "react";
import { Icon } from "../assets/icons";
import { useDocs } from "../lib/docs-store";
import { useFinance } from "../lib/finance-store";
import {
  collectWorkspaceTags,
  searchWorkspaceItems,
  type WorkspaceSearchResult,
} from "../lib/inline-mentions";
import { useTodos } from "../lib/todos-store";
import { ItemIcon } from "./ItemIcon";

const OPEN_SEARCH_EVENT = "maa-open-workspace-search";

/** Dispatches a global event to open the workspace Search & Tag finder modal. */
export function openWorkspaceSearch(initialQuery = ""): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(
    new CustomEvent<{ query?: string }>(OPEN_SEARCH_EVENT, {
      detail: { query: initialQuery },
    })
  );
}

function resultFallbackIcon(
  kind: WorkspaceSearchResult["kind"]
): "document" | "wallet" | "hash" | "list" | "database" | "check-circle" {
  switch (kind) {
    case "page":
    case "heading":
      return "document";
    case "database":
      return "database";
    case "account":
    case "transaction":
      return "wallet";
    case "project":
      return "hash";
    case "section":
      return "list";
    case "task":
      return "check-circle";
  }
}

/** Global Cmd/Ctrl+K modal to search Pages, Headings, Databases, Accounts, Transactions, Projects, Sections, Tasks, and `#tags`. */
export function WorkspaceSearchDialog() {
  const router = useRouter();
  const titleId = useId();
  const inputId = useId();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const { docs, databases } = useDocs();
  const { accounts, transactions } = useFinance();
  const { projects, sections, tasks, openTaskModal } = useTodos();

  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [selectionState, setSelectionState] = useState<{
    query: string;
    index: number;
  }>({ query: "", index: 0 });

  const corpus = useMemo(
    () => ({
      docs,
      databases,
      accounts,
      transactions,
      projects,
      sections,
      tasks,
    }),
    [accounts, databases, docs, projects, sections, tasks, transactions]
  );

  const allTags = useMemo(
    () => (open ? collectWorkspaceTags(corpus).slice(0, 14) : []),
    [corpus, open]
  );

  const results = useMemo(
    () => (open ? searchWorkspaceItems(query, corpus) : []),
    [corpus, open, query]
  );

  const activeIndex =
    selectionState.query === query
      ? Math.min(selectionState.index, Math.max(0, results.length - 1))
      : 0;

  const openWithQuery = useCallback((initial: string) => {
    setQuery(initial);
    setSelectionState({ query: initial, index: 0 });
    setOpen(true);
  }, []);

  const close = useCallback(() => {
    setOpen(false);
  }, []);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open) {
      if (!dialog.open) {
        dialog.showModal();
      }
      requestAnimationFrame(() => {
        inputRef.current?.focus();
        const len = inputRef.current?.value.length ?? 0;
        inputRef.current?.setSelectionRange(len, len);
      });
    } else if (dialog.open) {
      dialog.close();
    }
  }, [open]);

  useEffect(() => {
    const onOpenEvent = (event: Event) => {
      const initial =
        (event as CustomEvent<{ query?: string }>).detail?.query ?? "";
      openWithQuery(initial);
    };

    const onKeyDown = (event: globalThis.KeyboardEvent) => {
      if (
        !event.altKey &&
        (event.metaKey || event.ctrlKey) &&
        event.key.toLowerCase() === "k"
      ) {
        event.preventDefault();
        openWithQuery("");
      }
    };

    window.addEventListener(OPEN_SEARCH_EVENT, onOpenEvent);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener(OPEN_SEARCH_EVENT, onOpenEvent);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [openWithQuery]);

  const navigateToResult = useCallback(
    (item: WorkspaceSearchResult) => {
      close();
      router.push(item.href);
      if (item.taskId) {
        openTaskModal(item.taskId);
      }
    },
    [close, openTaskModal, router]
  );

  const handleInputKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (results.length === 0) return;

    if (event.key === "ArrowDown") {
      event.preventDefault();
      setSelectionState({
        query,
        index: (activeIndex + 1) % results.length,
      });
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      setSelectionState({
        query,
        index: (activeIndex - 1 + results.length) % results.length,
      });
    } else if (event.key === "Enter") {
      const target = results[activeIndex];
      if (!target) return;
      event.preventDefault();
      navigateToResult(target);
    }
  };

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      {...({ closedby: "any" } as Record<string, string>)}
      onClose={close}
      onClick={(event) => {
        if (event.target === dialogRef.current) {
          close();
        }
      }}
      className="settings-dialog m-auto w-[min(94vw,38rem)] max-h-[min(84dvh,40rem)] overflow-hidden rounded-xl border border-border bg-surface p-0 text-foreground shadow-2xl"
    >
      <div className="flex max-h-[min(84dvh,40rem)] flex-col">
        <h2 id={titleId} className="sr-only">
          Search workspace
        </h2>

        <div className="flex items-center gap-2 border-b border-border bg-canvas px-4 py-3">
          <Icon name="search" className="size-4 shrink-0 text-muted" />
          <label htmlFor={inputId} className="sr-only">
            Search pages, tasks, transactions, or tags
          </label>
          <input
            ref={inputRef}
            id={inputId}
            type="search"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setSelectionState({ query: e.target.value, index: 0 });
            }}
            onKeyDown={handleInputKeyDown}
            placeholder="Search pages, tasks, transactions, or #tags…"
            className="min-w-0 flex-1 bg-transparent text-sm text-foreground placeholder:text-muted focus:outline-none"
          />
          <button
            type="button"
            aria-label="Close search"
            onClick={close}
            className="inline-flex size-7 items-center justify-center rounded-md text-muted transition-colors hover:bg-secondary hover:text-foreground focus-visible:outline-2 focus-visible:outline-primary"
          >
            <Icon name="x" className="size-4" />
          </button>
        </div>

        {allTags.length > 0 && (
          <div
            aria-label="Tags across workspace"
            className="flex flex-wrap items-center gap-1.5 border-b border-border/70 bg-canvas/50 px-4 py-2"
          >
            <span className="text-[11px] font-medium text-muted">Tags:</span>
            {allTags.map((t) => {
              const tagQuery = `#${t.tag}`;
              const isActive =
                query.trim().toLowerCase() === tagQuery.toLowerCase();
              return (
                <button
                  key={t.tag}
                  type="button"
                  onClick={() => {
                    const next = isActive ? "" : tagQuery;
                    setQuery(next);
                    setSelectionState({ query: next, index: 0 });
                    inputRef.current?.focus();
                  }}
                  className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium transition-colors focus-visible:outline-2 focus-visible:outline-primary ${
                    isActive
                      ? "bg-primary text-primary-foreground"
                      : "bg-primary/10 text-primary hover:bg-primary/20"
                  }`}
                >
                  <span>#{t.tag}</span>
                  <span className="opacity-70">{t.count}</span>
                </button>
              );
            })}
          </div>
        )}

        <div className="scroll-region min-h-0 flex-1 p-2">
          {results.length === 0 ? (
            <div className="py-10 text-center text-xs text-muted">
              {query.trim().startsWith("#")
                ? `No content tagged ${query.trim()}`
                : query.trim()
                  ? `No results for "${query.trim()}"`
                  : "Nothing in the workspace yet"}
            </div>
          ) : (
            <ul className="space-y-0.5">
              {results.map((item, idx) => {
                const isSelected = idx === activeIndex;
                return (
                  <li key={item.id}>
                    <button
                      type="button"
                      onMouseEnter={() =>
                        setSelectionState({ query, index: idx })
                      }
                      onClick={() => navigateToResult(item)}
                      className={`flex w-full items-start gap-2.5 rounded-lg px-2.5 py-2 text-start transition-colors ${
                        isSelected
                          ? "bg-secondary text-foreground"
                          : "hover:bg-secondary/60"
                      }`}
                    >
                      <span className="mt-0.5 inline-flex size-5 shrink-0 items-center justify-center">
                        {item.icon ? (
                          <ItemIcon
                            icon={item.icon}
                            imageClassName="size-4 rounded-sm"
                            textClassName="text-sm leading-none"
                            compactTextClassName="text-[11px] font-semibold leading-none"
                          />
                        ) : (
                          <Icon
                            name={resultFallbackIcon(item.kind)}
                            className="size-4 text-muted"
                          />
                        )}
                      </span>

                      <span className="min-w-0 flex-1">
                        <span className="flex items-center gap-2">
                          <span className="truncate text-sm font-medium text-foreground">
                            {item.label}
                          </span>
                          {item.subtitle && (
                            <span className="truncate text-xs text-muted">
                              {item.subtitle}
                            </span>
                          )}
                        </span>
                        {item.snippet && (
                          <span className="mt-0.5 block truncate text-xs text-muted">
                            {item.snippet}
                          </span>
                        )}
                      </span>

                      <span className="mt-0.5 shrink-0 rounded bg-canvas px-1.5 py-0.5 text-[10px] font-medium text-muted">
                        {item.badge}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </div>
    </dialog>
  );
}
