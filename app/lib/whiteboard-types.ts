export type WhiteboardTool =
  | "select"
  | "hand"
  | "pen"
  | "rectangle"
  | "ellipse"
  | "diamond"
  | "line"
  | "arrow"
  | "text"
  | "eraser";

export type WhiteboardBackground = "dots" | "grid" | "blank";

export interface WhiteboardPoint {
  x: number;
  y: number;
}

export interface WhiteboardFreehandItem {
  id: string;
  kind: "freehand";
  points: WhiteboardPoint[];
  stroke: string;
  strokeWidth: number;
}

export interface WhiteboardShapeItem {
  id: string;
  kind: "rectangle" | "ellipse" | "diamond";
  x: number;
  y: number;
  width: number;
  height: number;
  stroke: string;
  fill: string;
  strokeWidth: number;
}

export interface WhiteboardConnectorItem {
  id: string;
  kind: "line" | "arrow";
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  stroke: string;
  strokeWidth: number;
}

export interface WhiteboardTextItem {
  id: string;
  kind: "text";
  x: number;
  y: number;
  text: string;
  color: string;
  fontSize: number;
}

export type WhiteboardItem =
  | WhiteboardFreehandItem
  | WhiteboardShapeItem
  | WhiteboardConnectorItem
  | WhiteboardTextItem;

export interface WhiteboardData {
  items: WhiteboardItem[];
  /** Custom pixel width when inline (undefined = auto / 100% of container). */
  width?: number;
  /** Custom pixel height when inline (default 440). */
  height?: number;
  /** Expands inline block to full page width. */
  fullWidth?: boolean;
  background?: WhiteboardBackground;
  /** Infinite canvas camera X offset in world coordinates. */
  panX?: number;
  /** Infinite canvas camera Y offset in world coordinates. */
  panY?: number;
  /** Canvas zoom factor (0.25 - 3, default 1). */
  zoom?: number;
}

export const DEFAULT_WHITEBOARD_HEIGHT = 440;
export const MIN_WHITEBOARD_HEIGHT = 220;
export const MAX_WHITEBOARD_HEIGHT = 1200;
export const MIN_WHITEBOARD_WIDTH = 320;
export const MAX_WHITEBOARD_WIDTH = 1600;

export const WHITEBOARD_STROKE_COLORS = [
  { id: "currentColor", label: "Auto (Theme)" },
  { id: "#ef4444", label: "Red" },
  { id: "#f97316", label: "Orange" },
  { id: "#eab308", label: "Yellow" },
  { id: "#22c55e", label: "Green" },
  { id: "#3b82f6", label: "Blue" },
  { id: "#8b5cf6", label: "Purple" },
  { id: "#ec4899", label: "Pink" },
] as const;

export const WHITEBOARD_FILL_COLORS = [
  { id: "transparent", label: "No fill" },
  { id: "rgba(239, 68, 68, 0.14)", label: "Red tint" },
  { id: "rgba(249, 115, 22, 0.14)", label: "Orange tint" },
  { id: "rgba(234, 179, 8, 0.16)", label: "Yellow tint" },
  { id: "rgba(34, 197, 94, 0.14)", label: "Green tint" },
  { id: "rgba(59, 130, 246, 0.14)", label: "Blue tint" },
  { id: "rgba(139, 92, 246, 0.14)", label: "Purple tint" },
  { id: "rgba(161, 161, 170, 0.16)", label: "Gray tint" },
] as const;

export function createDefaultWhiteboardData(): WhiteboardData {
  return {
    items: [],
    height: DEFAULT_WHITEBOARD_HEIGHT,
    background: "dots",
  };
}

export function cloneWhiteboardData(data: WhiteboardData): WhiteboardData {
  return {
    items: data.items.map((item) =>
      item.kind === "freehand"
        ? { ...item, points: item.points.map((pt) => ({ ...pt })) }
        : { ...item }
    ),
    ...(data.width !== undefined ? { width: data.width } : {}),
    ...(data.height !== undefined ? { height: data.height } : {}),
    ...(data.fullWidth ? { fullWidth: true } : {}),
    ...(data.background ? { background: data.background } : {}),
    ...(data.panX !== undefined ? { panX: data.panX } : {}),
    ...(data.panY !== undefined ? { panY: data.panY } : {}),
    ...(data.zoom !== undefined ? { zoom: data.zoom } : {}),
  };
}

export function clampWhiteboardWidth(value: number): number {
  return Math.max(
    MIN_WHITEBOARD_WIDTH,
    Math.min(MAX_WHITEBOARD_WIDTH, Math.round(value))
  );
}

export function clampWhiteboardHeight(value: number): number {
  return Math.max(
    MIN_WHITEBOARD_HEIGHT,
    Math.min(MAX_WHITEBOARD_HEIGHT, Math.round(value))
  );
}
