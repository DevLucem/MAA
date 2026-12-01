"use client";

import { useState } from "react";
import { Icon } from "../assets/icons";
import {
  DEFAULT_PAGE_ICONS,
  isImageIconUrl,
  normalizeImageIconUrl,
  normalizeKeyboardIcon,
  searchIconCatalog,
  splitGraphemes,
} from "../lib/icon-utils";
import { ItemIcon } from "./ItemIcon";

interface IconPickerPopoverProps {
  selectedIcon?: string;
  label?: string;
  className?: string;
  onSelect: (icon: string | undefined) => void;
}

type PickerTab = "icons" | "link";

/**
 * Shared Notion-style icon picker supporting emoji/emoticon/word search,
 * direct keyboard symbol/emoji/monogram entry, and image URL pasting.
 */
export function IconPickerPopover({
  selectedIcon,
  label = "Choose icon",
  className = "mt-1",
  onSelect,
}: IconPickerPopoverProps) {
  const initialIsUrl = Boolean(selectedIcon && isImageIconUrl(selectedIcon));
  const [activeTab, setActiveTab] = useState<PickerTab>(
    initialIsUrl ? "link" : "icons"
  );
  const [query, setQuery] = useState("");
  const [urlDraft, setUrlDraft] = useState(
    initialIsUrl && selectedIcon ? selectedIcon : ""
  );
  const [urlError, setUrlError] = useState<string | null>(null);
  const [previewFailedUrl, setPreviewFailedUrl] = useState<string | null>(null);

  const trimmedQuery = query.trim();
  const pastedUrlFromSearch = normalizeImageIconUrl(trimmedQuery);
  const searchResults = searchIconCatalog(trimmedQuery);

  const keyboardCandidate =
    trimmedQuery && !pastedUrlFromSearch
      ? normalizeKeyboardIcon(trimmedQuery)
      : undefined;
  const queryGraphemes = splitGraphemes(trimmedQuery);
  const isPlainSearchWord = /^[a-z0-9\s]{2,}$/i.test(trimmedQuery);
  const showKeyboardOption = Boolean(
    keyboardCandidate &&
      (searchResults.length === 0 ||
        !isPlainSearchWord ||
        queryGraphemes.length <= 4)
  );

  const trimmedUrlDraft = urlDraft.trim();
  const validatedDraftUrl = normalizeImageIconUrl(trimmedUrlDraft);

  const handleSearchKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.key !== "Enter") return;
    event.preventDefault();

    if (pastedUrlFromSearch) {
      onSelect(pastedUrlFromSearch);
      return;
    }

    if (searchResults.length > 0 && isPlainSearchWord) {
      onSelect(searchResults[0].emoji);
      return;
    }

    if (
      searchResults.length > 0 &&
      searchResults[0].emoji === trimmedQuery
    ) {
      onSelect(searchResults[0].emoji);
      return;
    }

    if (
      searchResults.length > 0 &&
      searchResults.some((entry) =>
        entry.emoticons?.some(
          (emo) => emo.toLowerCase() === trimmedQuery.toLowerCase()
        )
      )
    ) {
      onSelect(searchResults[0].emoji);
      return;
    }

    if (keyboardCandidate) {
      onSelect(keyboardCandidate);
      return;
    }

    if (searchResults.length > 0) {
      onSelect(searchResults[0].emoji);
    }
  };

  const handleSubmitUrl = (event: React.FormEvent) => {
    event.preventDefault();
    const valid = normalizeImageIconUrl(urlDraft);
    if (!valid) {
      setUrlError("Enter a valid https://, http://, /, or image data URL.");
      return;
    }
    setUrlError(null);
    onSelect(valid);
  };

  return (
    <div
      role="dialog"
      aria-label={label}
      className={`absolute start-0 top-full z-30 w-80 max-w-[calc(100vw-2rem)] rounded-lg border border-border bg-canvas p-2.5 shadow-lg ${className}`}
    >
      {/* Header tabs & actions */}
      <div className="flex items-center justify-between gap-2 border-b border-border pb-2">
        <div role="tablist" aria-label="Icon source" className="flex items-center gap-1">
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "icons"}
            onClick={() => setActiveTab("icons")}
            className={`rounded px-2 py-1 text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-primary ${
              activeTab === "icons"
                ? "bg-secondary text-foreground"
                : "text-muted hover:bg-secondary/60 hover:text-foreground"
            }`}
          >
            Icons
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "link"}
            onClick={() => setActiveTab("link")}
            className={`rounded px-2 py-1 text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-primary ${
              activeTab === "link"
                ? "bg-secondary text-foreground"
                : "text-muted hover:bg-secondary/60 hover:text-foreground"
            }`}
          >
            Image URL
          </button>
        </div>

        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => {
              const pool = DEFAULT_PAGE_ICONS.filter((emoji) => emoji !== selectedIcon);
              const picked =
                pool[Math.floor(Math.random() * pool.length)] ??
                DEFAULT_PAGE_ICONS[0];
              onSelect(picked);
            }}
            className="rounded px-2 py-1 text-xs font-medium text-muted hover:bg-secondary hover:text-foreground focus-visible:outline-2 focus-visible:outline-primary"
          >
            Random
          </button>
          {selectedIcon && (
            <button
              type="button"
              onClick={() => onSelect(undefined)}
              className="rounded px-2 py-1 text-xs font-medium text-muted hover:bg-secondary hover:text-danger focus-visible:outline-2 focus-visible:outline-primary"
            >
              Remove
            </button>
          )}
        </div>
      </div>

      {activeTab === "icons" ? (
        <div className="pt-2">
          {/* Unified search + keyboard entry */}
          <div className="relative flex items-center">
            <Icon
              name="search"
              className="pointer-events-none absolute start-2.5 size-3.5 text-muted"
            />
            <input
              type="text"
              autoFocus
              aria-label="Search icons or type custom icon"
              placeholder="Search words, :) or type any icon…"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={handleSearchKeyDown}
              className="h-8 w-full rounded-md border border-border bg-surface ps-8 pe-7 text-xs text-foreground placeholder:text-muted focus-visible:outline-2 focus-visible:outline-primary"
            />
            {query && (
              <button
                type="button"
                aria-label="Clear search"
                onClick={() => setQuery("")}
                className="absolute end-1.5 inline-flex size-5 items-center justify-center rounded text-muted hover:bg-secondary hover:text-foreground focus-visible:outline-2 focus-visible:outline-primary"
              >
                <Icon name="x" className="size-3" />
              </button>
            )}
          </div>

          {/* Smart URL detection inside search box */}
          {pastedUrlFromSearch && (
            <div className="mt-2 flex items-center justify-between gap-2 rounded-md border border-border bg-surface p-2">
              <div className="flex min-w-0 items-center gap-2">
                <ItemIcon
                  icon={pastedUrlFromSearch}
                  imageClassName="size-6 rounded"
                />
                <span className="truncate text-xs text-muted">
                  {pastedUrlFromSearch}
                </span>
              </div>
              <button
                type="button"
                onClick={() => onSelect(pastedUrlFromSearch)}
                className="primary shrink-0 rounded px-2.5 py-1 text-xs font-medium"
              >
                Use image
              </button>
            </div>
          )}

          {/* Direct keyboard icon action */}
          {showKeyboardOption && keyboardCandidate && (
            <button
              type="button"
              onClick={() => onSelect(keyboardCandidate)}
              className="mt-2 flex w-full items-center justify-between gap-2 rounded-md border border-border bg-surface px-2.5 py-1.5 text-start text-xs transition-colors hover:bg-secondary focus-visible:outline-2 focus-visible:outline-primary"
            >
              <span className="flex min-w-0 items-center gap-2">
                <span className="inline-flex size-6 shrink-0 items-center justify-center rounded border border-border bg-canvas text-sm font-semibold text-foreground">
                  {keyboardCandidate}
                </span>
                <span className="truncate text-foreground">
                  Use <strong className="font-semibold">{keyboardCandidate}</strong> from keyboard
                </span>
              </span>
              {searchResults.length === 0 && (
                <kbd className="rounded border border-border bg-canvas px-1.5 py-0.5 text-[10px] text-muted">
                  Enter
                </kbd>
              )}
            </button>
          )}

          {/* Searchable emoji grid */}
          {!pastedUrlFromSearch && (
            <>
              {searchResults.length > 0 ? (
                <div className="mt-2 grid max-h-52 grid-cols-7 gap-1 overflow-y-auto">
                  {searchResults.map((entry) => (
                    <button
                      key={entry.emoji}
                      type="button"
                      title={entry.label}
                      aria-label={`Use ${entry.emoji} icon`}
                      onClick={() => onSelect(entry.emoji)}
                      className={`inline-flex size-9 items-center justify-center rounded-md text-xl transition-colors hover:bg-secondary focus-visible:outline-2 focus-visible:outline-primary ${
                        selectedIcon === entry.emoji ? "bg-secondary ring-1 ring-primary/40" : ""
                      }`}
                    >
                      {entry.emoji}
                    </button>
                  ))}
                </div>
              ) : (
                <p className="py-4 text-center text-xs text-muted">
                  No matching emojis in catalog — use your keyboard icon above.
                </p>
              )}
              <p className="mt-2 border-t border-border pt-1.5 text-[11px] text-muted">
                Type words, emoticons (<code>:)</code>, <code>&lt;3</code>), any key/emoji, or paste an image URL.
              </p>
            </>
          )}
        </div>
      ) : (
        <form onSubmit={handleSubmitUrl} className="space-y-2.5 pt-2.5">
          <div>
            <label
              htmlFor="icon-picker-url-input"
              className="mb-1 block text-xs font-medium text-muted"
            >
              Image URL
            </label>
            <input
              id="icon-picker-url-input"
              type="text"
              inputMode="url"
              autoFocus
              value={urlDraft}
              onChange={(e) => {
                setUrlDraft(e.target.value);
                setUrlError(null);
              }}
              placeholder="https://example.com/icon.png"
              className="h-8 w-full rounded-md border border-border bg-surface px-2.5 text-xs text-foreground placeholder:text-muted focus-visible:outline-2 focus-visible:outline-primary"
            />
            {urlError && (
              <p role="alert" className="mt-1 text-[11px] text-danger">
                {urlError}
              </p>
            )}
          </div>

          {validatedDraftUrl && (
            <div className="flex items-center gap-2.5 rounded-md border border-border bg-surface p-2">
              <div className="inline-flex size-9 shrink-0 items-center justify-center overflow-hidden rounded-md border border-border bg-canvas">
                {previewFailedUrl === validatedDraftUrl ? (
                  <Icon name="image" className="size-4 text-muted" />
                ) : (
                  // eslint-disable-next-line @next/next/no-img-element -- Live preview for arbitrary user-supplied icon URL
                  <img
                    src={validatedDraftUrl}
                    alt="Icon preview"
                    onError={() => setPreviewFailedUrl(validatedDraftUrl)}
                    onLoad={() => {
                      if (previewFailedUrl === validatedDraftUrl) {
                        setPreviewFailedUrl(null);
                      }
                    }}
                    className="size-8 rounded object-cover"
                  />
                )}
              </div>
              <div className="min-w-0 flex-1">
                <p className="truncate text-xs font-medium text-foreground">
                  {previewFailedUrl === validatedDraftUrl
                    ? "Preview failed to load (you can still apply)"
                    : "Image preview"}
                </p>
                <p className="truncate text-[11px] text-muted">
                  {validatedDraftUrl}
                </p>
              </div>
            </div>
          )}

          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] text-muted">
              Works with PNG, SVG, JPG, WebP, or ICO
            </span>
            <button
              type="submit"
              className="primary inline-flex h-8 shrink-0 items-center rounded-md px-3 text-xs font-medium"
            >
              Submit
            </button>
          </div>
        </form>
      )}
    </div>
  );
}
