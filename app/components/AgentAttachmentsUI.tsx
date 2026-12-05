"use client";

import Link from "next/link";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import { Icon } from "../assets/icons";
import {
  downloadAttachment,
  formatFileSize,
  getAttachmentBadgeLabel,
  MAX_ATTACHMENTS_PER_MESSAGE,
  workspaceDocToAttachment,
} from "../lib/agent-attachments";
import { useDocs } from "../lib/docs-store";
import { buildDocHref } from "../lib/entity-urls";
import type { AgentAttachment } from "../lib/hermes-client";
import { useDismissible } from "../lib/use-dismissible";

/** Native modal lightbox for inspecting an attached inline image at full size. */
export function ImageLightboxDialog({
  image,
  onClose,
}: {
  image: AgentAttachment | null;
  onClose: () => void;
}) {
  const dialogRef = useRef<HTMLDialogElement | null>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (image) {
      if (!dialog.open) {
        dialog.showModal();
      }
    } else if (dialog.open) {
      dialog.close();
    }
  }, [image]);

  if (!image?.dataUrl) return null;

  return (
    <dialog
      ref={dialogRef}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      onClick={(event) => {
        if (event.target === dialogRef.current) {
          onClose();
        }
      }}
      aria-label={`Image preview: ${image.name}`}
      className="m-auto max-h-[92dvh] max-w-[min(92vw,58rem)] overflow-hidden rounded-2xl border border-border bg-surface p-0 text-foreground shadow-2xl backdrop:bg-black/70 backdrop:backdrop-blur-xs"
    >
      <div className="flex items-center justify-between gap-3 border-b border-border bg-canvas/80 px-4 py-2.5">
        <div className="min-w-0">
          <p className="truncate text-xs font-semibold text-foreground">
            {image.name}
          </p>
          <p className="text-[11px] text-muted">
            {formatFileSize(image.size)}
            {image.width && image.height
              ? ` · ${image.width} × ${image.height}`
              : ""}
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          <button
            type="button"
            onClick={() => downloadAttachment(image)}
            className="inline-flex h-7 items-center gap-1 rounded-md border border-border bg-surface px-2.5 text-xs font-medium text-foreground transition-colors hover:bg-secondary focus-visible:outline-2 focus-visible:outline-primary"
          >
            <Icon name="download" className="size-3.5" />
            <span>Download</span>
          </button>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close image preview"
            className="inline-flex size-7 items-center justify-center rounded-md text-muted transition-colors hover:bg-secondary hover:text-foreground focus-visible:outline-2 focus-visible:outline-primary"
          >
            <Icon name="x" className="size-4" />
          </button>
        </div>
      </div>
      <div className="flex max-h-[calc(92dvh-3.5rem)] items-center justify-center overflow-auto bg-canvas/50 p-3">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={image.dataUrl}
          alt={image.name}
          width={image.width}
          height={image.height}
          className="max-h-[calc(92dvh-5.5rem)] max-w-full rounded-lg object-contain"
        />
      </div>
    </dialog>
  );
}

/** Pending attachment strip displayed above the chat composer textarea. */
export function ComposerAttachmentBar({
  attachments,
  errors,
  onRemove,
  onDismissErrors,
  compact = false,
}: {
  attachments: AgentAttachment[];
  errors: string[];
  onRemove: (id: string) => void;
  onDismissErrors: () => void;
  compact?: boolean;
}) {
  const [previewImage, setPreviewImage] = useState<AgentAttachment | null>(null);

  if (attachments.length === 0 && errors.length === 0) return null;

  return (
    <>
      <div className={compact ? "space-y-1.5 pb-1.5" : "space-y-2 pb-2"}>
        {errors.length > 0 && (
          <div
            role="alert"
            className="flex items-start justify-between gap-2 rounded-lg border border-danger/40 bg-danger/10 px-2.5 py-1.5 text-[11px] text-danger"
          >
            <div className="space-y-0.5">
              {errors.map((err, i) => (
                <p key={`${i}-${err}`}>{err}</p>
              ))}
            </div>
            <button
              type="button"
              onClick={onDismissErrors}
              aria-label="Dismiss attachment warning"
              className="inline-flex size-5 shrink-0 items-center justify-center rounded text-danger hover:bg-danger/15 focus-visible:outline-2 focus-visible:outline-danger"
            >
              <Icon name="x" className="size-3" />
            </button>
          </div>
        )}

        {attachments.length > 0 && (
          <div
            aria-label="Pending attachments"
            className="flex flex-wrap items-center gap-2"
          >
            {attachments.map((att) =>
              att.kind === "image" && att.dataUrl ? (
                <div
                  key={att.id}
                  className="group relative shrink-0 overflow-hidden rounded-lg border border-border bg-surface"
                >
                  <button
                    type="button"
                    onClick={() => setPreviewImage(att)}
                    aria-label={`Preview ${att.name}`}
                    title={`${att.name} (${formatFileSize(att.size)})`}
                    className="block focus-visible:outline-2 focus-visible:outline-primary"
                  >
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={att.dataUrl}
                      alt={att.name}
                      width={att.width}
                      height={att.height}
                      className={`object-cover ${compact ? "size-12" : "size-16"}`}
                    />
                  </button>
                  <button
                    type="button"
                    onClick={() => onRemove(att.id)}
                    aria-label={`Remove ${att.name}`}
                    className="absolute top-1 end-1 inline-flex size-5 items-center justify-center rounded-full bg-black/70 text-white transition-opacity hover:bg-black focus-visible:outline-2 focus-visible:outline-primary"
                  >
                    <Icon name="x" className="size-3" />
                  </button>
                </div>
              ) : (
                <div
                  key={att.id}
                  className={`flex max-w-full items-center gap-2 rounded-lg border border-border bg-surface ${
                    compact ? "px-2 py-1 text-[11px]" : "px-2.5 py-1.5 text-xs"
                  }`}
                >
                  <span className="inline-flex size-6 shrink-0 items-center justify-center rounded-md bg-secondary text-primary">
                    <Icon
                      name={att.kind === "doc" ? "document" : "paperclip"}
                      className="size-3.5"
                    />
                  </span>
                  <div className="min-w-0 max-w-44">
                    <p className="truncate font-medium text-foreground">
                      {att.name}
                    </p>
                    <p className="text-[10px] text-muted">
                      {getAttachmentBadgeLabel(att)} · {formatFileSize(att.size)}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => onRemove(att.id)}
                    aria-label={`Remove ${att.name}`}
                    className="inline-flex size-5 shrink-0 items-center justify-center rounded text-muted transition-colors hover:bg-secondary hover:text-foreground focus-visible:outline-2 focus-visible:outline-primary"
                  >
                    <Icon name="x" className="size-3" />
                  </button>
                </div>
              )
            )}
          </div>
        )}
      </div>

      <ImageLightboxDialog
        image={previewImage}
        onClose={() => setPreviewImage(null)}
      />
    </>
  );
}

/** Displays inline images, files, and workspace document chips inside a chat message bubble. */
export function MessageAttachmentList({
  attachments,
  isUser,
  compact = false,
}: {
  attachments?: AgentAttachment[];
  isUser: boolean;
  compact?: boolean;
}) {
  const [previewImage, setPreviewImage] = useState<AgentAttachment | null>(null);

  if (!attachments || attachments.length === 0) return null;

  const images = attachments.filter(
    (att) => att.kind === "image" && Boolean(att.dataUrl)
  );
  const files = attachments.filter(
    (att) => !(att.kind === "image" && Boolean(att.dataUrl))
  );

  return (
    <>
      <div className={compact ? "mb-1.5 space-y-1.5" : "mb-2.5 space-y-2"}>
        {images.length > 0 && (
          <div
            className={`grid gap-1.5 ${
              images.length === 1
                ? "grid-cols-1"
                : images.length === 2
                  ? "grid-cols-2"
                  : compact
                    ? "grid-cols-2"
                    : "grid-cols-3"
            }`}
          >
            {images.map((img) => (
              <button
                key={img.id}
                type="button"
                onClick={() => setPreviewImage(img)}
                aria-label={`View image ${img.name}`}
                className="group relative overflow-hidden rounded-lg border border-black/15 bg-black/10 text-start focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-primary"
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={img.dataUrl}
                  alt={img.name}
                  width={img.width}
                  height={img.height}
                  loading="lazy"
                  decoding="async"
                  className={`w-full object-cover transition-transform duration-150 group-hover:scale-[1.02] ${
                    images.length === 1
                      ? compact
                        ? "max-h-44"
                        : "max-h-72"
                      : compact
                        ? "h-24"
                        : "h-36"
                  }`}
                />
                <span className="pointer-events-none absolute inset-x-0 bottom-0 truncate bg-gradient-to-t from-black/70 to-transparent px-2 py-1 text-[10px] font-medium text-white opacity-0 transition-opacity group-hover:opacity-100">
                  {img.name}
                </span>
              </button>
            ))}
          </div>
        )}

        {files.length > 0 && (
          <div className="flex flex-wrap gap-1.5">
            {files.map((file) => {
              const cardClass = isUser
                ? "border-white/25 bg-white/15 text-current hover:bg-white/20"
                : "border-border bg-canvas/80 text-foreground hover:bg-secondary/60";

              return (
                <div
                  key={file.id}
                  className={`flex max-w-full items-center gap-2 rounded-lg border transition-colors ${cardClass} ${
                    compact ? "px-2 py-1 text-[11px]" : "px-2.5 py-1.5 text-xs"
                  }`}
                >
                  <Icon
                    name={file.kind === "doc" ? "document" : "paperclip"}
                    className="size-3.5 shrink-0 opacity-85"
                  />
                  <div className="min-w-0 max-w-44">
                    <p className="truncate font-medium">{file.name}</p>
                    <p className="text-[10px] opacity-75">
                      {getAttachmentBadgeLabel(file)} · {formatFileSize(file.size)}
                    </p>
                  </div>
                  <div className="flex shrink-0 items-center gap-0.5">
                    {file.kind === "doc" && file.docId && (
                      <Link
                        href={buildDocHref({
                          id: file.docId,
                          title: file.name.replace(/\.md$/i, ""),
                        })}
                        aria-label={`Open workspace document ${file.name}`}
                        title="Open document"
                        className="inline-flex size-6 items-center justify-center rounded opacity-80 transition-opacity hover:opacity-100 focus-visible:outline-2 focus-visible:outline-primary"
                      >
                        <Icon name="external-link" className="size-3" />
                      </Link>
                    )}
                    <button
                      type="button"
                      onClick={() => downloadAttachment(file)}
                      aria-label={`Download ${file.name}`}
                      title="Download"
                      className="inline-flex size-6 items-center justify-center rounded opacity-80 transition-opacity hover:opacity-100 focus-visible:outline-2 focus-visible:outline-primary"
                    >
                      <Icon name="download" className="size-3" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      <ImageLightboxDialog
        image={previewImage}
        onClose={() => setPreviewImage(null)}
      />
    </>
  );
}

/** Popover button allowing users to attach MAA workspace documents directly into the chat. */
export function WorkspaceDocPickerButton({
  attachedDocIds,
  attachmentCount,
  onToggleDoc,
  compact = false,
}: {
  attachedDocIds: Set<string>;
  attachmentCount: number;
  onToggleDoc: (attachment: AgentAttachment, alreadyAttached: boolean) => void;
  compact?: boolean;
}) {
  const { docs } = useDocs();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const searchInputId = useId();
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const popoverRef = useRef<HTMLDivElement | null>(null);

  useDismissible(open, [triggerRef, popoverRef], () => setOpen(false));

  const activeDocs = useMemo(() => {
    const cleanQuery = query.trim().toLowerCase();
    return docs
      .filter((d) => !d.trashedAt)
      .filter((d) =>
        cleanQuery
          ? (d.title || "Untitled").toLowerCase().includes(cleanQuery)
          : true
      )
      .slice(0, 24);
  }, [docs, query]);

  const atLimit = attachmentCount >= MAX_ATTACHMENTS_PER_MESSAGE;

  return (
    <div className="relative">
      <button
        ref={triggerRef}
        type="button"
        aria-expanded={open}
        aria-haspopup="dialog"
        aria-label="Attach workspace document"
        title="Attach workspace document"
        onClick={() => setOpen((prev) => !prev)}
        className={`inline-flex items-center gap-1 rounded-md border transition-colors focus-visible:outline-2 focus-visible:outline-primary ${
          compact ? "h-6 px-1.5 text-[10px]" : "h-7 px-2 text-[11px]"
        } ${
          open || attachedDocIds.size > 0
            ? "border-primary/40 bg-primary/10 font-medium text-foreground"
            : "border-border bg-surface text-muted hover:text-foreground"
        }`}
      >
        <Icon name="document" className={compact ? "size-3" : "size-3.5"} />
        {!compact && <span>Doc</span>}
      </button>

      {open && (
        <div
          ref={popoverRef}
          role="dialog"
          aria-label="Attach workspace document"
          className={`absolute bottom-full start-0 z-50 mb-1.5 overflow-hidden rounded-xl border border-border bg-surface shadow-xl ${
            compact ? "w-64" : "w-72"
          }`}
        >
          <div className="border-b border-border p-2">
            <label htmlFor={searchInputId} className="sr-only">
              Filter workspace documents
            </label>
            <div className="flex items-center gap-1.5 rounded-md border border-border bg-canvas px-2 py-1">
              <Icon name="search" className="size-3.5 shrink-0 text-muted" />
              <input
                id={searchInputId}
                type="search"
                value={query}
                onChange={(e) => setQuery(e.currentTarget.value)}
                placeholder="Search workspace docs…"
                autoFocus
                className="w-full bg-transparent text-xs text-foreground placeholder:text-muted focus:outline-none"
              />
            </div>
          </div>

          <div className="scroll-region max-h-56 p-1.5">
            {activeDocs.length === 0 ? (
              <p className="px-2 py-4 text-center text-xs text-muted">
                No matching workspace documents.
              </p>
            ) : (
              <ul className="space-y-0.5">
                {activeDocs.map((doc) => {
                  const isAttached = attachedDocIds.has(doc.id);
                  const disabled = !isAttached && atLimit;
                  return (
                    <li key={doc.id}>
                      <button
                        type="button"
                        disabled={disabled}
                        onClick={() => {
                          onToggleDoc(workspaceDocToAttachment(doc), isAttached);
                        }}
                        className={`flex w-full items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-start text-xs transition-colors focus-visible:outline-2 focus-visible:outline-primary disabled:opacity-40 ${
                          isAttached
                            ? "bg-primary/10 font-medium text-foreground"
                            : "text-foreground hover:bg-secondary/70"
                        }`}
                      >
                        <span className="flex min-w-0 items-center gap-1.5">
                          <Icon
                            name="document"
                            className="size-3.5 shrink-0 text-muted"
                          />
                          <span className="truncate">
                            {doc.title.trim() || "Untitled"}
                          </span>
                        </span>
                        {isAttached && (
                          <span className="shrink-0 rounded bg-primary/15 px-1.5 py-0.5 text-[10px] font-semibold text-primary">
                            Added
                          </span>
                        )}
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
