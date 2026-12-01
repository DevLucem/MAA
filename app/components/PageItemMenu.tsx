"use client";

import { useRouter } from "next/navigation";
import { type CSSProperties, useId } from "react";
import { Icon } from "../assets/icons";
import { buildDocHref } from "../lib/entity-urls";
import { useSidePeek } from "../lib/side-peek-store";
import { useMoveToTrash } from "../lib/use-move-to-trash";
import { useToolbarMenu } from "./toolbar/useToolbarMenu";

interface PageItemMenuProps {
  docId: string;
  title: string;
  /** Extra classes for the trigger (e.g. positioning). */
  className?: string;
}

const ITEM_CLASS =
  "flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-start text-sm transition-colors hover:bg-secondary focus-visible:bg-secondary focus-visible:outline-none";

/**
 * Hover-revealed `...` menu for a page reference (sub-page block, database row/card)
 * with Open in side peek, Open as full page, and Move to trash.
 * Place inside an element with the `group/peekitem` class so it reveals on hover.
 */
export function PageItemMenu({ docId, title, className = "" }: PageItemMenuProps) {
  const router = useRouter();
  const { openPeek } = useSidePeek();
  const moveToTrash = useMoveToTrash();

  const triggerId = useId();
  const popoverId = useId();
  const anchorName = `--page-item-${triggerId.replace(/[^a-zA-Z0-9_-]/g, "")}`;
  const { menuTriggerRef, menuPopoverRef, menuGroupRef, menuOpen, closeMenu } =
    useToolbarMenu(docId);

  return (
    <>
      <button
        ref={menuTriggerRef}
        id={triggerId}
        type="button"
        aria-label={`More options for ${title}`}
        aria-haspopup="menu"
        aria-expanded={menuOpen}
        title="More options"
        style={{ anchorName } as CSSProperties}
        {...({
          commandfor: popoverId,
          command: "toggle-popover",
        } as Record<string, string>)}
        onClick={(e) => e.stopPropagation()}
        onDragStart={(e) => e.preventDefault()}
        draggable={false}
        className={`inline-flex size-6 shrink-0 items-center justify-center rounded text-muted transition-opacity hover:bg-secondary hover:text-foreground focus-visible:opacity-100 focus-visible:outline-2 focus-visible:outline-primary ${
          menuOpen
            ? "bg-secondary text-foreground opacity-100"
            : "opacity-0 group-focus-within/peekitem:opacity-100 group-hover/peekitem:opacity-100 pointer-coarse:opacity-100"
        } ${className}`}
      >
        <Icon name="ellipsis" className="size-4" />
      </button>
      <div
        ref={menuPopoverRef}
        id={popoverId}
        {...({ popover: "auto" } as Record<string, string>)}
        style={{ positionAnchor: anchorName } as CSSProperties}
        className="toolbar-popover w-52 rounded-lg border border-border bg-canvas p-1.5 text-foreground shadow-lg"
      >
        <div
          ref={menuGroupRef}
          {...({ focusgroup: "menu nomemory" } as Record<string, string>)}
          aria-labelledby={triggerId}
          className="flex flex-col"
        >
          <button
            type="button"
            onClick={() => {
              closeMenu();
              openPeek(docId);
            }}
            className={`${ITEM_CLASS} text-foreground`}
          >
            <Icon name="panel-right" className="size-4 text-muted" />
            <span>Open in side peek</span>
          </button>
          <button
            type="button"
            onClick={() => {
              closeMenu();
              router.push(buildDocHref({ id: docId, title }));
            }}
            className={`${ITEM_CLASS} text-foreground`}
          >
            <Icon name="maximize" className="size-4 text-muted" />
            <span>Open as full page</span>
          </button>
          <hr className="my-1 border-border" />
          <button
            type="button"
            onClick={() => {
              closeMenu();
              moveToTrash(docId);
            }}
            className={`${ITEM_CLASS} text-danger`}
          >
            <Icon name="trash" className="size-4" />
            <span>Move to trash</span>
          </button>
        </div>
      </div>
    </>
  );
}
