"use client";

import { usePathname, useRouter } from "next/navigation";
import { useEffect } from "react";
import { Icon } from "../assets/icons";
import { useDocs } from "../lib/docs-store";
import { buildDocHref, isSameLogicalPathname } from "../lib/entity-urls";
import { useSidePeek } from "../lib/side-peek-store";
import { DocEditor } from "./DocEditor";

/** Notion-style side peek: renders a doc beside the current page without leaving it. */
export function SidePeekPanel() {
  const pathname = usePathname();
  const router = useRouter();
  const { peek, closePeek } = useSidePeek();
  const { getDoc } = useDocs();

  const visible = Boolean(peek && isSameLogicalPathname(peek.pathname, pathname));
  const docId = visible ? peek!.docId : null;
  const peekDoc = docId ? getDoc(docId) : undefined;
  const title = peekDoc?.title.trim() || "Untitled";

  useEffect(() => {
    if (!visible) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented) return;
      const active = document.activeElement as HTMLElement | null;
      if (
        active &&
        (active.isContentEditable ||
          ["INPUT", "TEXTAREA", "SELECT"].includes(active.tagName))
      ) {
        return;
      }
      try {
        if (document.querySelector(":popover-open, dialog[open]")) return;
      } catch {
        if (document.querySelector("dialog[open]")) return;
      }
      closePeek();
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [closePeek, visible]);

  if (!docId || !peekDoc) return null;

  return (
    <aside
      aria-label={`Side peek: ${title}`}
      className="fixed inset-x-0 top-12 bottom-0 z-30 flex flex-col border-s border-border bg-canvas shadow-xl md:static md:z-auto md:w-[min(46rem,55%)] md:min-w-96 md:shrink-0 md:shadow-none"
    >
      <div className="flex h-10 shrink-0 items-center gap-1 border-b border-border px-2">
        <button
          type="button"
          aria-label="Close side peek"
          title="Close side peek"
          onClick={closePeek}
          className="inline-flex size-7 items-center justify-center rounded-md text-muted transition-colors hover:bg-secondary hover:text-foreground focus-visible:outline-2 focus-visible:outline-primary"
        >
          <Icon name="chevrons-right" className="size-4" />
        </button>
        <button
          type="button"
          aria-label="Open as full page"
          title="Open as full page"
          onClick={() => {
            closePeek();
            router.push(buildDocHref(peekDoc));
          }}
          className="inline-flex size-7 items-center justify-center rounded-md text-muted transition-colors hover:bg-secondary hover:text-foreground focus-visible:outline-2 focus-visible:outline-primary"
        >
          <Icon name="maximize" className="size-3.5" />
        </button>
      </div>
      <div className="scroll-region min-h-0 flex-1">
        <DocEditor key={docId} docId={docId} />
      </div>
    </aside>
  );
}
