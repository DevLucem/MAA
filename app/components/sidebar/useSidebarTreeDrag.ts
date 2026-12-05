"use client";

import type React from "react";
import { type RefObject, useCallback, useEffect, useRef, useState } from "react";

export type MoveTreeTarget =
  | { type: "root"; position: "start" | "end" }
  | { type: "item"; targetId: string; placement: "before" | "after" | "inside" };

export interface TreeDragItem {
  id: string;
  parentId?: string;
}

interface UseSidebarTreeDragOptions<T extends TreeDragItem> {
  items: T[];
  roots: T[];
  childrenByParent: Map<string, T[]>;
  navRef: RefObject<HTMLElement | null>;
  rootLabel: string;
  getLabel: (item: T) => string;
  isDescendant: (candidateId: string, ancestorId: string) => boolean;
  moveItem: (itemId: string, target: MoveTreeTarget) => boolean;
  onExpandItem: (itemId: string) => void;
  announce: (message: string) => void;
}

/** Reusable pointer drag-and-drop and keyboard reordering hook for hierarchical sidebar trees. */
export function useSidebarTreeDrag<T extends TreeDragItem>({
  items,
  roots,
  childrenByParent,
  navRef,
  rootLabel,
  getLabel,
  isDescendant,
  moveItem,
  onExpandItem,
  announce,
}: UseSidebarTreeDragOptions<T>) {
  const handleRefs = useRef<Map<string, HTMLButtonElement>>(new Map());
  const suppressNextClickRef = useRef(false);
  const isKeyboardMovingRef = useRef(false);
  const activePointerIdRef = useRef<number | null>(null);
  const dropTargetRef = useRef<MoveTreeTarget | null>(null);

  const pendingDragRef = useRef<{
    itemId: string;
    pointerId: number;
    startX: number;
    startY: number;
    captureEl: HTMLElement;
    fromHandle: boolean;
    started: boolean;
  } | null>(null);

  const [draggedId, setDraggedId] = useState<string | null>(null);
  const [dropTarget, setDropTarget] = useState<MoveTreeTarget | null>(null);
  const [grabbedId, setGrabbedId] = useState<string | null>(null);

  const registerHandleRef = useCallback(
    (id: string, el: HTMLButtonElement | null) => {
      if (el) {
        handleRefs.current.set(id, el);
      } else {
        handleRefs.current.delete(id);
      }
    },
    []
  );

  const resolveDropTarget = useCallback(
    (
      clientX: number,
      clientY: number,
      draggingId: string
    ): MoveTreeTarget | null => {
      const nav = navRef.current;
      if (!nav) return null;
      const navRect = nav.getBoundingClientRect();
      if (clientX < navRect.left - 24 || clientX > navRect.right + 24) {
        return null;
      }

      const rootTopEl = nav.querySelector<HTMLElement>("[data-tree-root-top]");
      if (rootTopEl) {
        const topRect = rootTopEl.getBoundingClientRect();
        if (clientY >= topRect.top - 4 && clientY <= topRect.bottom) {
          return { type: "root", position: "start" };
        }
      }

      const itemEls = nav.querySelectorAll<HTMLElement>("[data-tree-drop-id]");
      for (const el of itemEls) {
        const rect = el.getBoundingClientRect();
        if (clientY >= rect.top && clientY <= rect.bottom) {
          const candidateId = el.dataset.treeDropId;
          if (!candidateId || isDescendant(candidateId, draggingId)) {
            return null;
          }
          const relativeY = clientY - rect.top;
          if (relativeY < rect.height * 0.25) {
            return { type: "item", targetId: candidateId, placement: "before" };
          }
          if (relativeY > rect.height * 0.75) {
            return { type: "item", targetId: candidateId, placement: "after" };
          }
          return { type: "item", targetId: candidateId, placement: "inside" };
        }
      }

      const rootBottomEl = nav.querySelector<HTMLElement>(
        "[data-tree-root-bottom]"
      );
      if (rootBottomEl) {
        const bottomRect = rootBottomEl.getBoundingClientRect();
        if (clientY >= bottomRect.top - 8) {
          return { type: "root", position: "end" };
        }
      }

      if (clientY > navRect.top && clientY <= navRect.bottom + 40) {
        return { type: "root", position: "end" };
      }

      return null;
    },
    [isDescendant, navRef]
  );

  const cleanupDrag = useCallback(() => {
    const pending = pendingDragRef.current;
    if (pending) {
      try {
        if (pending.captureEl.hasPointerCapture(pending.pointerId)) {
          pending.captureEl.releasePointerCapture(pending.pointerId);
        }
      } catch {
        // Ignore release errors
      }
    }
    pendingDragRef.current = null;
    activePointerIdRef.current = null;
    dropTargetRef.current = null;
    setDraggedId(null);
    setDropTarget(null);
    document.documentElement.classList.remove("is-dragging-doc");
  }, []);

  useEffect(() => {
    return () => {
      document.documentElement.classList.remove("is-dragging-doc");
    };
  }, []);

  const handleStartPointerDrag = useCallback(
    (
      itemId: string,
      event: React.PointerEvent<HTMLElement>,
      fromHandle: boolean
    ) => {
      if (event.button !== 0) return;
      if (activePointerIdRef.current !== null) return;
      if (!fromHandle && (event.target as HTMLElement).closest("button")) {
        return;
      }

      activePointerIdRef.current = event.pointerId;
      pendingDragRef.current = {
        itemId,
        pointerId: event.pointerId,
        startX: event.clientX,
        startY: event.clientY,
        captureEl: event.currentTarget,
        fromHandle,
        started: false,
      };
    },
    []
  );

  useEffect(() => {
    const onPointerMove = (event: PointerEvent) => {
      const pending = pendingDragRef.current;
      if (!pending || event.pointerId !== pending.pointerId) return;

      const dist = Math.hypot(
        event.clientX - pending.startX,
        event.clientY - pending.startY
      );
      const threshold = pending.fromHandle ? 3 : 5;

      if (!pending.started) {
        if (dist < threshold) return;
        pending.started = true;
        suppressNextClickRef.current = true;
        setGrabbedId(null);
        setDraggedId(pending.itemId);
        document.documentElement.classList.add("is-dragging-doc");
        try {
          pending.captureEl.setPointerCapture(pending.pointerId);
        } catch {
          // Ignore capture errors
        }
      }

      const nextTarget = resolveDropTarget(
        event.clientX,
        event.clientY,
        pending.itemId
      );
      dropTargetRef.current = nextTarget;
      setDropTarget(nextTarget);
    };

    const onPointerUp = (event: PointerEvent) => {
      const pending = pendingDragRef.current;
      if (!pending || event.pointerId !== pending.pointerId) return;

      if (pending.started) {
        const finalTarget = dropTargetRef.current;
        if (finalTarget) {
          const moved = moveItem(pending.itemId, finalTarget);
          if (moved) {
            if (
              finalTarget.type === "item" &&
              finalTarget.placement === "inside"
            ) {
              onExpandItem(finalTarget.targetId);
            }
            const item = items.find((i) => i.id === pending.itemId);
            const label = item ? getLabel(item) : "Item";
            announce(
              finalTarget.type === "root"
                ? `Moved ${label} to ${rootLabel} root`
                : finalTarget.placement === "inside"
                  ? `Nested ${label}`
                  : `Reordered ${label}`
            );
          }
        }
        window.setTimeout(() => {
          suppressNextClickRef.current = false;
        }, 0);
      }

      cleanupDrag();
    };

    const onPointerCancel = (event: PointerEvent) => {
      const pending = pendingDragRef.current;
      if (!pending || event.pointerId !== pending.pointerId) return;
      if (pending.started) {
        window.setTimeout(() => {
          suppressNextClickRef.current = false;
        }, 0);
      }
      cleanupDrag();
    };

    const onKeyDown = (event: KeyboardEvent) => {
      const pending = pendingDragRef.current;
      if (!pending || !pending.started || event.key !== "Escape") return;
      event.preventDefault();
      window.setTimeout(() => {
        suppressNextClickRef.current = false;
      }, 0);
      cleanupDrag();
      announce("Move cancelled");
    };

    document.addEventListener("pointermove", onPointerMove);
    document.addEventListener("pointerup", onPointerUp);
    document.addEventListener("pointercancel", onPointerCancel);
    document.addEventListener("keydown", onKeyDown);

    return () => {
      document.removeEventListener("pointermove", onPointerMove);
      document.removeEventListener("pointerup", onPointerUp);
      document.removeEventListener("pointercancel", onPointerCancel);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [
    announce,
    cleanupDrag,
    getLabel,
    items,
    moveItem,
    onExpandItem,
    resolveDropTarget,
    rootLabel,
  ]);

  const refocusHandle = useCallback((itemId: string) => {
    isKeyboardMovingRef.current = true;
    requestAnimationFrame(() => {
      handleRefs.current.get(itemId)?.focus({ preventScroll: true });
      requestAnimationFrame(() => {
        isKeyboardMovingRef.current = false;
      });
    });
  }, []);

  const handleKeyboardReorder = useCallback(
    (item: T, event: React.KeyboardEvent<HTMLButtonElement>) => {
      const label = getLabel(item);
      const isGrabbed = grabbedId === item.id;

      if (event.key === " " || event.key === "Enter") {
        event.preventDefault();
        if (isGrabbed) {
          setGrabbedId(null);
          announce(`Dropped ${label}`);
        } else {
          setGrabbedId(item.id);
          announce(
            `Picked up ${label}. Use Up or Down to reorder, Right to nest, Left to move out, Space to drop, Escape to cancel.`
          );
        }
        return;
      }

      if (!isGrabbed) return;

      if (event.key === "Escape") {
        event.preventDefault();
        setGrabbedId(null);
        announce("Move cancelled");
        return;
      }

      const siblings = item.parentId
        ? childrenByParent.get(item.parentId) ?? []
        : roots;
      const idx = siblings.findIndex((s) => s.id === item.id);

      if (event.key === "ArrowUp" && idx > 0) {
        event.preventDefault();
        const moved = moveItem(item.id, {
          type: "item",
          targetId: siblings[idx - 1].id,
          placement: "before",
        });
        if (moved) {
          refocusHandle(item.id);
          announce(`Moved ${label} up`);
        }
      } else if (
        event.key === "ArrowDown" &&
        idx !== -1 &&
        idx < siblings.length - 1
      ) {
        event.preventDefault();
        const moved = moveItem(item.id, {
          type: "item",
          targetId: siblings[idx + 1].id,
          placement: "after",
        });
        if (moved) {
          refocusHandle(item.id);
          announce(`Moved ${label} down`);
        }
      } else if (event.key === "ArrowRight" && idx > 0) {
        event.preventDefault();
        const targetParent = siblings[idx - 1];
        const moved = moveItem(item.id, {
          type: "item",
          targetId: targetParent.id,
          placement: "inside",
        });
        if (moved) {
          onExpandItem(targetParent.id);
          refocusHandle(item.id);
          announce(`Nested ${label} inside ${getLabel(targetParent)}`);
        }
      } else if (event.key === "ArrowLeft" && item.parentId) {
        event.preventDefault();
        const parentItem = items.find((i) => i.id === item.parentId);
        const moved = moveItem(
          item.id,
          parentItem
            ? { type: "item", targetId: parentItem.id, placement: "after" }
            : { type: "root", position: "end" }
        );
        if (moved) {
          refocusHandle(item.id);
          announce(`Moved ${label} out`);
        }
      }
    },
    [
      announce,
      childrenByParent,
      getLabel,
      grabbedId,
      items,
      moveItem,
      onExpandItem,
      refocusHandle,
      roots,
    ]
  );

  const handleHandleBlur = useCallback((itemId: string) => {
    if (isKeyboardMovingRef.current) return;
    setGrabbedId((curr) => (curr === itemId ? null : curr));
  }, []);

  const handleNavClickCapture = useCallback<
    React.MouseEventHandler<HTMLElement>
  >((event) => {
    if (suppressNextClickRef.current) {
      event.preventDefault();
      event.stopPropagation();
      suppressNextClickRef.current = false;
    }
  }, []);

  return {
    draggedId,
    dropTarget,
    grabbedId,
    registerHandleRef,
    handleStartPointerDrag,
    handleKeyboardReorder,
    handleHandleBlur,
    handleNavClickCapture,
  };
}
