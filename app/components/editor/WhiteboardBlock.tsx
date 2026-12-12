"use client";

import type React from "react";
import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from "react";
import { Icon } from "../../assets/icons";
import { createId } from "../../lib/docs-utils";
import { useDismissible } from "../../lib/use-dismissible";
import {
  clampWhiteboardHeight,
  clampWhiteboardWidth,
  createDefaultWhiteboardData,
  DEFAULT_WHITEBOARD_HEIGHT,
  MAX_WHITEBOARD_HEIGHT,
  MAX_WHITEBOARD_WIDTH,
  MIN_WHITEBOARD_HEIGHT,
  MIN_WHITEBOARD_WIDTH,
  WHITEBOARD_FILL_COLORS,
  WHITEBOARD_STROKE_COLORS,
  type WhiteboardBackground,
  type WhiteboardData,
  type WhiteboardItem,
  type WhiteboardPoint,
  type WhiteboardTool,
} from "../../lib/whiteboard-types";
import {
  buildSmoothSvgPath,
  findNearbyShapeAnchors,
  findNearestShapeAnchor,
  getAllItemsBoundingBox,
  getArrowheadPoints,
  getDiamondPoints,
  getItemBoundingBox,
  getShapeResizeHandles,
  hitTestShapeResizeHandle,
  hitTestWhiteboardItem,
  isShapeItem,
  resizeShapeByHandle,
  snapAnglePoint,
  snapAxisLinePoint,
  snapMovedItem,
  snapShapeProportions,
  translateWhiteboardItem,
  type BoundingBox,
  type ShapeAnchor,
  type ShapeResizeHandle,
  type SnapGuide,
} from "./whiteboard-geometry";

export interface WhiteboardBlockProps {
  data?: WhiteboardData;
  title?: string;
  onUpdate: (next: WhiteboardData, title?: string) => void;
}

interface TextEditorState {
  id: string | null;
  x: number;
  y: number;
  text: string;
  color: string;
  fontSize: number;
  /** When placing new text snapped to a shape center, re-center on commit. */
  snapCenterTarget?: WhiteboardPoint;
}

interface CameraState {
  panX: number;
  panY: number;
  zoom: number;
}

const STROKE_WIDTHS = [1.5, 2.5, 4.5, 7] as const;
const FONT_SIZES = [14, 18, 24, 32] as const;
const HEIGHT_PRESETS = [320, 440, 640, 800] as const;
const MAX_HISTORY = 50;
const MIN_ZOOM = 0.25;
const MAX_ZOOM = 3;

function clampZoom(z: number): number {
  return Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, Math.round(z * 100) / 100));
}

const TOOL_BUTTONS: ReadonlyArray<{
  id: WhiteboardTool;
  label: string;
  shortcut: string;
}> = [
  { id: "select", label: "Select & move", shortcut: "V" },
  { id: "hand", label: "Pan canvas (or hold Space)", shortcut: "H" },
  { id: "pen", label: "Free draw", shortcut: "P" },
  { id: "rectangle", label: "Rectangle", shortcut: "R" },
  { id: "ellipse", label: "Ellipse", shortcut: "O" },
  { id: "diamond", label: "Diamond", shortcut: "D" },
  { id: "line", label: "Line", shortcut: "L" },
  { id: "arrow", label: "Arrow", shortcut: "A" },
  { id: "text", label: "Text", shortcut: "T" },
  { id: "eraser", label: "Eraser", shortcut: "E" },
];

function ToolGlyph({ tool }: { tool: WhiteboardTool }) {
  switch (tool) {
    case "select":
      return (
        <svg viewBox="0 0 20 20" className="size-4" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
          <path d="M4.5 3.5L15 10.5L10.2 11.4L8.2 16L4.5 3.5Z" />
        </svg>
      );
    case "hand":
      return (
        <svg viewBox="0 0 20 20" className="size-4" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
          <path d="M8 10V4.8a1.1 1.1 0 0 1 2.2 0V9m0-3.2a1.1 1.1 0 0 1 2.2 0V9.5m0-2.5a1.1 1.1 0 0 1 2.2 0v4.8c0 2.7-1.8 4.7-4.4 4.7H9.3c-1.8 0-3.1-.8-4-2.3l-1.6-2.8a1.1 1.1 0 0 1 1.8-1.2L6.8 11V6.2a1.1 1.1 0 0 1 2.2 0" />
        </svg>
      );
    case "pen":
      return (
        <svg viewBox="0 0 20 20" className="size-4" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
          <path d="M13.5 3.5L16.5 6.5L7 16H4V13L13.5 3.5Z" />
        </svg>
      );
    case "rectangle":
      return (
        <svg viewBox="0 0 20 20" className="size-4" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
          <rect x="3.5" y="4.5" width="13" height="11" rx="2" />
        </svg>
      );
    case "ellipse":
      return (
        <svg viewBox="0 0 20 20" className="size-4" fill="none" stroke="currentColor" strokeWidth="1.7">
          <ellipse cx="10" cy="10" rx="6.8" ry="5.2" />
        </svg>
      );
    case "diamond":
      return (
        <svg viewBox="0 0 20 20" className="size-4" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round">
          <polygon points="10,3 17,10 10,17 3,10" />
        </svg>
      );
    case "line":
      return (
        <svg viewBox="0 0 20 20" className="size-4" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
          <line x1="4" y1="16" x2="16" y2="4" />
        </svg>
      );
    case "arrow":
      return (
        <svg viewBox="0 0 20 20" className="size-4" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
          <line x1="4" y1="16" x2="15.5" y2="4.5" />
          <polyline points="9,4.5 15.5,4.5 15.5,11" />
        </svg>
      );
    case "text":
      return (
        <svg viewBox="0 0 20 20" className="size-4" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
          <path d="M4.5 5.5V4.5H15.5V5.5M10 4.5V16M7.5 16H12.5" />
        </svg>
      );
    case "eraser":
      return (
        <svg viewBox="0 0 20 20" className="size-4" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
          <path d="M8.5 15.5H16.5M4 12.2L11.2 5C11.9 4.3 13 4.3 13.7 5L16 7.3C16.7 8 16.7 9.1 16 9.8L10.3 15.5H6.8L4 12.7C3.7 12.4 3.7 12.5 4 12.2Z" />
        </svg>
      );
  }
}

function UndoGlyph() {
  return (
    <svg viewBox="0 0 20 20" className="size-3.5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <path d="M6.5 7.5H12.5C14.7 7.5 16.5 9.3 16.5 11.5C16.5 13.7 14.7 15.5 12.5 15.5H8.5" />
      <polyline points="8.5,4.5 5.5,7.5 8.5,10.5" />
    </svg>
  );
}

function RedoGlyph() {
  return (
    <svg viewBox="0 0 20 20" className="size-3.5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <path d="M13.5 7.5H7.5C5.3 7.5 3.5 9.3 3.5 11.5C3.5 13.7 5.3 15.5 7.5 15.5H11.5" />
      <polyline points="11.5,4.5 14.5,7.5 11.5,10.5" />
    </svg>
  );
}

function FullscreenGlyph({ active }: { active: boolean }) {
  return active ? (
    <svg viewBox="0 0 20 20" className="size-3.5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <polyline points="7,3.5 7,7 3.5,7" />
      <polyline points="13,3.5 13,7 16.5,7" />
      <polyline points="7,16.5 7,13 3.5,13" />
      <polyline points="13,16.5 13,13 16.5,13" />
    </svg>
  ) : (
    <svg viewBox="0 0 20 20" className="size-3.5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <polyline points="3.5,7 3.5,3.5 7,3.5" />
      <polyline points="16.5,7 16.5,3.5 13,3.5" />
      <polyline points="3.5,13 3.5,16.5 7,16.5" />
      <polyline points="16.5,13 16.5,16.5 13,16.5" />
    </svg>
  );
}

function renderSvgItem(
  item: WhiteboardItem,
  isSelected: boolean,
  isHidden: boolean
) {
  if (isHidden) return null;

  switch (item.kind) {
    case "freehand": {
      const d = buildSmoothSvgPath(item.points);
      return (
        <path
          key={item.id}
          d={d}
          fill="none"
          stroke={item.stroke}
          strokeWidth={item.strokeWidth}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      );
    }
    case "rectangle": {
      const x = item.width >= 0 ? item.x : item.x + item.width;
      const y = item.height >= 0 ? item.y : item.y + item.height;
      return (
        <rect
          key={item.id}
          x={x}
          y={y}
          width={Math.abs(item.width)}
          height={Math.abs(item.height)}
          rx={6}
          fill={item.fill}
          stroke={item.stroke}
          strokeWidth={item.strokeWidth}
        />
      );
    }
    case "ellipse": {
      const x = item.width >= 0 ? item.x : item.x + item.width;
      const y = item.height >= 0 ? item.y : item.y + item.height;
      const w = Math.abs(item.width);
      const h = Math.abs(item.height);
      return (
        <ellipse
          key={item.id}
          cx={x + w / 2}
          cy={y + h / 2}
          rx={w / 2}
          ry={h / 2}
          fill={item.fill}
          stroke={item.stroke}
          strokeWidth={item.strokeWidth}
        />
      );
    }
    case "diamond": {
      const x = item.width >= 0 ? item.x : item.x + item.width;
      const y = item.height >= 0 ? item.y : item.y + item.height;
      const w = Math.abs(item.width);
      const h = Math.abs(item.height);
      return (
        <polygon
          key={item.id}
          points={getDiamondPoints(x, y, w, h)}
          fill={item.fill}
          stroke={item.stroke}
          strokeWidth={item.strokeWidth}
          strokeLinejoin="round"
        />
      );
    }
    case "line":
      return (
        <line
          key={item.id}
          x1={item.x1}
          y1={item.y1}
          x2={item.x2}
          y2={item.y2}
          stroke={item.stroke}
          strokeWidth={item.strokeWidth}
          strokeLinecap="round"
        />
      );
    case "arrow": {
      const dx = item.x2 - item.x1;
      const dy = item.y2 - item.y1;
      const len = Math.hypot(dx, dy);
      const headBack = Math.min(len * 0.4, Math.max(8, item.strokeWidth * 2.6));
      const endX = len > 0 ? item.x2 - (dx / len) * headBack : item.x2;
      const endY = len > 0 ? item.y2 - (dy / len) * headBack : item.y2;
      return (
        <g key={item.id}>
          <line
            x1={item.x1}
            y1={item.y1}
            x2={endX}
            y2={endY}
            stroke={item.stroke}
            strokeWidth={item.strokeWidth}
            strokeLinecap="round"
          />
          {len > 4 && (
            <polygon
              points={getArrowheadPoints(
                item.x1,
                item.y1,
                item.x2,
                item.y2,
                item.strokeWidth
              )}
              fill={item.stroke}
            />
          )}
        </g>
      );
    }
    case "text": {
      const lines = item.text.split("\n");
      const lineHeight = item.fontSize * 1.32;
      return (
        <text
          key={item.id}
          x={item.x}
          y={item.y + item.fontSize}
          fill={item.color}
          fontSize={item.fontSize}
          className={`select-none font-sans ${isSelected ? "opacity-95" : ""}`}
        >
          {lines.map((line, idx) => (
            <tspan key={idx} x={item.x} dy={idx === 0 ? 0 : lineHeight}>
              {line || " "}
            </tspan>
          ))}
        </text>
      );
    }
  }
}

/** Interactive infinite-canvas vector whiteboard block with smart snapping, shapes, lines/arrows, text, custom sizing, full-page view, and fullscreen. */
export function WhiteboardBlock({
  data,
  title,
  onUpdate,
}: WhiteboardBlockProps) {
  const wb = useMemo(
    () => data ?? createDefaultWhiteboardData(),
    [data]
  );
  const patternId = useId().replace(/:/g, "");
  const containerRef = useRef<HTMLDivElement>(null);
  const surfaceRef = useRef<HTMLDivElement>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const sizePopoverRef = useRef<HTMLDivElement>(null);
  const sizeBtnRef = useRef<HTMLButtonElement>(null);
  const textAreaRef = useRef<HTMLTextAreaElement>(null);

  const [tool, setTool] = useState<WhiteboardTool>("pen");
  const [strokeColor, setStrokeColor] = useState<string>("currentColor");
  const [fillColor, setFillColor] = useState<string>("transparent");
  const [strokeWidth, setStrokeWidth] = useState<number>(2.5);
  const [fontSize, setFontSize] = useState<number>(18);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [draftItem, setDraftItem] = useState<WhiteboardItem | null>(null);
  const [liveItems, setLiveItems] = useState<WhiteboardItem[] | null>(null);
  const [textEditor, setTextEditor] = useState<TextEditorState | null>(null);
  const [undoStack, setUndoStack] = useState<WhiteboardItem[][]>([]);
  const [redoStack, setRedoStack] = useState<WhiteboardItem[][]>([]);

  const [snapGuides, setSnapGuides] = useState<SnapGuide[]>([]);
  const [nearbyAnchors, setNearbyAnchors] = useState<ShapeAnchor[]>([]);
  const [hoverHandleCursor, setHoverHandleCursor] = useState<string | null>(
    null
  );
  const [isSpacePanning, setIsSpacePanning] = useState(false);
  const [isPanningDrag, setIsPanningDrag] = useState(false);

  const [camera, setCamera] = useState<CameraState>(() => ({
    panX: wb.panX ?? 0,
    panY: wb.panY ?? 0,
    zoom: wb.zoom ?? 1,
  }));
  const [viewportSize, setViewportSize] = useState<{
    width: number;
    height: number;
  }>({ width: 800, height: wb.height ?? DEFAULT_WHITEBOARD_HEIGHT });

  const [sizeMenuPos, setSizeMenuPos] = useState<{
    top: number;
    left: number;
  } | null>(null);
  const sizeMenuOpen = sizeMenuPos !== null;
  const [isFullPage, setIsFullPage] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [resizePreview, setResizePreview] = useState<{
    width?: number;
    height: number;
  } | null>(null);

  const cameraRef = useRef(camera);
  const wbRef = useRef(wb);
  const onUpdateRef = useRef(onUpdate);
  const cameraSaveTimerRef = useRef<number | null>(null);

  useEffect(() => {
    cameraRef.current = camera;
  }, [camera]);

  useEffect(() => {
    wbRef.current = wb;
    onUpdateRef.current = onUpdate;
  }, [wb, onUpdate]);

  const drawOriginRef = useRef<WhiteboardPoint | null>(null);
  const dragMoveRef = useRef<{
    itemId: string;
    startPoint: WhiteboardPoint;
    baseItems: WhiteboardItem[];
    moved: boolean;
  } | null>(null);
  const dragEndpointRef = useRef<{
    itemId: string;
    end: "start" | "end";
    baseItems: WhiteboardItem[];
    moved: boolean;
  } | null>(null);
  const dragShapeResizeRef = useRef<{
    itemId: string;
    handle: ShapeResizeHandle;
    baseBox: BoundingBox;
    baseItems: WhiteboardItem[];
    moved: boolean;
  } | null>(null);
  const panDragRef = useRef<{
    startClientX: number;
    startClientY: number;
    startPanX: number;
    startPanY: number;
  } | null>(null);
  const erasingRef = useRef<{
    active: boolean;
    baseItems: WhiteboardItem[];
    erasedAny: boolean;
  } | null>(null);

  const displayedItems = liveItems ?? wb.items;
  const activeHeight =
    resizePreview?.height ?? wb.height ?? DEFAULT_WHITEBOARD_HEIGHT;
  const activeWidth = resizePreview !== null ? resizePreview.width : wb.width;
  const activeBg: WhiteboardBackground = wb.background ?? "dots";
  const isExpanded = isFullPage || isFullscreen;

  const selectedItem = useMemo(
    () =>
      selectedId
        ? displayedItems.find((item) => item.id === selectedId) ?? null
        : null,
    [displayedItems, selectedId]
  );

  const schedulePersistCamera = useCallback((nextCam: CameraState) => {
    if (cameraSaveTimerRef.current !== null) {
      window.clearTimeout(cameraSaveTimerRef.current);
    }
    cameraSaveTimerRef.current = window.setTimeout(() => {
      cameraSaveTimerRef.current = null;
      const latestWb = wbRef.current;
      onUpdateRef.current({
        ...latestWb,
        panX: Math.round(nextCam.panX * 10) / 10,
        panY: Math.round(nextCam.panY * 10) / 10,
        zoom: clampZoom(nextCam.zoom),
      });
    }, 350);
  }, []);

  useEffect(() => {
    return () => {
      if (cameraSaveTimerRef.current !== null) {
        window.clearTimeout(cameraSaveTimerRef.current);
      }
    };
  }, []);

  useDismissible(sizeMenuOpen, [sizePopoverRef, sizeBtnRef], () => {
    setSizeMenuPos(null);
  });

  // Track exact SVG viewport pixel dimensions for infinite viewBox
  useEffect(() => {
    const el = surfaceRef.current;
    if (!el) return;
    const syncSize = () => {
      const rect = el.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        setViewportSize({
          width: Math.round(rect.width),
          height: Math.round(rect.height),
        });
      }
    };
    syncSize();
    if (typeof ResizeObserver !== "undefined") {
      const observer = new ResizeObserver(syncSize);
      observer.observe(el);
      return () => observer.disconnect();
    }
    window.addEventListener("resize", syncSize);
    return () => window.removeEventListener("resize", syncSize);
  }, [isExpanded, activeWidth, activeHeight]);

  // Native non-passive wheel listener for smooth infinite 2D scrolling & pinch-zoom
  useEffect(() => {
    const el = surfaceRef.current;
    if (!el) return;

    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      event.stopPropagation();

      const curr = cameraRef.current;
      if (event.ctrlKey || event.metaKey) {
        // Pinch-to-zoom or Ctrl+wheel zoom around pointer
        const rect = el.getBoundingClientRect();
        const cursorX = event.clientX - rect.left;
        const cursorY = event.clientY - rect.top;
        const worldBeforeX = curr.panX + cursorX / curr.zoom;
        const worldBeforeY = curr.panY + cursorY / curr.zoom;

        const factor = Math.exp(-event.deltaY * 0.004);
        const nextZoom = clampZoom(curr.zoom * factor);
        const nextCam: CameraState = {
          panX: worldBeforeX - cursorX / nextZoom,
          panY: worldBeforeY - cursorY / nextZoom,
          zoom: nextZoom,
        };
        cameraRef.current = nextCam;
        setCamera(nextCam);
        schedulePersistCamera(nextCam);
      } else {
        // Infinite horizontal & vertical scroll
        const dx = event.shiftKey && event.deltaX === 0 ? event.deltaY : event.deltaX;
        const dy = event.shiftKey && event.deltaX === 0 ? 0 : event.deltaY;
        const nextCam: CameraState = {
          ...curr,
          panX: curr.panX + dx / curr.zoom,
          panY: curr.panY + dy / curr.zoom,
        };
        cameraRef.current = nextCam;
        setCamera(nextCam);
        schedulePersistCamera(nextCam);
      }
    };

    el.addEventListener("wheel", onWheel, { passive: false });
    return () => {
      el.removeEventListener("wheel", onWheel);
    };
  }, [schedulePersistCamera]);

  useEffect(() => {
    const onFullscreenChange = () => {
      setIsFullscreen(document.fullscreenElement === containerRef.current);
    };
    document.addEventListener("fullscreenchange", onFullscreenChange);
    return () => {
      document.removeEventListener("fullscreenchange", onFullscreenChange);
    };
  }, []);

  useEffect(() => {
    if (!isFullPage) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, [isFullPage]);

  const textEditorKey = textEditor
    ? `${textEditor.id ?? "new"}:${textEditor.x}:${textEditor.y}`
    : null;

  useEffect(() => {
    if (!textEditorKey) return;
    requestAnimationFrame(() => {
      textAreaRef.current?.focus();
    });
  }, [textEditorKey]);

  const commitItems = useCallback(
    (nextItems: WhiteboardItem[], previousItems?: WhiteboardItem[]) => {
      const prev = previousItems ?? wb.items;
      setUndoStack((stack) => [...stack.slice(-(MAX_HISTORY - 1)), prev]);
      setRedoStack([]);
      onUpdate({
        ...wb,
        items: nextItems,
        panX: Math.round(cameraRef.current.panX * 10) / 10,
        panY: Math.round(cameraRef.current.panY * 10) / 10,
        zoom: clampZoom(cameraRef.current.zoom),
      });
    },
    [onUpdate, wb]
  );

  const patchConfig = useCallback(
    (patch: Partial<WhiteboardData>, nextTitle?: string) => {
      onUpdate({ ...wb, ...patch }, nextTitle);
    },
    [onUpdate, wb]
  );

  const handleUndo = useCallback(() => {
    setUndoStack((stack) => {
      if (stack.length === 0) return stack;
      const previous = stack[stack.length - 1];
      setRedoStack((redo) => [...redo.slice(-(MAX_HISTORY - 1)), wb.items]);
      onUpdate({ ...wb, items: previous });
      setSelectedId(null);
      return stack.slice(0, -1);
    });
  }, [onUpdate, wb]);

  const handleRedo = useCallback(() => {
    setRedoStack((stack) => {
      if (stack.length === 0) return stack;
      const next = stack[stack.length - 1];
      setUndoStack((undo) => [...undo.slice(-(MAX_HISTORY - 1)), wb.items]);
      onUpdate({ ...wb, items: next });
      setSelectedId(null);
      return stack.slice(0, -1);
    });
  }, [onUpdate, wb]);

  const handleDeleteSelected = useCallback(() => {
    if (!selectedId) return;
    const nextItems = wb.items.filter((item) => item.id !== selectedId);
    if (nextItems.length !== wb.items.length) {
      commitItems(nextItems);
    }
    setSelectedId(null);
  }, [commitItems, selectedId, wb.items]);

  const handleClearAll = useCallback(() => {
    if (wb.items.length === 0) return;
    commitItems([]);
    setSelectedId(null);
    setTextEditor(null);
  }, [commitItems, wb.items.length]);

  const commitTextEditor = useCallback(() => {
    if (!textEditor) return;
    const trimmed = textEditor.text.replace(/\s+$/, "");
    if (textEditor.id) {
      if (!trimmed) {
        commitItems(wb.items.filter((item) => item.id !== textEditor.id));
        setSelectedId(null);
      } else {
        const nextItems = wb.items.map((item) =>
          item.id === textEditor.id && item.kind === "text"
            ? {
                ...item,
                text: trimmed,
                color: textEditor.color,
                fontSize: textEditor.fontSize,
              }
            : item
        );
        commitItems(nextItems);
      }
    } else if (trimmed) {
      let x = textEditor.x;
      let y = textEditor.y;
      // If user clicked inside a shape to label it, center the committed text inside the shape
      if (textEditor.snapCenterTarget) {
        const draftText: WhiteboardItem = {
          id: "tmp",
          kind: "text",
          x: 0,
          y: 0,
          text: trimmed,
          color: textEditor.color,
          fontSize: textEditor.fontSize,
        };
        const box = getItemBoundingBox(draftText);
        x = Math.round((textEditor.snapCenterTarget.x - box.width / 2 + 4) * 10) / 10;
        y = Math.round((textEditor.snapCenterTarget.y - box.height / 2 + 4) * 10) / 10;
      }
      const created: WhiteboardItem = {
        id: createId(),
        kind: "text",
        x,
        y,
        text: trimmed,
        color: textEditor.color,
        fontSize: textEditor.fontSize,
      };
      commitItems([...wb.items, created]);
      setSelectedId(created.id);
    }
    setTextEditor(null);
  }, [commitItems, textEditor, wb.items]);

  /** Converts client pointer coordinates to infinite world coordinates. */
  const getWorldPoint = (
    event: React.PointerEvent<SVGSVGElement> | React.MouseEvent<SVGSVGElement>
  ): WhiteboardPoint => {
    const svg = svgRef.current;
    if (!svg) return { x: 0, y: 0 };
    const rect = svg.getBoundingClientRect();
    const cam = cameraRef.current;
    return {
      x: Math.round((cam.panX + (event.clientX - rect.left) / cam.zoom) * 10) / 10,
      y: Math.round((cam.panY + (event.clientY - rect.top) / cam.zoom) * 10) / 10,
    };
  };

  const findTopHitItem = (
    items: WhiteboardItem[],
    pt: WhiteboardPoint
  ): WhiteboardItem | null => {
    const tol = 8 / cameraRef.current.zoom;
    for (let i = items.length - 1; i >= 0; i -= 1) {
      if (hitTestWhiteboardItem(items[i], pt.x, pt.y, tol)) {
        return items[i];
      }
    }
    return null;
  };

  const applyCameraUpdate = useCallback(
    (nextCam: CameraState) => {
      cameraRef.current = nextCam;
      setCamera(nextCam);
      schedulePersistCamera(nextCam);
    },
    [schedulePersistCamera]
  );

  const handleZoomBy = (factor: number) => {
    const curr = cameraRef.current;
    const centerX = viewportSize.width / 2;
    const centerY = viewportSize.height / 2;
    const worldCenterX = curr.panX + centerX / curr.zoom;
    const worldCenterY = curr.panY + centerY / curr.zoom;
    const nextZoom = clampZoom(curr.zoom * factor);
    applyCameraUpdate({
      panX: worldCenterX - centerX / nextZoom,
      panY: worldCenterY - centerY / nextZoom,
      zoom: nextZoom,
    });
  };

  const handleResetZoom = () => {
    const curr = cameraRef.current;
    const centerX = viewportSize.width / 2;
    const centerY = viewportSize.height / 2;
    const worldCenterX = curr.panX + centerX / curr.zoom;
    const worldCenterY = curr.panY + centerY / curr.zoom;
    applyCameraUpdate({
      panX: worldCenterX - centerX,
      panY: worldCenterY - centerY,
      zoom: 1,
    });
  };

  const handleFitView = () => {
    const bounds = getAllItemsBoundingBox(wb.items);
    if (!bounds) {
      applyCameraUpdate({ panX: 0, panY: 0, zoom: 1 });
      return;
    }
    const pad = 64;
    const scaleX = (viewportSize.width - pad * 2) / Math.max(1, bounds.width);
    const scaleY = (viewportSize.height - pad * 2) / Math.max(1, bounds.height);
    const nextZoom = clampZoom(Math.min(1, scaleX, scaleY));
    const worldW = viewportSize.width / nextZoom;
    const worldH = viewportSize.height / nextZoom;
    applyCameraUpdate({
      panX: bounds.x + bounds.width / 2 - worldW / 2,
      panY: bounds.y + bounds.height / 2 - worldH / 2,
      zoom: nextZoom,
    });
  };

  const handleSvgPointerDown = (event: React.PointerEvent<SVGSVGElement>) => {
    event.stopPropagation();

    // Middle-mouse button OR Hand tool OR Spacebar-pan
    if (
      event.button === 1 ||
      (event.button === 0 && (tool === "hand" || isSpacePanning))
    ) {
      event.preventDefault();
      if (textEditor) commitTextEditor();
      event.currentTarget.setPointerCapture(event.pointerId);
      panDragRef.current = {
        startClientX: event.clientX,
        startClientY: event.clientY,
        startPanX: cameraRef.current.panX,
        startPanY: cameraRef.current.panY,
      };
      setIsPanningDrag(true);
      return;
    }

    if (event.button !== 0) return;

    if (textEditor) {
      commitTextEditor();
      return;
    }

    const pt = getWorldPoint(event);
    const snapRadius = 14 / cameraRef.current.zoom;

    if (tool === "text") {
      const hit = findTopHitItem(wb.items, pt);
      if (hit && hit.kind === "text") {
        setTextEditor({
          id: hit.id,
          x: hit.x,
          y: hit.y,
          text: hit.text,
          color: hit.color,
          fontSize: hit.fontSize,
        });
        setSelectedId(hit.id);
      } else {
        // Check if user clicked inside a shape — snap new text cleanly to its center!
        let snapCenterTarget: WhiteboardPoint | undefined;
        let startX = pt.x;
        let startY = pt.y;
        if (!event.altKey) {
          for (let i = wb.items.length - 1; i >= 0; i -= 1) {
            const candidate = wb.items[i];
            if (!isShapeItem(candidate)) continue;
            const box = getItemBoundingBox(candidate);
            if (
              pt.x >= box.x &&
              pt.x <= box.x + box.width &&
              pt.y >= box.y &&
              pt.y <= box.y + box.height
            ) {
              const cx = box.x + box.width / 2;
              const cy = box.y + box.height / 2;
              snapCenterTarget = { x: cx, y: cy };
              startX = Math.max(box.x + 8, cx - 48);
              startY = cy - fontSize * 0.65;
              break;
            }
          }
        }
        setTextEditor({
          id: null,
          x: startX,
          y: startY,
          text: "",
          color: strokeColor,
          fontSize,
          snapCenterTarget,
        });
      }
      return;
    }

    event.currentTarget.setPointerCapture(event.pointerId);

    if (tool === "select") {
      // Check if grabbing a resize handle of a currently selected shape
      if (selectedItem && isShapeItem(selectedItem)) {
        const box = getItemBoundingBox(selectedItem);
        const hitHandle = hitTestShapeResizeHandle(
          box,
          pt,
          9 / cameraRef.current.zoom
        );
        if (hitHandle) {
          dragShapeResizeRef.current = {
            itemId: selectedItem.id,
            handle: hitHandle.handle,
            baseBox: box,
            baseItems: wb.items,
            moved: false,
          };
          return;
        }
      }

      // Check if grabbing an endpoint handle of the currently selected line/arrow
      if (
        selectedItem &&
        (selectedItem.kind === "line" || selectedItem.kind === "arrow")
      ) {
        const handleRadius = 10 / cameraRef.current.zoom;
        if (
          Math.hypot(pt.x - selectedItem.x1, pt.y - selectedItem.y1) <=
          handleRadius
        ) {
          dragEndpointRef.current = {
            itemId: selectedItem.id,
            end: "start",
            baseItems: wb.items,
            moved: false,
          };
          return;
        }
        if (
          Math.hypot(pt.x - selectedItem.x2, pt.y - selectedItem.y2) <=
          handleRadius
        ) {
          dragEndpointRef.current = {
            itemId: selectedItem.id,
            end: "end",
            baseItems: wb.items,
            moved: false,
          };
          return;
        }
      }

      const hit = findTopHitItem(wb.items, pt);
      if (hit) {
        setSelectedId(hit.id);
        dragMoveRef.current = {
          itemId: hit.id,
          startPoint: pt,
          baseItems: wb.items,
          moved: false,
        };
      } else {
        setSelectedId(null);
      }
      return;
    }

    if (tool === "eraser") {
      setSelectedId(null);
      const hit = findTopHitItem(wb.items, pt);
      const next = hit
        ? wb.items.filter((item) => item.id !== hit.id)
        : wb.items;
      erasingRef.current = {
        active: true,
        baseItems: wb.items,
        erasedAny: Boolean(hit),
      };
      if (hit) {
        setLiveItems(next);
      }
      return;
    }

    setSelectedId(null);

    if (tool === "line" || tool === "arrow") {
      const snappedStart = !event.altKey
        ? findNearestShapeAnchor(wb.items, pt, snapRadius)
        : null;
      const startPt = snappedStart
        ? { x: snappedStart.x, y: snappedStart.y }
        : pt;
      drawOriginRef.current = startPt;
      setSnapGuides(
        snappedStart ? [{ kind: "point", x: snappedStart.x, y: snappedStart.y }] : []
      );
      setDraftItem({
        id: createId(),
        kind: tool,
        x1: startPt.x,
        y1: startPt.y,
        x2: startPt.x,
        y2: startPt.y,
        stroke: strokeColor,
        strokeWidth,
      });
      return;
    }

    drawOriginRef.current = pt;

    if (tool === "pen") {
      setDraftItem({
        id: createId(),
        kind: "freehand",
        points: [pt],
        stroke: strokeColor,
        strokeWidth,
      });
    } else if (tool === "rectangle" || tool === "ellipse" || tool === "diamond") {
      setDraftItem({
        id: createId(),
        kind: tool,
        x: pt.x,
        y: pt.y,
        width: 0,
        height: 0,
        stroke: strokeColor,
        fill: fillColor,
        strokeWidth,
      });
    }
  };

  const handleSvgPointerMove = (event: React.PointerEvent<SVGSVGElement>) => {
    if (panDragRef.current) {
      const pan = panDragRef.current;
      const zoom = cameraRef.current.zoom;
      const nextCam: CameraState = {
        panX: pan.startPanX - (event.clientX - pan.startClientX) / zoom,
        panY: pan.startPanY - (event.clientY - pan.startClientY) / zoom,
        zoom,
      };
      cameraRef.current = nextCam;
      setCamera(nextCam);
      return;
    }

    const pt = getWorldPoint(event);
    const snapRadius = 14 / cameraRef.current.zoom;
    const alignThreshold = 10 / cameraRef.current.zoom;

    // Show subtle shape anchor dots when hovering with Line or Arrow tool
    if (
      (tool === "line" || tool === "arrow") &&
      !draftItem &&
      !dragMoveRef.current &&
      !dragEndpointRef.current
    ) {
      const nearby = findNearbyShapeAnchors(
        wb.items,
        pt,
        90 / cameraRef.current.zoom
      );
      setNearbyAnchors(nearby);
      const nearest = !event.altKey
        ? findNearestShapeAnchor(wb.items, pt, snapRadius)
        : null;
      setSnapGuides(
        nearest ? [{ kind: "point", x: nearest.x, y: nearest.y }] : []
      );
      return;
    }

    // Resizing a selected shape via one of its 8 handles
    if (dragShapeResizeRef.current) {
      const drag = dragShapeResizeRef.current;
      drag.moved = true;
      const targetItem = drag.baseItems.find((i) => i.id === drag.itemId);
      if (
        !targetItem ||
        (targetItem.kind !== "rectangle" &&
          targetItem.kind !== "ellipse" &&
          targetItem.kind !== "diamond")
      ) {
        return;
      }
      const resized = resizeShapeByHandle(
        targetItem,
        drag.baseBox,
        drag.handle,
        pt,
        {
          forceSquare: event.shiftKey,
          snapSquare: !event.altKey,
          snapThreshold: 8 / cameraRef.current.zoom,
        }
      );
      setSnapGuides(resized.guides);
      setLiveItems(
        drag.baseItems.map((item) =>
          item.id === drag.itemId ? resized.item : item
        )
      );
      return;
    }

    // Dragging an endpoint handle of a selected line/arrow
    if (dragEndpointRef.current) {
      const drag = dragEndpointRef.current;
      drag.moved = true;
      const targetItem = drag.baseItems.find((i) => i.id === drag.itemId);
      if (
        !targetItem ||
        (targetItem.kind !== "line" && targetItem.kind !== "arrow")
      ) {
        return;
      }

      const otherEnd =
        drag.end === "start"
          ? { x: targetItem.x2, y: targetItem.y2 }
          : { x: targetItem.x1, y: targetItem.y1 };

      const snappedAnchor = !event.altKey
        ? findNearestShapeAnchor(drag.baseItems, pt, snapRadius, drag.itemId)
        : null;
      let nextPt: WhiteboardPoint;
      const guides: SnapGuide[] = [];
      if (snappedAnchor) {
        nextPt = { x: snappedAnchor.x, y: snappedAnchor.y };
        guides.push({ kind: "point", x: snappedAnchor.x, y: snappedAnchor.y });
      } else if (event.shiftKey) {
        nextPt = snapAnglePoint(otherEnd.x, otherEnd.y, pt.x, pt.y);
      } else if (!event.altKey) {
        const axisSnap = snapAxisLinePoint(
          otherEnd.x,
          otherEnd.y,
          pt.x,
          pt.y,
          7 / cameraRef.current.zoom
        );
        nextPt = axisSnap.point;
        if (axisSnap.axis) {
          guides.push({
            kind: "line",
            x1: otherEnd.x,
            y1: otherEnd.y,
            x2: nextPt.x,
            y2: nextPt.y,
          });
        }
      } else {
        nextPt = pt;
      }

      setNearbyAnchors(
        findNearbyShapeAnchors(
          drag.baseItems,
          pt,
          90 / cameraRef.current.zoom,
          drag.itemId
        )
      );
      setSnapGuides(guides);

      setLiveItems(
        drag.baseItems.map((item) => {
          if (item.id !== drag.itemId) return item;
          if (item.kind !== "line" && item.kind !== "arrow") return item;
          return drag.end === "start"
            ? { ...item, x1: nextPt.x, y1: nextPt.y }
            : { ...item, x2: nextPt.x, y2: nextPt.y };
        })
      );
      return;
    }

    // Moving a selected item with smart snapping
    if (dragMoveRef.current) {
      const drag = dragMoveRef.current;
      const dx = pt.x - drag.startPoint.x;
      const dy = pt.y - drag.startPoint.y;
      if (!drag.moved && Math.hypot(dx, dy) < 2 / cameraRef.current.zoom) return;
      drag.moved = true;

      const baseItem = drag.baseItems.find((i) => i.id === drag.itemId);
      if (!baseItem) return;

      const translated = translateWhiteboardItem(baseItem, dx, dy);
      const otherItems = drag.baseItems.filter((i) => i.id !== drag.itemId);

      let finalItem = translated;
      let guides: SnapGuide[] = [];
      if (!event.altKey) {
        const snapped = snapMovedItem(translated, otherItems, alignThreshold);
        finalItem = snapped.item;
        guides = snapped.guides;
      }

      setSnapGuides(guides);
      setLiveItems(
        drag.baseItems.map((item) =>
          item.id === drag.itemId ? finalItem : item
        )
      );
      return;
    }

    if (erasingRef.current?.active) {
      const currentList = liveItems ?? erasingRef.current.baseItems;
      const hit = findTopHitItem(currentList, pt);
      if (hit) {
        erasingRef.current.erasedAny = true;
        setLiveItems(currentList.filter((item) => item.id !== hit.id));
      }
      return;
    }

    // Update hover cursor when over a selected shape's resize handle or line endpoint
    if (
      tool === "select" &&
      selectedItem &&
      !dragMoveRef.current &&
      !dragShapeResizeRef.current &&
      !dragEndpointRef.current &&
      !draftItem
    ) {
      if (isShapeItem(selectedItem)) {
        const hitHandle = hitTestShapeResizeHandle(
          getItemBoundingBox(selectedItem),
          pt,
          9 / cameraRef.current.zoom
        );
        const nextCursor = hitHandle ? hitHandle.cursor : null;
        if (nextCursor !== hoverHandleCursor) {
          setHoverHandleCursor(nextCursor);
        }
      } else if (
        selectedItem.kind === "line" ||
        selectedItem.kind === "arrow"
      ) {
        const r = 10 / cameraRef.current.zoom;
        const onEnd =
          Math.hypot(pt.x - selectedItem.x1, pt.y - selectedItem.y1) <= r ||
          Math.hypot(pt.x - selectedItem.x2, pt.y - selectedItem.y2) <= r;
        const nextCursor = onEnd ? "cursor-move" : null;
        if (nextCursor !== hoverHandleCursor) {
          setHoverHandleCursor(nextCursor);
        }
      } else if (hoverHandleCursor !== null) {
        setHoverHandleCursor(null);
      }
    }

    if (!draftItem || !drawOriginRef.current) return;
    const origin = drawOriginRef.current;

    if (draftItem.kind === "freehand") {
      const last = draftItem.points[draftItem.points.length - 1];
      if (
        last &&
        Math.hypot(pt.x - last.x, pt.y - last.y) < 1.8 / cameraRef.current.zoom
      ) {
        return;
      }
      setDraftItem({
        ...draftItem,
        points: [...draftItem.points, pt],
      });
    } else if (
      draftItem.kind === "rectangle" ||
      draftItem.kind === "ellipse" ||
      draftItem.kind === "diamond"
    ) {
      let width = pt.x - origin.x;
      let height = pt.y - origin.y;
      let isSquareSnap = false;
      if (event.shiftKey) {
        const size = Math.max(Math.abs(width), Math.abs(height));
        width = Math.sign(width || 1) * size;
        height = Math.sign(height || 1) * size;
        isSquareSnap = size >= 8;
      } else if (!event.altKey) {
        const snapped = snapShapeProportions(
          width,
          height,
          8 / cameraRef.current.zoom
        );
        width = snapped.width;
        height = snapped.height;
        isSquareSnap = snapped.snapped;
      }
      const roundedW = Math.round(width * 10) / 10;
      const roundedH = Math.round(height * 10) / 10;
      setSnapGuides(
        isSquareSnap
          ? [
              {
                kind: "line",
                x1: origin.x,
                y1: origin.y,
                x2: origin.x + roundedW,
                y2: origin.y + roundedH,
              },
            ]
          : []
      );
      setDraftItem({
        ...draftItem,
        x: origin.x,
        y: origin.y,
        width: roundedW,
        height: roundedH,
      });
    } else if (draftItem.kind === "line" || draftItem.kind === "arrow") {
      setNearbyAnchors(
        findNearbyShapeAnchors(wb.items, pt, 90 / cameraRef.current.zoom)
      );
      const snappedEnd = !event.altKey
        ? findNearestShapeAnchor(wb.items, pt, snapRadius)
        : null;
      let target: WhiteboardPoint;
      const guides: SnapGuide[] = [];
      if (snappedEnd) {
        target = { x: snappedEnd.x, y: snappedEnd.y };
        guides.push({ kind: "point", x: snappedEnd.x, y: snappedEnd.y });
      } else if (event.shiftKey) {
        target = snapAnglePoint(origin.x, origin.y, pt.x, pt.y);
      } else if (!event.altKey) {
        const axisSnap = snapAxisLinePoint(
          origin.x,
          origin.y,
          pt.x,
          pt.y,
          7 / cameraRef.current.zoom
        );
        target = axisSnap.point;
        if (axisSnap.axis) {
          guides.push({
            kind: "line",
            x1: origin.x,
            y1: origin.y,
            x2: target.x,
            y2: target.y,
          });
        }
      } else {
        target = pt;
      }
      setSnapGuides(guides);
      setDraftItem({
        ...draftItem,
        x2: target.x,
        y2: target.y,
      });
    }
  };

  const finishPointerAction = () => {
    if (panDragRef.current) {
      panDragRef.current = null;
      setIsPanningDrag(false);
      schedulePersistCamera(cameraRef.current);
      return;
    }

    if (dragShapeResizeRef.current) {
      const drag = dragShapeResizeRef.current;
      dragShapeResizeRef.current = null;
      setSnapGuides([]);
      if (drag.moved && liveItems) {
        commitItems(liveItems, drag.baseItems);
      }
      setLiveItems(null);
      return;
    }

    if (dragEndpointRef.current) {
      const drag = dragEndpointRef.current;
      dragEndpointRef.current = null;
      setSnapGuides([]);
      setNearbyAnchors([]);
      if (drag.moved && liveItems) {
        commitItems(liveItems, drag.baseItems);
      }
      setLiveItems(null);
      return;
    }

    if (dragMoveRef.current) {
      const drag = dragMoveRef.current;
      dragMoveRef.current = null;
      setSnapGuides([]);
      if (drag.moved && liveItems) {
        commitItems(liveItems, drag.baseItems);
      }
      setLiveItems(null);
      return;
    }

    if (erasingRef.current) {
      const erasing = erasingRef.current;
      erasingRef.current = null;
      if (erasing.erasedAny && liveItems) {
        commitItems(liveItems, erasing.baseItems);
      }
      setLiveItems(null);
      return;
    }

    if (draftItem) {
      let valid = true;
      if (
        draftItem.kind === "rectangle" ||
        draftItem.kind === "ellipse" ||
        draftItem.kind === "diamond"
      ) {
        valid =
          Math.abs(draftItem.width) >= 4 || Math.abs(draftItem.height) >= 4;
      } else if (draftItem.kind === "line" || draftItem.kind === "arrow") {
        valid =
          Math.hypot(
            draftItem.x2 - draftItem.x1,
            draftItem.y2 - draftItem.y1
          ) >= 4;
      }
      if (valid) {
        commitItems([...wb.items, draftItem]);
      }
      setDraftItem(null);
      setSnapGuides([]);
      drawOriginRef.current = null;
    }
  };

  const handleSvgPointerLeave = () => {
    if (
      !draftItem &&
      !dragMoveRef.current &&
      !dragEndpointRef.current &&
      !dragShapeResizeRef.current
    ) {
      setNearbyAnchors([]);
      setSnapGuides([]);
      setHoverHandleCursor(null);
    }
  };

  const handleSvgDoubleClick = (event: React.MouseEvent<SVGSVGElement>) => {
    const pt = getWorldPoint(event);
    const hit = findTopHitItem(wb.items, pt);
    if (hit && hit.kind === "text") {
      setTextEditor({
        id: hit.id,
        x: hit.x,
        y: hit.y,
        text: hit.text,
        color: hit.color,
        fontSize: hit.fontSize,
      });
      setSelectedId(hit.id);
      return;
    }
    // Double-clicking any shape opens centered text editor inside that shape!
    if (hit && isShapeItem(hit)) {
      const box = getItemBoundingBox(hit);
      const cx = box.x + box.width / 2;
      const cy = box.y + box.height / 2;
      setTextEditor({
        id: null,
        x: Math.max(box.x + 8, cx - 48),
        y: cy - fontSize * 0.65,
        text: "",
        color: strokeColor,
        fontSize,
        snapCenterTarget: { x: cx, y: cy },
      });
    }
  };

  const updateSelectedStyle = (patch: {
    stroke?: string;
    fill?: string;
    strokeWidth?: number;
    fontSize?: number;
  }) => {
    if (!selectedId) return;
    let changed = false;
    const nextItems = wb.items.map((item) => {
      if (item.id !== selectedId) return item;
      if (item.kind === "text") {
        changed = true;
        return {
          ...item,
          ...(patch.stroke ? { color: patch.stroke } : {}),
          ...(patch.fontSize ? { fontSize: patch.fontSize } : {}),
        };
      }
      if (
        item.kind === "rectangle" ||
        item.kind === "ellipse" ||
        item.kind === "diamond"
      ) {
        changed = true;
        return {
          ...item,
          ...(patch.stroke ? { stroke: patch.stroke } : {}),
          ...(patch.fill ? { fill: patch.fill } : {}),
          ...(patch.strokeWidth ? { strokeWidth: patch.strokeWidth } : {}),
        };
      }
      changed = true;
      return {
        ...item,
        ...(patch.stroke ? { stroke: patch.stroke } : {}),
        ...(patch.strokeWidth ? { strokeWidth: patch.strokeWidth } : {}),
      };
    });
    if (changed) {
      commitItems(nextItems);
    }
  };

  const handleToggleFullscreen = async () => {
    const el = containerRef.current;
    if (!el) return;
    try {
      if (document.fullscreenElement === el) {
        await document.exitFullscreen();
      } else if (typeof el.requestFullscreen === "function") {
        await el.requestFullscreen();
      } else {
        setIsFullPage((prev) => !prev);
      }
    } catch {
      setIsFullPage((prev) => !prev);
    }
  };

  const startResizeDrag = (
    axis: "right" | "bottom" | "corner",
    event: React.PointerEvent<HTMLButtonElement>
  ) => {
    event.preventDefault();
    event.stopPropagation();
    const startX = event.clientX;
    const startY = event.clientY;
    const startWidth =
      wb.width ??
      Math.round(containerRef.current?.getBoundingClientRect().width ?? 760);
    const startHeight = wb.height ?? DEFAULT_WHITEBOARD_HEIGHT;

    let latestWidth: number | undefined = wb.width;
    let latestHeight = startHeight;

    const onMove = (moveEvent: PointerEvent) => {
      if (axis === "right" || axis === "corner") {
        latestWidth = clampWhiteboardWidth(
          startWidth + (moveEvent.clientX - startX)
        );
      }
      if (axis === "bottom" || axis === "corner") {
        latestHeight = clampWhiteboardHeight(
          startHeight + (moveEvent.clientY - startY)
        );
      }
      setResizePreview({ width: latestWidth, height: latestHeight });
    };

    const onUp = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
      setResizePreview(null);
      patchConfig({
        ...(latestWidth !== undefined
          ? { width: latestWidth, fullWidth: false }
          : {}),
        height: latestHeight,
      });
    };

    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
  };

  const handleContainerKeyDown = (
    event: React.KeyboardEvent<HTMLDivElement>
  ) => {
    const target = event.target as HTMLElement | null;
    if (
      target?.tagName === "INPUT" ||
      target?.tagName === "TEXTAREA" ||
      target?.tagName === "SELECT"
    ) {
      return;
    }

    if (event.code === "Space" && !event.repeat) {
      event.preventDefault();
      setIsSpacePanning(true);
      return;
    }

    const isMod = event.metaKey || event.ctrlKey;
    if (isMod && event.key.toLowerCase() === "z") {
      event.preventDefault();
      event.stopPropagation();
      if (event.shiftKey) {
        handleRedo();
      } else {
        handleUndo();
      }
      return;
    }
    if (isMod && event.key.toLowerCase() === "y") {
      event.preventDefault();
      event.stopPropagation();
      handleRedo();
      return;
    }

    if (event.key === "Escape") {
      if (sizeMenuOpen) {
        event.preventDefault();
        setSizeMenuPos(null);
        return;
      }
      if (selectedId) {
        event.preventDefault();
        setSelectedId(null);
        return;
      }
      if (isFullPage && !isFullscreen) {
        event.preventDefault();
        setIsFullPage(false);
        return;
      }
    }

    if (
      (event.key === "Backspace" || event.key === "Delete") &&
      selectedId
    ) {
      event.preventDefault();
      event.stopPropagation();
      handleDeleteSelected();
      return;
    }

    if (!isMod && !event.altKey) {
      const key = event.key.toLowerCase();
      const matched = TOOL_BUTTONS.find(
        (btn) => btn.shortcut.toLowerCase() === key
      );
      if (matched) {
        event.preventDefault();
        setTool(matched.id);
        setNearbyAnchors([]);
        setSnapGuides([]);
      }
    }
  };

  const handleContainerKeyUp = (
    event: React.KeyboardEvent<HTMLDivElement>
  ) => {
    if (event.code === "Space") {
      setIsSpacePanning(false);
    }
  };

  const showFillPicker =
    tool === "rectangle" ||
    tool === "ellipse" ||
    tool === "diamond" ||
    selectedItem?.kind === "rectangle" ||
    selectedItem?.kind === "ellipse" ||
    selectedItem?.kind === "diamond";

  const showFontPicker = tool === "text" || selectedItem?.kind === "text";

  const activeStrokeColor = selectedItem
    ? selectedItem.kind === "text"
      ? selectedItem.color
      : selectedItem.stroke
    : strokeColor;

  const activeFillColor =
    selectedItem &&
    (selectedItem.kind === "rectangle" ||
      selectedItem.kind === "ellipse" ||
      selectedItem.kind === "diamond")
      ? selectedItem.fill
      : fillColor;

  const activeStrokeWidth =
    selectedItem && selectedItem.kind !== "text"
      ? selectedItem.strokeWidth
      : strokeWidth;

  const activeFontSize =
    selectedItem?.kind === "text" ? selectedItem.fontSize : fontSize;

  const cursorClass = isPanningDrag
    ? "cursor-grabbing"
    : tool === "hand" || isSpacePanning
      ? "cursor-grab"
      : hoverHandleCursor
        ? hoverHandleCursor
        : tool === "select"
          ? "cursor-default"
          : tool === "text"
            ? "cursor-text"
            : tool === "eraser"
              ? "cursor-cell"
              : "cursor-crosshair";

  const selectionBox = selectedItem ? getItemBoundingBox(selectedItem) : null;
  const viewW = viewportSize.width / camera.zoom;
  const viewH = viewportSize.height / camera.zoom;
  const invZoom = 1 / camera.zoom;

  const inlineStyle: React.CSSProperties | undefined =
    !isExpanded && activeWidth !== undefined
      ? { width: `${activeWidth}px`, maxWidth: "100%" }
      : undefined;

  const openSizeMenu = () => {
    if (sizeMenuOpen) {
      setSizeMenuPos(null);
      return;
    }
    const btn = sizeBtnRef.current;
    if (!btn) return;
    const rect = btn.getBoundingClientRect();
    const menuWidth = 256;
    const pad = 12;
    const left = Math.max(
      pad,
      Math.min(rect.right - menuWidth, window.innerWidth - menuWidth - pad)
    );
    const top = Math.max(
      pad,
      Math.min(rect.bottom + 6, window.innerHeight - 240 - pad)
    );
    setSizeMenuPos({ top, left });
  };

  return (
    <div
      ref={containerRef}
      tabIndex={-1}
      data-whiteboard-surface="true"
      onPointerDown={(e) => e.stopPropagation()}
      onKeyDown={handleContainerKeyDown}
      onKeyUp={handleContainerKeyUp}
      onBlur={() => setIsSpacePanning(false)}
      style={inlineStyle}
      className={`group/wb relative flex flex-col border border-border bg-canvas text-foreground outline-none ${
        isFullscreen
          ? "h-screen w-screen rounded-none border-0"
          : isFullPage
            ? "fixed inset-0 z-50 h-dvh w-screen rounded-none border-0 shadow-2xl"
            : "w-full rounded-xl shadow-xs"
      }`}
    >
      {/* Top Header Bar: Title + Size & View Controls */}
      <div
        className={`flex flex-wrap items-center justify-between gap-2 border-b border-border bg-surface/80 px-3 py-1.5 ${
          isExpanded ? "" : "rounded-t-xl"
        }`}
      >
        <div className="flex min-w-0 items-center gap-2">
          <span
            aria-hidden="true"
            className="inline-flex size-5 shrink-0 items-center justify-center rounded bg-primary/12 text-primary"
          >
            <svg viewBox="0 0 20 20" className="size-3.5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
              <rect x="2.5" y="3.5" width="15" height="11" rx="2" />
              <path d="M6.5 11L9 8.5L11 10.5L14 7.5" />
              <line x1="7" y1="17" x2="13" y2="17" />
            </svg>
          </span>
          <input
            type="text"
            aria-label="Whiteboard title"
            placeholder="Whiteboard"
            value={title ?? ""}
            onChange={(e) => patchConfig({}, e.currentTarget.value)}
            className="w-36 min-w-0 bg-transparent text-xs font-semibold text-foreground placeholder:text-muted/70 focus:outline-none sm:w-48"
          />
        </div>

        <div className="flex flex-wrap items-center gap-1">
          {/* Custom Size Popover Trigger (inline mode) */}
          {!isExpanded && (
            <div className="relative">
              <button
                ref={sizeBtnRef}
                type="button"
                aria-label="Customize whiteboard width and height"
                aria-expanded={sizeMenuOpen}
                onClick={openSizeMenu}
                className={`inline-flex h-7 items-center gap-1 rounded px-2 text-xs transition-colors focus-visible:outline-2 focus-visible:outline-primary ${
                  sizeMenuOpen
                    ? "bg-secondary font-medium text-foreground"
                    : "text-muted hover:bg-secondary hover:text-foreground"
                }`}
              >
                <span className="tabular-nums">
                  {activeWidth !== undefined ? `${activeWidth}` : "Auto"} ×{" "}
                  {activeHeight}
                </span>
              </button>

              {sizeMenuPos && (
                <div
                  ref={sizePopoverRef}
                  style={{ top: sizeMenuPos.top, left: sizeMenuPos.left }}
                  className="fixed z-[60] w-64 rounded-lg border border-border bg-canvas p-3 shadow-xl"
                >
                  <p className="mb-2 text-xs font-semibold text-foreground">
                    Canvas size (px)
                  </p>
                  <div className="grid grid-cols-2 gap-2">
                    <label className="flex flex-col gap-1 text-[11px] text-muted">
                      <span>Width</span>
                      <div className="flex items-center gap-1">
                        <input
                          type="number"
                          min={MIN_WHITEBOARD_WIDTH}
                          max={MAX_WHITEBOARD_WIDTH}
                          step={20}
                          placeholder="Auto"
                          value={wb.width ?? ""}
                          onChange={(e) => {
                            const raw = e.currentTarget.value.trim();
                            if (!raw) {
                              patchConfig({ width: undefined });
                              return;
                            }
                            const num = Number.parseInt(raw, 10);
                            if (Number.isFinite(num)) {
                              patchConfig({
                                width: clampWhiteboardWidth(num),
                                fullWidth: false,
                              });
                            }
                          }}
                          className="h-7 w-full rounded border border-border bg-surface px-2 text-xs text-foreground tabular-nums"
                        />
                      </div>
                    </label>

                    <label className="flex flex-col gap-1 text-[11px] text-muted">
                      <span>Height</span>
                      <input
                        type="number"
                        min={MIN_WHITEBOARD_HEIGHT}
                        max={MAX_WHITEBOARD_HEIGHT}
                        step={20}
                        value={wb.height ?? DEFAULT_WHITEBOARD_HEIGHT}
                        onChange={(e) => {
                          const num = Number.parseInt(
                            e.currentTarget.value,
                            10
                          );
                          if (Number.isFinite(num)) {
                            patchConfig({
                              height: clampWhiteboardHeight(num),
                            });
                          }
                        }}
                        className="h-7 w-full rounded border border-border bg-surface px-2 text-xs text-foreground tabular-nums"
                      />
                    </label>
                  </div>

                  <div className="mt-2.5 flex items-center justify-between gap-1">
                    <span className="text-[11px] text-muted">Height presets</span>
                    <div className="flex items-center gap-1">
                      {HEIGHT_PRESETS.map((preset) => (
                        <button
                          key={preset}
                          type="button"
                          onClick={() => patchConfig({ height: preset })}
                          className={`rounded px-1.5 py-0.5 text-[11px] tabular-nums transition-colors ${
                            (wb.height ?? DEFAULT_WHITEBOARD_HEIGHT) === preset
                              ? "bg-primary text-primary-foreground"
                              : "bg-secondary text-muted hover:text-foreground"
                          }`}
                        >
                          {preset}
                        </button>
                      ))}
                    </div>
                  </div>

                  {wb.width !== undefined && (
                    <button
                      type="button"
                      onClick={() => patchConfig({ width: undefined })}
                      className="mt-2.5 w-full rounded border border-border bg-surface py-1 text-xs font-medium text-muted transition-colors hover:bg-secondary hover:text-foreground"
                    >
                      Reset width to Auto (100%)
                    </button>
                  )}
                </div>
              )}
            </div>
          )}

          {/* Full Width Toggle (inline page width) */}
          {!isExpanded && (
            <button
              type="button"
              aria-label={
                wb.fullWidth
                  ? "Switch whiteboard to default width"
                  : "Expand whiteboard to full width"
              }
              aria-pressed={Boolean(wb.fullWidth)}
              title={wb.fullWidth ? "Default width" : "Full width"}
              onClick={() =>
                patchConfig({
                  fullWidth: !wb.fullWidth,
                  ...(!wb.fullWidth ? { width: undefined } : {}),
                })
              }
              className={`inline-flex h-7 items-center gap-1 rounded px-2 text-xs transition-colors focus-visible:outline-2 focus-visible:outline-primary ${
                wb.fullWidth
                  ? "bg-secondary font-medium text-foreground"
                  : "text-muted hover:bg-secondary hover:text-foreground"
              }`}
            >
              <Icon name="full-width" className="size-3.5" />
              <span className="hidden md:inline">Full width</span>
            </button>
          )}

          {/* Full Page View Toggle */}
          {!isFullscreen && (
            <button
              type="button"
              aria-label={
                isFullPage ? "Exit full page view" : "Open full page view"
              }
              aria-pressed={isFullPage}
              title={isFullPage ? "Exit full page (Esc)" : "Full page view"}
              onClick={() => {
                setSizeMenuPos(null);
                setIsFullPage((prev) => !prev);
              }}
              className={`inline-flex h-7 items-center gap-1 rounded px-2 text-xs transition-colors focus-visible:outline-2 focus-visible:outline-primary ${
                isFullPage
                  ? "bg-primary text-primary-foreground font-medium"
                  : "text-muted hover:bg-secondary hover:text-foreground"
              }`}
            >
              <Icon
                name={isFullPage ? "minimize" : "maximize"}
                className="size-3.5"
              />
              <span className="hidden sm:inline">
                {isFullPage ? "Exit full page" : "Full page"}
              </span>
            </button>
          )}

          {/* Browser Full Screen Toggle */}
          <button
            type="button"
            aria-label={
              isFullscreen ? "Exit full screen" : "Enter full screen"
            }
            aria-pressed={isFullscreen}
            title={isFullscreen ? "Exit full screen (Esc)" : "Full screen"}
            onClick={() => void handleToggleFullscreen()}
            className={`inline-flex h-7 items-center gap-1 rounded px-2 text-xs transition-colors focus-visible:outline-2 focus-visible:outline-primary ${
              isFullscreen
                ? "bg-primary text-primary-foreground font-medium"
                : "text-muted hover:bg-secondary hover:text-foreground"
            }`}
          >
            <FullscreenGlyph active={isFullscreen} />
            <span className="hidden lg:inline">
              {isFullscreen ? "Exit full screen" : "Full screen"}
            </span>
          </button>
        </div>
      </div>

      {/* Drawing Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border bg-surface/40 px-2.5 py-1.5">
        {/* Tools */}
        <div
          role="toolbar"
          aria-label="Whiteboard drawing tools"
          className="flex flex-wrap items-center gap-0.5"
        >
          {TOOL_BUTTONS.map((btn) => {
            const active = tool === btn.id;
            return (
              <button
                key={btn.id}
                type="button"
                aria-label={`${btn.label} (${btn.shortcut})`}
                aria-pressed={active}
                title={`${btn.label} (${btn.shortcut})`}
                onClick={() => {
                  if (textEditor) commitTextEditor();
                  setTool(btn.id);
                  setNearbyAnchors([]);
                  setSnapGuides([]);
                }}
                className={`inline-flex size-7 items-center justify-center rounded-md transition-colors focus-visible:outline-2 focus-visible:outline-primary ${
                  active
                    ? "bg-primary text-primary-foreground shadow-xs"
                    : "text-muted hover:bg-secondary hover:text-foreground"
                }`}
              >
                <ToolGlyph tool={btn.id} />
              </button>
            );
          })}
        </div>

        {/* Style Controls: Color, Fill, Stroke Width / Font Size */}
        <div className="flex flex-wrap items-center gap-2">
          {/* Stroke / Text Color Swatches */}
          <div
            role="group"
            aria-label="Stroke color"
            className="flex items-center gap-1"
          >
            {WHITEBOARD_STROKE_COLORS.map((swatch) => {
              const active = activeStrokeColor === swatch.id;
              return (
                <button
                  key={swatch.id}
                  type="button"
                  aria-label={swatch.label}
                  aria-pressed={active}
                  title={swatch.label}
                  onClick={() => {
                    setStrokeColor(swatch.id);
                    updateSelectedStyle({ stroke: swatch.id });
                  }}
                  className={`inline-flex size-4.5 items-center justify-center rounded-full border transition-transform ${
                    active
                      ? "scale-110 border-primary ring-2 ring-primary/30"
                      : "border-border hover:scale-110"
                  }`}
                  style={{
                    backgroundColor:
                      swatch.id === "currentColor"
                        ? "var(--foreground)"
                        : swatch.id,
                  }}
                />
              );
            })}
          </div>

          {/* Shape Fill Swatches */}
          {showFillPicker && (
            <>
              <span aria-hidden="true" className="h-4 w-px bg-border" />
              <div
                role="group"
                aria-label="Shape fill"
                className="flex items-center gap-1"
              >
                {WHITEBOARD_FILL_COLORS.map((swatch) => {
                  const active = activeFillColor === swatch.id;
                  return (
                    <button
                      key={swatch.id}
                      type="button"
                      aria-label={swatch.label}
                      aria-pressed={active}
                      title={swatch.label}
                      onClick={() => {
                        setFillColor(swatch.id);
                        updateSelectedStyle({ fill: swatch.id });
                      }}
                      className={`relative inline-flex size-4.5 items-center justify-center rounded border transition-transform ${
                        active
                          ? "scale-110 border-primary ring-2 ring-primary/30"
                          : "border-border hover:scale-110"
                      }`}
                      style={{
                        backgroundColor:
                          swatch.id === "transparent"
                            ? "var(--canvas)"
                            : swatch.id,
                      }}
                    >
                      {swatch.id === "transparent" && (
                        <span
                          aria-hidden="true"
                          className="h-px w-3.5 -rotate-45 bg-danger/70"
                        />
                      )}
                    </button>
                  );
                })}
              </div>
            </>
          )}

          <span aria-hidden="true" className="h-4 w-px bg-border" />

          {/* Stroke Width or Font Size */}
          {showFontPicker ? (
            <div
              role="group"
              aria-label="Text size"
              className="flex items-center gap-0.5"
            >
              {FONT_SIZES.map((size) => (
                <button
                  key={size}
                  type="button"
                  aria-label={`Font size ${size}px`}
                  aria-pressed={activeFontSize === size}
                  onClick={() => {
                    setFontSize(size);
                    updateSelectedStyle({ fontSize: size });
                  }}
                  className={`inline-flex h-6 min-w-6 items-center justify-center rounded px-1 text-[11px] font-medium tabular-nums transition-colors ${
                    activeFontSize === size
                      ? "bg-secondary text-foreground"
                      : "text-muted hover:bg-secondary/70 hover:text-foreground"
                  }`}
                >
                  {size}
                </button>
              ))}
            </div>
          ) : (
            <div
              role="group"
              aria-label="Stroke width"
              className="flex items-center gap-0.5"
            >
              {STROKE_WIDTHS.map((sw) => (
                <button
                  key={sw}
                  type="button"
                  aria-label={`Stroke width ${sw}`}
                  aria-pressed={activeStrokeWidth === sw}
                  title={`Stroke ${sw}px`}
                  onClick={() => {
                    setStrokeWidth(sw);
                    updateSelectedStyle({ strokeWidth: sw });
                  }}
                  className={`inline-flex size-6 items-center justify-center rounded transition-colors ${
                    activeStrokeWidth === sw
                      ? "bg-secondary text-foreground"
                      : "text-muted hover:bg-secondary/70 hover:text-foreground"
                  }`}
                >
                  <span
                    aria-hidden="true"
                    className="rounded-full bg-current"
                    style={{
                      width: `${Math.min(12, Math.max(3, sw * 1.6))}px`,
                      height: `${Math.min(12, Math.max(3, sw * 1.6))}px`,
                    }}
                  />
                </button>
              ))}
            </div>
          )}

          <span aria-hidden="true" className="h-4 w-px bg-border" />

          {/* Background Pattern Toggle */}
          <button
            type="button"
            aria-label={`Background: ${activeBg}. Click to cycle`}
            title={`Background: ${activeBg}`}
            onClick={() => {
              const order: WhiteboardBackground[] = ["dots", "grid", "blank"];
              const nextBg =
                order[(order.indexOf(activeBg) + 1) % order.length];
              patchConfig({ background: nextBg });
            }}
            className="inline-flex h-6 items-center rounded px-1.5 text-[11px] font-medium capitalize text-muted transition-colors hover:bg-secondary hover:text-foreground"
          >
            {activeBg}
          </button>

          <span aria-hidden="true" className="h-4 w-px bg-border" />

          {/* Undo / Redo / Delete / Clear */}
          <div className="flex items-center gap-0.5">
            <button
              type="button"
              aria-label="Undo"
              title="Undo (⌘Z)"
              disabled={undoStack.length === 0}
              onClick={handleUndo}
              className="inline-flex size-6 items-center justify-center rounded text-muted transition-colors hover:bg-secondary hover:text-foreground disabled:opacity-35"
            >
              <UndoGlyph />
            </button>
            <button
              type="button"
              aria-label="Redo"
              title="Redo (⇧⌘Z)"
              disabled={redoStack.length === 0}
              onClick={handleRedo}
              className="inline-flex size-6 items-center justify-center rounded text-muted transition-colors hover:bg-secondary hover:text-foreground disabled:opacity-35"
            >
              <RedoGlyph />
            </button>
            {selectedId && (
              <button
                type="button"
                aria-label="Delete selected item"
                title="Delete selected (Del)"
                onClick={handleDeleteSelected}
                className="inline-flex size-6 items-center justify-center rounded text-danger transition-colors hover:bg-secondary"
              >
                <Icon name="trash" className="size-3.5" />
              </button>
            )}
            <button
              type="button"
              aria-label="Clear whiteboard"
              title="Clear canvas"
              disabled={wb.items.length === 0}
              onClick={handleClearAll}
              className="inline-flex h-6 items-center rounded px-1.5 text-[11px] font-medium text-muted transition-colors hover:bg-secondary hover:text-danger disabled:opacity-35"
            >
              Clear
            </button>
          </div>
        </div>
      </div>

      {/* Main Infinite Drawing Surface */}
      <div
        ref={surfaceRef}
        className={`relative w-full overflow-hidden overscroll-contain bg-canvas ${
          isExpanded ? "min-h-0 flex-1" : ""
        }`}
        style={isExpanded ? undefined : { height: `${activeHeight}px` }}
      >
        <svg
          ref={svgRef}
          viewBox={`${camera.panX} ${camera.panY} ${viewW} ${viewH}`}
          onPointerDown={handleSvgPointerDown}
          onPointerMove={handleSvgPointerMove}
          onPointerUp={finishPointerAction}
          onPointerCancel={finishPointerAction}
          onPointerLeave={handleSvgPointerLeave}
          onDoubleClick={handleSvgDoubleClick}
          className={`block h-full w-full touch-none select-none text-foreground ${cursorClass}`}
        >
          <defs>
            {activeBg === "dots" && (
              <pattern
                id={`wb-dots-${patternId}`}
                width="20"
                height="20"
                patternUnits="userSpaceOnUse"
              >
                <circle
                  cx="2"
                  cy="2"
                  r={1.1 * invZoom}
                  fill="currentColor"
                  opacity="0.16"
                />
              </pattern>
            )}
            {activeBg === "grid" && (
              <pattern
                id={`wb-grid-${patternId}`}
                width="24"
                height="24"
                patternUnits="userSpaceOnUse"
              >
                <path
                  d="M 24 0 L 0 0 0 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth={0.6 * invZoom}
                  opacity="0.12"
                />
              </pattern>
            )}
          </defs>

          {activeBg !== "blank" && (
            <rect
              x={camera.panX}
              y={camera.panY}
              width={viewW}
              height={viewH}
              fill={`url(#wb-${activeBg}-${patternId})`}
              pointerEvents="none"
            />
          )}

          {displayedItems.map((item) =>
            renderSvgItem(
              item,
              item.id === selectedId,
              textEditor?.id === item.id
            )
          )}

          {draftItem && renderSvgItem(draftItem, false, false)}

          {/* Subtle shape anchor ports when drawing or reconnecting lines/arrows */}
          {nearbyAnchors.map((anchor) => (
            <circle
              key={`${anchor.shapeId}-${anchor.side}`}
              cx={anchor.x}
              cy={anchor.y}
              r={4 * invZoom}
              fill="var(--canvas)"
              stroke="var(--primary)"
              strokeWidth={1.4 * invZoom}
              opacity={0.75}
              pointerEvents="none"
            />
          ))}

          {/* Active snap guides (alignment lines, snap points, target box highlight) */}
          {snapGuides.map((guide, idx) => {
            if (guide.kind === "line") {
              return (
                <line
                  key={`guide-line-${idx}`}
                  x1={guide.x1}
                  y1={guide.y1}
                  x2={guide.x2}
                  y2={guide.y2}
                  stroke="var(--primary)"
                  strokeWidth={1.25 * invZoom}
                  strokeDasharray={`${4 * invZoom} ${3 * invZoom}`}
                  pointerEvents="none"
                />
              );
            }
            if (guide.kind === "box") {
              return (
                <rect
                  key={`guide-box-${idx}`}
                  x={guide.x - 2 * invZoom}
                  y={guide.y - 2 * invZoom}
                  width={guide.width + 4 * invZoom}
                  height={guide.height + 4 * invZoom}
                  rx={6}
                  fill="var(--primary)"
                  fillOpacity={0.07}
                  stroke="var(--primary)"
                  strokeWidth={1.5 * invZoom}
                  pointerEvents="none"
                />
              );
            }
            return (
              <g key={`guide-pt-${idx}`} pointerEvents="none">
                <circle
                  cx={guide.x}
                  cy={guide.y}
                  r={7 * invZoom}
                  fill="var(--primary)"
                  fillOpacity={0.22}
                />
                <circle
                  cx={guide.x}
                  cy={guide.y}
                  r={3.5 * invZoom}
                  fill="var(--primary)"
                  stroke="var(--canvas)"
                  strokeWidth={1.5 * invZoom}
                />
              </g>
            );
          })}

          {/* Selection bounding box or endpoint handles for lines/arrows */}
          {selectedItem &&
            (selectedItem.kind === "line" || selectedItem.kind === "arrow") ? (
            <g pointerEvents="none">
              <circle
                cx={selectedItem.x1}
                cy={selectedItem.y1}
                r={5 * invZoom}
                fill="var(--canvas)"
                stroke="var(--primary)"
                strokeWidth={1.75 * invZoom}
              />
              <circle
                cx={selectedItem.x2}
                cy={selectedItem.y2}
                r={5 * invZoom}
                fill="var(--canvas)"
                stroke="var(--primary)"
                strokeWidth={1.75 * invZoom}
              />
            </g>
          ) : (
            selectionBox && (
              <g pointerEvents="none">
                <rect
                  x={selectionBox.x - 4 * invZoom}
                  y={selectionBox.y - 4 * invZoom}
                  width={selectionBox.width + 8 * invZoom}
                  height={selectionBox.height + 8 * invZoom}
                  rx={4 * invZoom}
                  fill="none"
                  stroke="var(--primary)"
                  strokeWidth={1.25 * invZoom}
                  strokeDasharray={`${4 * invZoom} ${3 * invZoom}`}
                />
                {selectedItem &&
                  isShapeItem(selectedItem) &&
                  getShapeResizeHandles(selectionBox).map((h) => {
                    const size = 8 * invZoom;
                    return (
                      <rect
                        key={h.handle}
                        x={h.x - size / 2}
                        y={h.y - size / 2}
                        width={size}
                        height={size}
                        rx={1.5 * invZoom}
                        fill="var(--canvas)"
                        stroke="var(--primary)"
                        strokeWidth={1.5 * invZoom}
                      />
                    );
                  })}
              </g>
            )
          )}
        </svg>

        {/* Empty hint */}
        {displayedItems.length === 0 && !draftItem && !textEditor && (
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
            <p className="rounded-full bg-surface/80 px-3 py-1 text-xs text-muted backdrop-blur-xs">
              Draw, snap shapes &amp; arrows, double-click a box to label — scroll or hold Space to pan infinitely
            </p>
          </div>
        )}

        {/* Inline floating Text Editor (aligned to panned/zoomed world coordinates) */}
        {textEditor && (
          <textarea
            ref={textAreaRef}
            aria-label="Whiteboard text"
            rows={1}
            value={textEditor.text}
            onPointerDown={(e) => e.stopPropagation()}
            onChange={(e) => {
              const nextText = e.currentTarget.value;
              setTextEditor((prev) =>
                prev ? { ...prev, text: nextText } : null
              );
            }}
            onBlur={commitTextEditor}
            onKeyDown={(e) => {
              e.stopPropagation();
              if (e.key === "Escape") {
                e.preventDefault();
                setTextEditor(null);
              } else if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
                e.preventDefault();
                commitTextEditor();
              }
            }}
            style={{
              left: `${(textEditor.x - camera.panX) * camera.zoom}px`,
              top: `${(textEditor.y - camera.panY) * camera.zoom}px`,
              fontSize: `${textEditor.fontSize * camera.zoom}px`,
              lineHeight: 1.32,
              color:
                textEditor.color === "currentColor"
                  ? "var(--foreground)"
                  : textEditor.color,
            }}
            className="absolute z-20 min-w-28 resize rounded border border-primary bg-canvas/90 px-1.5 py-0.5 font-sans shadow-sm outline-none"
          />
        )}

        {/* Floating Infinite Canvas Navigation HUD (Zoom & Fit/Recenter) */}
        <div
          onPointerDown={(e) => e.stopPropagation()}
          className="absolute bottom-2.5 start-2.5 z-20 flex items-center gap-0.5 rounded-lg border border-border bg-surface/90 p-0.5 text-[11px] text-muted shadow-xs backdrop-blur-xs"
        >
          <button
            type="button"
            aria-label="Zoom out"
            title="Zoom out"
            onClick={() => handleZoomBy(1 / 1.2)}
            className="inline-flex size-6 items-center justify-center rounded font-medium hover:bg-secondary hover:text-foreground"
          >
            −
          </button>
          <button
            type="button"
            aria-label="Reset zoom to 100%"
            title="Reset zoom to 100%"
            onClick={handleResetZoom}
            className="inline-flex h-6 min-w-10 items-center justify-center rounded px-1 font-medium tabular-nums hover:bg-secondary hover:text-foreground"
          >
            {Math.round(camera.zoom * 100)}%
          </button>
          <button
            type="button"
            aria-label="Zoom in"
            title="Zoom in"
            onClick={() => handleZoomBy(1.2)}
            className="inline-flex size-6 items-center justify-center rounded font-medium hover:bg-secondary hover:text-foreground"
          >
            +
          </button>
          <span aria-hidden="true" className="mx-0.5 h-3.5 w-px bg-border" />
          <button
            type="button"
            aria-label={
              wb.items.length > 0 ? "Fit drawing to view" : "Recenter canvas"
            }
            title={
              wb.items.length > 0 ? "Fit drawing to view" : "Recenter to origin"
            }
            onClick={handleFitView}
            className="inline-flex h-6 items-center rounded px-1.5 font-medium hover:bg-secondary hover:text-foreground"
          >
            {wb.items.length > 0 ? "Fit" : "Center"}
          </button>
        </div>

        {/* Live resize dimensions badge */}
        {resizePreview && (
          <div className="pointer-events-none absolute bottom-3 right-3 z-20 rounded-md bg-foreground px-2 py-0.5 text-[11px] font-medium text-canvas tabular-nums shadow">
            {resizePreview.width !== undefined ? `${resizePreview.width}` : "Auto"}{" "}
            × {resizePreview.height} px
          </div>
        )}

        {/* Interactive Drag Resize Handles (inline mode only) */}
        {!isExpanded && (
          <>
            {/* Right-edge width handle */}
            <button
              type="button"
              aria-label="Drag to resize whiteboard width"
              title="Drag to resize width"
              onPointerDown={(e) => startResizeDrag("right", e)}
              className="absolute inset-y-4 end-0 z-10 flex w-2.5 cursor-ew-resize items-center justify-center opacity-0 transition-opacity hover:opacity-100 focus-visible:opacity-100 group-hover/wb:opacity-80"
            >
              <span className="h-10 w-1 rounded-full bg-border group-hover/wb:bg-muted/60" />
            </button>

            {/* Bottom-edge height handle */}
            <button
              type="button"
              aria-label="Drag to resize whiteboard height"
              title="Drag to resize height"
              onPointerDown={(e) => startResizeDrag("bottom", e)}
              className="absolute inset-x-6 bottom-0 z-10 flex h-2.5 cursor-ns-resize items-center justify-center opacity-0 transition-opacity hover:opacity-100 focus-visible:opacity-100 group-hover/wb:opacity-80"
            >
              <span className="h-1 w-12 rounded-full bg-border group-hover/wb:bg-muted/60" />
            </button>

            {/* Bottom-right corner handle */}
            <button
              type="button"
              aria-label="Drag to resize whiteboard width and height"
              title="Drag to resize width & height"
              onPointerDown={(e) => startResizeDrag("corner", e)}
              className="absolute bottom-0.5 end-0.5 z-20 flex size-4 cursor-nwse-resize items-center justify-center rounded-sm text-muted/60 opacity-0 transition-opacity hover:text-foreground focus-visible:opacity-100 group-hover/wb:opacity-100"
            >
              <svg viewBox="0 0 12 12" className="size-3" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round">
                <line x1="3" y1="11" x2="11" y2="3" />
                <line x1="7" y1="11" x2="11" y2="7" />
              </svg>
            </button>
          </>
        )}
      </div>
    </div>
  );
}
