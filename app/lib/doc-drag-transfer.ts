export const DOC_DRAG_MIME = "application/x-maa-doc-drag";

export interface ActiveDocDrag {
  docId: string;
  /** Present when dragging a page-link block from a document body. */
  sourceBlockId?: string;
  /** Present when dragging a row from an inline database. */
  sourceDatabaseId?: string;
}

let activeDocDrag: ActiveDocDrag | null = null;

/** Begins an HTML5 drag representing a doc (either a page-link sub-page or a database row). */
export function startDocDrag(
  dataTransfer: DataTransfer,
  payload: ActiveDocDrag
) {
  activeDocDrag = payload;
  dataTransfer.effectAllowed = "move";
  try {
    dataTransfer.setData(DOC_DRAG_MIME, JSON.stringify(payload));
  } catch {
    // Some browsers may restrict custom MIME types in synthetic drag events.
  }
}

/** Returns the active in-memory doc drag payload (safe to read during dragover). */
export function getActiveDocDrag(): ActiveDocDrag | null {
  return activeDocDrag;
}

/** Reads the doc drag payload during drop (prefers DataTransfer, falls back to active drag). */
export function readDocDragFromEvent(
  dataTransfer: DataTransfer | null
): ActiveDocDrag | null {
  if (dataTransfer) {
    const raw = dataTransfer.getData(DOC_DRAG_MIME);
    if (raw) {
      try {
        const parsed = JSON.parse(raw) as Partial<ActiveDocDrag>;
        if (typeof parsed?.docId === "string" && parsed.docId) {
          return {
            docId: parsed.docId,
            ...(typeof parsed.sourceBlockId === "string"
              ? { sourceBlockId: parsed.sourceBlockId }
              : {}),
            ...(typeof parsed.sourceDatabaseId === "string"
              ? { sourceDatabaseId: parsed.sourceDatabaseId }
              : {}),
          };
        }
      } catch {
        // Fall back to in-memory payload
      }
    }
  }
  return activeDocDrag;
}

/** Clears the active in-memory doc drag state. */
export function endDocDrag() {
  activeDocDrag = null;
}
