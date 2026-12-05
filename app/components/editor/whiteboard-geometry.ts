import type {
  WhiteboardItem,
  WhiteboardPoint,
  WhiteboardShapeItem,
} from "../../lib/whiteboard-types";

export interface BoundingBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** Builds a smooth quadratic Bezier SVG path from freehand points. */
export function buildSmoothSvgPath(points: WhiteboardPoint[]): string {
  if (points.length === 0) return "";
  if (points.length === 1) {
    const p = points[0];
    return `M ${p.x} ${p.y} L ${p.x + 0.1} ${p.y + 0.1}`;
  }
  if (points.length === 2) {
    return `M ${points[0].x} ${points[0].y} L ${points[1].x} ${points[1].y}`;
  }

  let d = `M ${points[0].x} ${points[0].y}`;
  for (let i = 1; i < points.length - 1; i += 1) {
    const midX = (points[i].x + points[i + 1].x) / 2;
    const midY = (points[i].y + points[i + 1].y) / 2;
    d += ` Q ${points[i].x} ${points[i].y}, ${midX} ${midY}`;
  }
  const last = points[points.length - 1];
  d += ` L ${last.x} ${last.y}`;
  return d;
}

/** Computes arrowhead triangle points at the end of a line segment. */
export function getArrowheadPoints(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  strokeWidth: number
): string {
  const angle = Math.atan2(y2 - y1, x2 - x1);
  const headLen = Math.max(10, strokeWidth * 3.8);
  const spread = Math.PI / 6.5;
  const p1x = x2 - headLen * Math.cos(angle - spread);
  const p1y = y2 - headLen * Math.sin(angle - spread);
  const p2x = x2 - headLen * Math.cos(angle + spread);
  const p2y = y2 - headLen * Math.sin(angle + spread);
  return `${x2},${y2} ${p1x.toFixed(1)},${p1y.toFixed(1)} ${p2x.toFixed(1)},${p2y.toFixed(1)}`;
}

/** Computes diamond polygon vertices inside a rectangle. */
export function getDiamondPoints(
  x: number,
  y: number,
  width: number,
  height: number
): string {
  const cx = x + width / 2;
  const cy = y + height / 2;
  return `${cx},${y} ${x + width},${cy} ${cx},${y + height} ${x},${cy}`;
}

/** Snaps an endpoint to the nearest 45-degree angle from origin when Shift is held. */
export function snapAnglePoint(
  x1: number,
  y1: number,
  x2: number,
  y2: number
): WhiteboardPoint {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const dist = Math.hypot(dx, dy);
  if (dist === 0) return { x: x2, y: y2 };
  const angle = Math.atan2(dy, dx);
  const snapped = Math.round(angle / (Math.PI / 4)) * (Math.PI / 4);
  return {
    x: Math.round((x1 + dist * Math.cos(snapped)) * 10) / 10,
    y: Math.round((y1 + dist * Math.sin(snapped)) * 10) / 10,
  };
}

/** Magnetically snaps a shape to 1:1 (perfect square / circle / diamond) when close. */
export function snapShapeProportions(
  width: number,
  height: number,
  threshold = 8
): { width: number; height: number; snapped: boolean } {
  const absW = Math.abs(width);
  const absH = Math.abs(height);
  if (Math.max(absW, absH) < threshold * 2) {
    return { width, height, snapped: false };
  }
  const tolerance = Math.max(threshold, Math.min(absW, absH) * 0.06);
  if (Math.abs(absW - absH) <= tolerance) {
    const size = Math.round(((absW + absH) / 2) * 10) / 10;
    return {
      width: Math.sign(width || 1) * size,
      height: Math.sign(height || 1) * size,
      snapped: true,
    };
  }
  return { width, height, snapped: false };
}

/** Magnetically snaps a line/arrow endpoint to perfectly horizontal or vertical when close. */
export function snapAxisLinePoint(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  threshold = 7
): { point: WhiteboardPoint; axis: "horizontal" | "vertical" | null } {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const dist = Math.hypot(dx, dy);
  if (dist < threshold * 1.5) {
    return { point: { x: x2, y: y2 }, axis: null };
  }
  const absDx = Math.abs(dx);
  const absDy = Math.abs(dy);
  const horizTol = Math.max(threshold, absDx * 0.055);
  const vertTol = Math.max(threshold, absDy * 0.055);

  if (absDy <= horizTol && absDy <= absDx) {
    return { point: { x: x2, y: y1 }, axis: "horizontal" };
  }
  if (absDx <= vertTol && absDx < absDy) {
    return { point: { x: x1, y: y2 }, axis: "vertical" };
  }
  return { point: { x: x2, y: y2 }, axis: null };
}

/** Estimates the bounding box of any whiteboard item (for selection box & hit-testing). */
export function getItemBoundingBox(item: WhiteboardItem): BoundingBox {
  switch (item.kind) {
    case "freehand": {
      let minX = Number.POSITIVE_INFINITY;
      let minY = Number.POSITIVE_INFINITY;
      let maxX = Number.NEGATIVE_INFINITY;
      let maxY = Number.NEGATIVE_INFINITY;
      for (const pt of item.points) {
        if (pt.x < minX) minX = pt.x;
        if (pt.y < minY) minY = pt.y;
        if (pt.x > maxX) maxX = pt.x;
        if (pt.y > maxY) maxY = pt.y;
      }
      const pad = Math.max(4, item.strokeWidth);
      return {
        x: minX - pad,
        y: minY - pad,
        width: Math.max(12, maxX - minX + pad * 2),
        height: Math.max(12, maxY - minY + pad * 2),
      };
    }
    case "rectangle":
    case "ellipse":
    case "diamond": {
      const x = item.width >= 0 ? item.x : item.x + item.width;
      const y = item.height >= 0 ? item.y : item.y + item.height;
      return {
        x,
        y,
        width: Math.abs(item.width),
        height: Math.abs(item.height),
      };
    }
    case "line":
    case "arrow": {
      const minX = Math.min(item.x1, item.x2);
      const minY = Math.min(item.y1, item.y2);
      const maxX = Math.max(item.x1, item.x2);
      const maxY = Math.max(item.y1, item.y2);
      return {
        x: minX - 6,
        y: minY - 6,
        width: Math.max(12, maxX - minX + 12),
        height: Math.max(12, maxY - minY + 12),
      };
    }
    case "text": {
      const lines = item.text.split("\n");
      const maxChars = Math.max(
        1,
        ...lines.map((line) => line.length)
      );
      const width = Math.max(32, maxChars * item.fontSize * 0.6);
      const height = Math.max(
        item.fontSize * 1.35,
        lines.length * item.fontSize * 1.35
      );
      return {
        x: item.x - 4,
        y: item.y - 4,
        width: width + 8,
        height: height + 8,
      };
    }
  }
}

/** Distance from point (px, py) to segment (x1, y1)-(x2, y2). */
function pointToSegmentDistance(
  px: number,
  py: number,
  x1: number,
  y1: number,
  x2: number,
  y2: number
): number {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const lenSq = dx * dx + dy * dy;
  if (lenSq === 0) return Math.hypot(px - x1, py - y1);
  const t = Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / lenSq));
  return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
}

/** Returns true if point (px, py) hits `item` within a comfortable pointer tolerance. */
export function hitTestWhiteboardItem(
  item: WhiteboardItem,
  px: number,
  py: number,
  tolerance = 8
): boolean {
  switch (item.kind) {
    case "freehand": {
      const threshold = Math.max(tolerance, item.strokeWidth + 4);
      if (item.points.length === 1) {
        return (
          Math.hypot(px - item.points[0].x, py - item.points[0].y) <= threshold
        );
      }
      for (let i = 0; i < item.points.length - 1; i += 1) {
        const a = item.points[i];
        const b = item.points[i + 1];
        if (pointToSegmentDistance(px, py, a.x, a.y, b.x, b.y) <= threshold) {
          return true;
        }
      }
      return false;
    }
    case "line":
    case "arrow": {
      const threshold = Math.max(tolerance, item.strokeWidth + 5);
      return (
        pointToSegmentDistance(px, py, item.x1, item.y1, item.x2, item.y2) <=
        threshold
      );
    }
    case "rectangle":
    case "ellipse":
    case "diamond": {
      const box = getItemBoundingBox(item);
      const hasFill = item.fill && item.fill !== "transparent";
      const inOuter =
        px >= box.x - tolerance &&
        px <= box.x + box.width + tolerance &&
        py >= box.y - tolerance &&
        py <= box.y + box.height + tolerance;
      if (!inOuter) return false;
      if (hasFill) return true;
      // Hollow shape: hit border or interior if small
      if (box.width < 24 || box.height < 24) return true;
      if (item.kind === "rectangle") {
        const inInner =
          px > box.x + tolerance &&
          px < box.x + box.width - tolerance &&
          py > box.y + tolerance &&
          py < box.y + box.height - tolerance;
        return !inInner;
      }
      if (item.kind === "ellipse") {
        const rx = Math.max(1, box.width / 2);
        const ry = Math.max(1, box.height / 2);
        const cx = box.x + rx;
        const cy = box.y + ry;
        const norm = ((px - cx) / rx) ** 2 + ((py - cy) / ry) ** 2;
        return norm >= 0.55 && norm <= 1.35;
      }
      // Diamond border
      const cx = box.x + box.width / 2;
      const cy = box.y + box.height / 2;
      const verts: WhiteboardPoint[] = [
        { x: cx, y: box.y },
        { x: box.x + box.width, y: cy },
        { x: cx, y: box.y + box.height },
        { x: box.x, y: cy },
      ];
      for (let i = 0; i < 4; i += 1) {
        const a = verts[i];
        const b = verts[(i + 1) % 4];
        if (pointToSegmentDistance(px, py, a.x, a.y, b.x, b.y) <= tolerance) {
          return true;
        }
      }
      return false;
    }
    case "text": {
      const box = getItemBoundingBox(item);
      return (
        px >= box.x - 4 &&
        px <= box.x + box.width + 4 &&
        py >= box.y - 4 &&
        py <= box.y + box.height + 4
      );
    }
  }
}

/** Translates a whiteboard item by (dx, dy). */
export function translateWhiteboardItem(
  item: WhiteboardItem,
  dx: number,
  dy: number
): WhiteboardItem {
  switch (item.kind) {
    case "freehand":
      return {
        ...item,
        points: item.points.map((pt) => ({
          x: Math.round((pt.x + dx) * 10) / 10,
          y: Math.round((pt.y + dy) * 10) / 10,
        })),
      };
    case "rectangle":
    case "ellipse":
    case "diamond":
      return {
        ...item,
        x: Math.round((item.x + dx) * 10) / 10,
        y: Math.round((item.y + dy) * 10) / 10,
      };
    case "line":
    case "arrow":
      return {
        ...item,
        x1: Math.round((item.x1 + dx) * 10) / 10,
        y1: Math.round((item.y1 + dy) * 10) / 10,
        x2: Math.round((item.x2 + dx) * 10) / 10,
        y2: Math.round((item.y2 + dy) * 10) / 10,
      };
    case "text":
      return {
        ...item,
        x: Math.round((item.x + dx) * 10) / 10,
        y: Math.round((item.y + dy) * 10) / 10,
      };
  }
}

export interface ShapeAnchor {
  x: number;
  y: number;
  side: "top" | "right" | "bottom" | "left";
  shapeId: string;
}

export type SnapGuide =
  | { kind: "line"; x1: number; y1: number; x2: number; y2: number }
  | { kind: "point"; x: number; y: number }
  | { kind: "box"; x: number; y: number; width: number; height: number };

/** Returns true if an item is a closed shape with side-midpoint anchors and a center. */
export function isShapeItem(item: WhiteboardItem): boolean {
  return (
    item.kind === "rectangle" ||
    item.kind === "ellipse" ||
    item.kind === "diamond"
  );
}

/** Returns the 4 side-midpoint anchor ports (top, right, bottom, left) of a shape. */
export function getShapeAnchors(item: WhiteboardItem): ShapeAnchor[] {
  if (!isShapeItem(item)) return [];
  const box = getItemBoundingBox(item);
  if (box.width < 6 && box.height < 6) return [];
  const cx = box.x + box.width / 2;
  const cy = box.y + box.height / 2;
  return [
    { x: cx, y: box.y, side: "top", shapeId: item.id },
    { x: box.x + box.width, y: cy, side: "right", shapeId: item.id },
    { x: cx, y: box.y + box.height, side: "bottom", shapeId: item.id },
    { x: box.x, y: cy, side: "left", shapeId: item.id },
  ];
}

/** Finds the closest shape side-midpoint anchor within `threshold` world units. */
export function findNearestShapeAnchor(
  items: WhiteboardItem[],
  pt: WhiteboardPoint,
  threshold = 14,
  excludeId?: string
): ShapeAnchor | null {
  let best: ShapeAnchor | null = null;
  let bestDist = threshold;

  for (const item of items) {
    if (item.id === excludeId || !isShapeItem(item)) continue;
    const anchors = getShapeAnchors(item);
    for (const anchor of anchors) {
      const dist = Math.hypot(pt.x - anchor.x, pt.y - anchor.y);
      if (dist <= bestDist) {
        bestDist = dist;
        best = anchor;
      }
    }
  }

  return best;
}

/** Returns all anchors of shapes near `pt` (for displaying subtle snap targets while drawing connectors). */
export function findNearbyShapeAnchors(
  items: WhiteboardItem[],
  pt: WhiteboardPoint,
  proximity = 96,
  excludeId?: string
): ShapeAnchor[] {
  const result: ShapeAnchor[] = [];
  for (const item of items) {
    if (item.id === excludeId || !isShapeItem(item)) continue;
    const box = getItemBoundingBox(item);
    if (
      pt.x >= box.x - proximity &&
      pt.x <= box.x + box.width + proximity &&
      pt.y >= box.y - proximity &&
      pt.y <= box.y + box.height + proximity
    ) {
      result.push(...getShapeAnchors(item));
    }
  }
  return result;
}

/**
 * Computes smart snapping for a moved item against all other items on the canvas:
 * - Lines & arrows snap their endpoints to shape side-midpoints.
 * - Text snaps magnetically to the center of shapes (and otherwise aligns to other items).
 * - Shapes & freehand items snap edges and centers to other items.
 */
export function snapMovedItem(
  movedItem: WhiteboardItem,
  otherItems: WhiteboardItem[],
  threshold = 10
): { item: WhiteboardItem; guides: SnapGuide[] } {
  if (otherItems.length === 0) {
    return { item: movedItem, guides: [] };
  }

  // 1. Line/Arrow: snap either endpoint to a shape's side-midpoint anchor
  if (movedItem.kind === "line" || movedItem.kind === "arrow") {
    const anchorRadius = Math.max(14, threshold * 1.4);
    const snapStart = findNearestShapeAnchor(
      otherItems,
      { x: movedItem.x1, y: movedItem.y1 },
      anchorRadius,
      movedItem.id
    );
    const snapEnd = findNearestShapeAnchor(
      otherItems,
      { x: movedItem.x2, y: movedItem.y2 },
      anchorRadius,
      movedItem.id
    );

    let chosen: { dx: number; dy: number; anchor: ShapeAnchor } | null = null;
    if (snapStart && snapEnd) {
      const d1 = Math.hypot(
        snapStart.x - movedItem.x1,
        snapStart.y - movedItem.y1
      );
      const d2 = Math.hypot(
        snapEnd.x - movedItem.x2,
        snapEnd.y - movedItem.y2
      );
      chosen =
        d1 <= d2
          ? {
              dx: snapStart.x - movedItem.x1,
              dy: snapStart.y - movedItem.y1,
              anchor: snapStart,
            }
          : {
              dx: snapEnd.x - movedItem.x2,
              dy: snapEnd.y - movedItem.y2,
              anchor: snapEnd,
            };
    } else if (snapStart) {
      chosen = {
        dx: snapStart.x - movedItem.x1,
        dy: snapStart.y - movedItem.y1,
        anchor: snapStart,
      };
    } else if (snapEnd) {
      chosen = {
        dx: snapEnd.x - movedItem.x2,
        dy: snapEnd.y - movedItem.y2,
        anchor: snapEnd,
      };
    }

    if (chosen) {
      return {
        item: translateWhiteboardItem(movedItem, chosen.dx, chosen.dy),
        guides: [{ kind: "point", x: chosen.anchor.x, y: chosen.anchor.y }],
      };
    }
  }

  const box = getItemBoundingBox(movedItem);
  const cx = box.x + box.width / 2;
  const cy = box.y + box.height / 2;

  // 2. Text: magnetic snap to the exact center of a shape
  if (movedItem.kind === "text") {
    const centerRadius = Math.max(18, threshold * 1.8);
    let bestShapeBox: BoundingBox | null = null;
    let bestDist = centerRadius;
    for (const other of otherItems) {
      if (!isShapeItem(other)) continue;
      const oBox = getItemBoundingBox(other);
      const ocx = oBox.x + oBox.width / 2;
      const ocy = oBox.y + oBox.height / 2;
      const dist = Math.hypot(cx - ocx, cy - ocy);
      if (dist <= bestDist) {
        bestDist = dist;
        bestShapeBox = oBox;
      }
    }

    if (bestShapeBox) {
      const targetCx = bestShapeBox.x + bestShapeBox.width / 2;
      const targetCy = bestShapeBox.y + bestShapeBox.height / 2;
      const dx = targetCx - cx;
      const dy = targetCy - cy;
      return {
        item: translateWhiteboardItem(movedItem, dx, dy),
        guides: [
          {
            kind: "box",
            x: bestShapeBox.x,
            y: bestShapeBox.y,
            width: bestShapeBox.width,
            height: bestShapeBox.height,
          },
          {
            kind: "line",
            x1: targetCx,
            y1: bestShapeBox.y - 10,
            x2: targetCx,
            y2: bestShapeBox.y + bestShapeBox.height + 10,
          },
          {
            kind: "line",
            x1: bestShapeBox.x - 10,
            y1: targetCy,
            x2: bestShapeBox.x + bestShapeBox.width + 10,
            y2: targetCy,
          },
        ],
      };
    }
  }

  // 3. General edge & center alignment snapping (shapes, text, freehand)
  const myXPoints = [box.x, cx, box.x + box.width];
  const myYPoints = [box.y, cy, box.y + box.height];

  let bestDx: number | null = null;
  let bestDxAbs = threshold;
  let bestXGuide: { x: number; y1: number; y2: number } | null = null;

  let bestDy: number | null = null;
  let bestDyAbs = threshold;
  let bestYGuide: { y: number; x1: number; x2: number } | null = null;

  for (const other of otherItems) {
    const oBox = getItemBoundingBox(other);
    const ocx = oBox.x + oBox.width / 2;
    const ocy = oBox.y + oBox.height / 2;
    const otherXPoints = [oBox.x, ocx, oBox.x + oBox.width];
    const otherYPoints = [oBox.y, ocy, oBox.y + oBox.height];

    for (const mx of myXPoints) {
      for (const ox of otherXPoints) {
        const diff = ox - mx;
        const abs = Math.abs(diff);
        if (abs <= bestDxAbs) {
          bestDxAbs = abs;
          bestDx = diff;
          bestXGuide = {
            x: ox,
            y1: Math.min(box.y, oBox.y) - 12,
            y2: Math.max(box.y + box.height, oBox.y + oBox.height) + 12,
          };
        }
      }
    }

    for (const my of myYPoints) {
      for (const oy of otherYPoints) {
        const diff = oy - my;
        const abs = Math.abs(diff);
        if (abs <= bestDyAbs) {
          bestDyAbs = abs;
          bestDy = diff;
          bestYGuide = {
            y: oy,
            x1: Math.min(box.x, oBox.x) - 12,
            x2: Math.max(box.x + box.width, oBox.x + oBox.width) + 12,
          };
        }
      }
    }
  }

  const dx = bestDx ?? 0;
  const dy = bestDy ?? 0;
  const guides: SnapGuide[] = [];
  if (bestXGuide) {
    guides.push({
      kind: "line",
      x1: bestXGuide.x,
      y1: bestXGuide.y1 + dy,
      x2: bestXGuide.x,
      y2: bestXGuide.y2 + dy,
    });
  }
  if (bestYGuide) {
    guides.push({
      kind: "line",
      x1: bestYGuide.x1 + dx,
      y1: bestYGuide.y,
      x2: bestYGuide.x2 + dx,
      y2: bestYGuide.y,
    });
  }

  if (dx === 0 && dy === 0) {
    return { item: movedItem, guides: [] };
  }
  return {
    item: translateWhiteboardItem(movedItem, dx, dy),
    guides,
  };
}

/** Computes the combined bounding box of all items on the canvas (for Fit View). */
export function getAllItemsBoundingBox(
  items: WhiteboardItem[]
): BoundingBox | null {
  if (items.length === 0) return null;
  let minX = Number.POSITIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;
  for (const item of items) {
    const b = getItemBoundingBox(item);
    if (b.x < minX) minX = b.x;
    if (b.y < minY) minY = b.y;
    if (b.x + b.width > maxX) maxX = b.x + b.width;
    if (b.y + b.height > maxY) maxY = b.y + b.height;
  }
  return {
    x: minX,
    y: minY,
    width: Math.max(1, maxX - minX),
    height: Math.max(1, maxY - minY),
  };
}

export type ShapeResizeHandle =
  | "nw"
  | "n"
  | "ne"
  | "e"
  | "se"
  | "s"
  | "sw"
  | "w";

export interface ShapeResizeHandlePoint {
  handle: ShapeResizeHandle;
  x: number;
  y: number;
  cursor: string;
}

/** Returns the 8 corner and edge-midpoint resize handles for a shape bounding box. */
export function getShapeResizeHandles(
  box: BoundingBox
): ShapeResizeHandlePoint[] {
  const cx = box.x + box.width / 2;
  const cy = box.y + box.height / 2;
  const r = box.x + box.width;
  const b = box.y + box.height;
  return [
    { handle: "nw", x: box.x, y: box.y, cursor: "cursor-nwse-resize" },
    { handle: "n", x: cx, y: box.y, cursor: "cursor-ns-resize" },
    { handle: "ne", x: r, y: box.y, cursor: "cursor-nesw-resize" },
    { handle: "e", x: r, y: cy, cursor: "cursor-ew-resize" },
    { handle: "se", x: r, y: b, cursor: "cursor-nwse-resize" },
    { handle: "s", x: cx, y: b, cursor: "cursor-ns-resize" },
    { handle: "sw", x: box.x, y: b, cursor: "cursor-nesw-resize" },
    { handle: "w", x: box.x, y: cy, cursor: "cursor-ew-resize" },
  ];
}

/** Finds which resize handle (if any) is within `radius` world units of `pt`. */
export function hitTestShapeResizeHandle(
  box: BoundingBox,
  pt: WhiteboardPoint,
  radius = 9
): ShapeResizeHandlePoint | null {
  const handles = getShapeResizeHandles(box);
  let best: ShapeResizeHandlePoint | null = null;
  let bestDist = radius;
  for (const h of handles) {
    const dist = Math.hypot(pt.x - h.x, pt.y - h.y);
    if (dist <= bestDist) {
      bestDist = dist;
      best = h;
    }
  }
  return best;
}

/** Resizes a shape item from `baseBox` by dragging `handle` to `pt`, with optional 1:1 square/circle snapping. */
export function resizeShapeByHandle(
  shape: WhiteboardShapeItem,
  baseBox: BoundingBox,
  handle: ShapeResizeHandle,
  pt: WhiteboardPoint,
  options: {
    forceSquare?: boolean;
    snapSquare?: boolean;
    snapThreshold?: number;
  } = {}
): { item: WhiteboardShapeItem; guides: SnapGuide[] } {
  const minSize = 8;
  const left0 = baseBox.x;
  const right0 = baseBox.x + baseBox.width;
  const top0 = baseBox.y;
  const bottom0 = baseBox.y + baseBox.height;

  const affectsWest = handle === "nw" || handle === "w" || handle === "sw";
  const affectsEast = handle === "ne" || handle === "e" || handle === "se";
  const affectsNorth = handle === "nw" || handle === "n" || handle === "ne";
  const affectsSouth = handle === "sw" || handle === "s" || handle === "se";
  const isCorner = (affectsWest || affectsEast) && (affectsNorth || affectsSouth);

  let left = affectsWest ? pt.x : left0;
  let right = affectsEast ? pt.x : right0;
  let top = affectsNorth ? pt.y : top0;
  let bottom = affectsSouth ? pt.y : bottom0;

  let snappedSquare = false;
  const threshold = options.snapThreshold ?? 8;

  if (isCorner) {
    const anchorX = affectsWest ? right0 : left0;
    const anchorY = affectsNorth ? bottom0 : top0;
    let dx = pt.x - anchorX;
    let dy = pt.y - anchorY;

    if (options.forceSquare) {
      const size = Math.max(minSize, Math.abs(dx), Math.abs(dy));
      dx = Math.sign(dx || (affectsWest ? -1 : 1)) * size;
      dy = Math.sign(dy || (affectsNorth ? -1 : 1)) * size;
      snappedSquare = true;
    } else if (options.snapSquare) {
      const res = snapShapeProportions(dx, dy, threshold);
      if (res.snapped) {
        dx = res.width;
        dy = res.height;
        snappedSquare = true;
      }
    }

    const endX = anchorX + dx;
    const endY = anchorY + dy;
    left = Math.min(anchorX, endX);
    right = Math.max(anchorX, endX);
    top = Math.min(anchorY, endY);
    bottom = Math.max(anchorY, endY);
  } else {
    // Edge handle: normalize if dragged past opposite edge, and snap to 1:1 when close
    if (left > right) [left, right] = [right, left];
    if (top > bottom) [top, bottom] = [bottom, top];

    const w = right - left;
    const h = bottom - top;
    if (options.snapSquare && Math.max(w, h) >= threshold * 2) {
      const tol = Math.max(threshold, Math.min(w, h) * 0.05);
      if (Math.abs(w - h) <= tol) {
        if (affectsEast) {
          right = left + h;
          snappedSquare = true;
        } else if (affectsWest) {
          left = right - h;
          snappedSquare = true;
        } else if (affectsSouth) {
          bottom = top + w;
          snappedSquare = true;
        } else if (affectsNorth) {
          top = bottom - w;
          snappedSquare = true;
        }
      }
    }
  }

  const finalW = Math.max(minSize, Math.round((right - left) * 10) / 10);
  const finalH = Math.max(minSize, Math.round((bottom - top) * 10) / 10);
  const finalX = Math.round(left * 10) / 10;
  const finalY = Math.round(top * 10) / 10;

  const guides: SnapGuide[] = snappedSquare
    ? [
        {
          kind: "line",
          x1: finalX,
          y1: finalY,
          x2: finalX + finalW,
          y2: finalY + finalH,
        },
      ]
    : [];

  return {
    item: {
      ...shape,
      x: finalX,
      y: finalY,
      width: finalW,
      height: finalH,
    },
    guides,
  };
}
