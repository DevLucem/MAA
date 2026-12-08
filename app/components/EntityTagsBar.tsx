"use client";

import { type KeyboardEvent, useMemo, useRef, useState } from "react";
import { Icon } from "../assets/icons";
import { normalizeTag } from "../lib/finance-utils";
import { useWorkspaceTags } from "../lib/use-workspace-tags";
import { openWorkspaceSearch } from "./WorkspaceSearchDialog";

export interface EntityTagsBarProps {
  tags: string[];
  onChange: (nextTags: string[]) => void;
  /** Compact mode for tight headers (e.g. Todo sections). */
  compact?: boolean;
  /** Optional active `#fragment` typed in a sibling title/name field. */
  trailingFragment?: string | null;
  /** Invoked when a suggestion is picked while typing `#fragment` in the sibling title/name field. */
  onPickTrailingSuggestion?: (tag: string) => void;
  className?: string;
}

/**
 * Reusable global `#tag` pill bar with inline `#tag` creation and workspace-wide tag suggestions.
 * Clicking a tag pill opens global Workspace Search filtered to that tag.
 */
export function EntityTagsBar({
  tags,
  onChange,
  compact = false,
  trailingFragment = null,
  onPickTrailingSuggestion,
  className = "",
}: EntityTagsBarProps) {
  const { tags: globalTags } = useWorkspaceTags();
  const [adding, setAdding] = useState(false);
  const [draft, setDraft] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);

  const commitTags = (raw: string) => {
    const pieces = raw
      .split(/[\s,]+/)
      .map((part) => normalizeTag(part.replace(/^#+/, "")))
      .filter((t): t is string => Boolean(t));
    if (pieces.length === 0) return;
    const next = [...tags];
    for (const tag of pieces) {
      if (!next.includes(tag)) next.push(tag);
    }
    if (next.length !== tags.length) {
      onChange(next);
    }
  };

  const removeTag = (target: string) => {
    onChange(tags.filter((t) => t !== target));
  };

  const activeQuery = adding
    ? draft.trim().replace(/^#+/, "").toLowerCase()
    : trailingFragment !== null
      ? trailingFragment.toLowerCase()
      : null;

  const suggestions = useMemo(() => {
    if (activeQuery === null) return [];
    return globalTags
      .filter(
        (tag) =>
          !tags.includes(tag) &&
          (activeQuery === "" || tag.startsWith(activeQuery))
      )
      .slice(0, 6);
  }, [activeQuery, globalTags, tags]);

  const handleKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "Enter" || event.key === "Tab" || event.key === "," || event.key === " ") {
      if (draft.trim()) {
        event.preventDefault();
        commitTags(draft);
        setDraft("");
      } else if (event.key === "Enter") {
        event.preventDefault();
        setAdding(false);
      }
    } else if (event.key === "Escape") {
      event.preventDefault();
      setDraft("");
      setAdding(false);
    } else if (event.key === "Backspace" && draft === "" && tags.length > 0) {
      onChange(tags.slice(0, -1));
    }
  };

  const pillClass = compact
    ? "inline-flex items-center gap-0.5 rounded-full bg-primary/10 py-0 ps-1.5 pe-0.5 text-[11px] font-medium text-primary"
    : "inline-flex items-center gap-0.5 rounded-full bg-primary/10 py-0.5 ps-2 pe-1 text-xs font-medium text-primary";

  return (
    <div className={`flex flex-wrap items-center gap-1.5 ${className}`}>
      {tags.map((tag) => (
        <span key={tag} className={pillClass}>
          <button
            type="button"
            title={`Search #${tag} across workspace`}
            onClick={(e) => {
              e.stopPropagation();
              openWorkspaceSearch(`#${tag}`);
            }}
            className="hover:underline focus-visible:outline-2 focus-visible:outline-primary"
          >
            #{tag}
          </button>
          <button
            type="button"
            aria-label={`Remove tag ${tag}`}
            onClick={(e) => {
              e.stopPropagation();
              removeTag(tag);
            }}
            className="inline-flex size-4 items-center justify-center rounded-full hover:bg-primary/20 focus-visible:outline-2 focus-visible:outline-primary"
          >
            <Icon name="x" className="size-2.5" />
          </button>
        </span>
      ))}

      {adding ? (
        <input
          ref={inputRef}
          type="text"
          autoFocus
          autoComplete="off"
          aria-label="Add tag"
          placeholder="#tag"
          value={draft}
          onChange={(e) => {
            const val = e.target.value;
            if (/[\s,]$/.test(val)) {
              commitTags(val);
              setDraft("");
            } else {
              setDraft(val);
            }
          }}
          onKeyDown={handleKeyDown}
          onBlur={() => {
            if (draft.trim()) commitTags(draft);
            setDraft("");
            setAdding(false);
          }}
          className={
            compact
              ? "h-5 w-24 rounded-full border border-primary/50 bg-canvas px-2 text-[11px] text-foreground placeholder:text-muted focus:outline-none"
              : "h-6 w-28 rounded-full border border-primary/50 bg-canvas px-2.5 text-xs text-foreground placeholder:text-muted focus:outline-none"
          }
        />
      ) : (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            setAdding(true);
            requestAnimationFrame(() => inputRef.current?.focus());
          }}
          aria-label="Add tag"
          title="Add #tag"
          className={
            compact
              ? "inline-flex items-center gap-0.5 rounded-full px-1.5 py-0.5 text-[11px] text-muted transition-colors hover:bg-secondary hover:text-foreground focus-visible:outline-2 focus-visible:outline-primary"
              : "inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs text-muted transition-colors hover:bg-secondary hover:text-foreground focus-visible:outline-2 focus-visible:outline-primary"
          }
        >
          <span>+#tag</span>
        </button>
      )}

      {suggestions.length > 0 && (
        <div
          className="flex flex-wrap items-center gap-1"
          aria-label="Global tag suggestions"
        >
          {suggestions.map((tag) => (
            <button
              key={tag}
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={(e) => {
                e.stopPropagation();
                if (adding) {
                  commitTags(tag);
                  setDraft("");
                  inputRef.current?.focus();
                } else if (onPickTrailingSuggestion) {
                  onPickTrailingSuggestion(tag);
                } else {
                  commitTags(tag);
                }
              }}
              className="rounded-full border border-dashed border-border px-2 py-0.5 text-[11px] text-muted transition-colors hover:border-primary hover:text-foreground focus-visible:outline-2 focus-visible:outline-primary"
            >
              #{tag}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
