"use client";

import {
  type ClipboardEvent,
  type CSSProperties,
  type KeyboardEvent,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import { Icon } from "../../assets/icons";
import type { NotionColor } from "../../lib/database-types";
import {
  createDefaultTableData,
  createTableColumn,
  createTableRow,
  TABLE_ALIGNS,
  TABLE_BORDER_STYLES,
  TABLE_COLORS,
  TABLE_SPACINGS,
  type TableBorderStyle,
  type TableCellAlign,
  type TableData,
  type TableSpacing,
} from "../../lib/table-types";
import { useDismissible } from "../../lib/use-dismissible";

interface TableBlockProps {
  data?: TableData;
  onUpdate: (next: TableData) => void;
}

const SPACING_CLASSES: Record<TableSpacing, string> = {
  compact: "px-2 py-1 text-xs leading-4",
  normal: "px-3 py-2 text-sm leading-5",
  comfortable: "px-4 py-3 text-sm leading-6",
};

const ALIGN_CLASSES: Record<TableCellAlign, string> = {
  left: "text-start",
  center: "text-center",
  right: "text-end",
};

function colorBgVar(color?: NotionColor): string | undefined {
  if (!color || color === "default") return undefined;
  return `var(--notion-${color}-bg)`;
}

function borderColorVar(color?: NotionColor): string {
  if (!color || color === "default") return "var(--border)";
  return `var(--notion-${color})`;
}

function cellBgKey(rowId: string, colId: string): string {
  return `${rowId}:${colId}`;
}

function autoResizeTextarea(el: HTMLTextAreaElement | null) {
  if (!el) return;
  el.style.height = "auto";
  el.style.height = `${el.scrollHeight}px`;
}

/** Interactive Notion-style grid table block with customizable borders, alignment, spacing, and row/column/cell backgrounds. */
export function TableBlock({ data, onUpdate }: TableBlockProps) {
  const table = data ?? createDefaultTableData();
  const {
    columns,
    rows,
    headerRow = true,
    headerColumn = false,
    borderStyle = "all",
    borderColor = "default",
    spacing = "normal",
    stripedRows = false,
    fullWidth = false,
    cellBgColors,
  } = table;

  const [focusedCell, setFocusedCell] = useState<{
    rowIdx: number;
    colIdx: number;
  } | null>(null);
  const [styleOpen, setStyleOpen] = useState(false);
  const [sortOpen, setSortOpen] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [isFullPage, setIsFullPage] = useState(false);
  const [colMenu, setColMenu] = useState<{
    idx: number;
    top: number;
    left: number;
  } | null>(null);
  const [rowMenu, setRowMenu] = useState<{
    idx: number;
    top: number;
    left: number;
  } | null>(null);

  const rootRef = useRef<HTMLDivElement>(null);
  const stylePopoverRef = useRef<HTMLDivElement>(null);
  const sortPopoverRef = useRef<HTMLDivElement>(null);
  const colMenuRef = useRef<HTMLDivElement>(null);
  const rowMenuRef = useRef<HTMLDivElement>(null);
  const cellRefs = useRef<Map<string, HTMLTextAreaElement>>(new Map());

  useDismissible(styleOpen, [stylePopoverRef], () => setStyleOpen(false));
  useDismissible(sortOpen, [sortPopoverRef], () => setSortOpen(false));
  useDismissible(colMenu !== null, [colMenuRef], () => setColMenu(null));
  useDismissible(rowMenu !== null, [rowMenuRef], () => setRowMenu(null));

  useEffect(() => {
    const onFullscreenChange = () => {
      setIsFullscreen(document.fullscreenElement === rootRef.current);
    };
    document.addEventListener("fullscreenchange", onFullscreenChange);
    return () => {
      document.removeEventListener("fullscreenchange", onFullscreenChange);
    };
  }, []);

  useEffect(() => {
    if (!isFullPage) return;
    const onKeyDown = (e: globalThis.KeyboardEvent) => {
      if (e.key === "Escape") {
        setIsFullPage(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isFullPage]);

  useEffect(() => {
    for (const el of cellRefs.current.values()) {
      autoResizeTextarea(el);
    }
  }, [rows, columns, spacing, fullWidth]);

  const setCellRef = useCallback(
    (rowId: string, colId: string, el: HTMLTextAreaElement | null) => {
      const key = cellBgKey(rowId, colId);
      if (el) {
        cellRefs.current.set(key, el);
        autoResizeTextarea(el);
      } else {
        cellRefs.current.delete(key);
      }
    },
    []
  );

  const focusCell = useCallback(
    (rowIdx: number, colIdx: number) => {
      const targetRow = rows[rowIdx];
      const targetCol = columns[colIdx];
      if (!targetRow || !targetCol) return;
      requestAnimationFrame(() => {
        const el = cellRefs.current.get(cellBgKey(targetRow.id, targetCol.id));
        if (el) {
          el.focus();
          const len = el.value.length;
          el.setSelectionRange(len, len);
        }
      });
    },
    [columns, rows]
  );

  const updateCell = (rowIdx: number, colIdx: number, value: string) => {
    const nextRows = rows.map((row, rIdx) => {
      if (rIdx !== rowIdx) return row;
      const nextCells = [...row.cells];
      while (nextCells.length < columns.length) nextCells.push("");
      nextCells[colIdx] = value;
      return { ...row, cells: nextCells };
    });
    onUpdate({ ...table, rows: nextRows });
  };

  const addRow = (atIndex = rows.length) => {
    const newRow = createTableRow(columns.length);
    const nextRows = [
      ...rows.slice(0, atIndex),
      newRow,
      ...rows.slice(atIndex),
    ];
    onUpdate({ ...table, rows: nextRows });
    setRowMenu(null);
    return atIndex;
  };

  const addColumn = (atIndex = columns.length) => {
    const newCol = createTableColumn();
    const nextCols = [
      ...columns.slice(0, atIndex),
      newCol,
      ...columns.slice(atIndex),
    ];
    const nextRows = rows.map((row) => {
      const nextCells = [...row.cells];
      while (nextCells.length < columns.length) nextCells.push("");
      nextCells.splice(atIndex, 0, "");
      return { ...row, cells: nextCells };
    });
    onUpdate({ ...table, columns: nextCols, rows: nextRows });
    setColMenu(null);
  };

  const deleteRow = (rowIdx: number) => {
    if (rows.length <= 1) return;
    const removed = rows[rowIdx];
    const nextRows = rows.filter((_, idx) => idx !== rowIdx);
    const nextCellBgs = cellBgColors ? { ...cellBgColors } : undefined;
    if (nextCellBgs && removed) {
      for (const col of columns) {
        delete nextCellBgs[cellBgKey(removed.id, col.id)];
      }
    }
    onUpdate({
      ...table,
      rows: nextRows,
      ...(nextCellBgs && Object.keys(nextCellBgs).length > 0
        ? { cellBgColors: nextCellBgs }
        : { cellBgColors: undefined }),
    });
    setRowMenu(null);
  };

  const deleteColumn = (colIdx: number) => {
    if (columns.length <= 1) return;
    const removed = columns[colIdx];
    const nextCols = columns.filter((_, idx) => idx !== colIdx);
    const nextRows = rows.map((row) => ({
      ...row,
      cells: row.cells.filter((_, idx) => idx !== colIdx),
    }));
    const nextCellBgs = cellBgColors ? { ...cellBgColors } : undefined;
    if (nextCellBgs && removed) {
      for (const row of rows) {
        delete nextCellBgs[cellBgKey(row.id, removed.id)];
      }
    }
    onUpdate({
      ...table,
      columns: nextCols,
      rows: nextRows,
      ...(nextCellBgs && Object.keys(nextCellBgs).length > 0
        ? { cellBgColors: nextCellBgs }
        : { cellBgColors: undefined }),
    });
    setColMenu(null);
  };

  const moveRow = (rowIdx: number, delta: -1 | 1) => {
    const targetIdx = rowIdx + delta;
    if (targetIdx < 0 || targetIdx >= rows.length) return;
    const nextRows = [...rows];
    const [item] = nextRows.splice(rowIdx, 1);
    nextRows.splice(targetIdx, 0, item);
    onUpdate({ ...table, rows: nextRows });
    setRowMenu((prev) => (prev ? { ...prev, idx: targetIdx } : null));
  };

  const moveColumn = (colIdx: number, delta: -1 | 1) => {
    const targetIdx = colIdx + delta;
    if (targetIdx < 0 || targetIdx >= columns.length) return;
    const nextCols = [...columns];
    const [colItem] = nextCols.splice(colIdx, 1);
    nextCols.splice(targetIdx, 0, colItem);
    const nextRows = rows.map((row) => {
      const nextCells = [...row.cells];
      while (nextCells.length < columns.length) nextCells.push("");
      const [cellItem] = nextCells.splice(colIdx, 1);
      nextCells.splice(targetIdx, 0, cellItem);
      return { ...row, cells: nextCells };
    });
    onUpdate({ ...table, columns: nextCols, rows: nextRows });
    setColMenu((prev) => (prev ? { ...prev, idx: targetIdx } : null));
  };

  const setColumnProp = (
    colIdx: number,
    patch: Partial<{ align: TableCellAlign; bgColor: NotionColor }>
  ) => {
    const nextCols = columns.map((col, idx) => {
      if (idx !== colIdx) return col;
      const updated = { ...col };
      if ("align" in patch) {
        if (patch.align) updated.align = patch.align;
        else delete updated.align;
      }
      if ("bgColor" in patch) {
        if (patch.bgColor && patch.bgColor !== "default") {
          updated.bgColor = patch.bgColor;
        } else {
          delete updated.bgColor;
        }
      }
      return updated;
    });
    onUpdate({ ...table, columns: nextCols });
  };

  const setRowBgColor = (rowIdx: number, color: NotionColor) => {
    const nextRows = rows.map((row, idx) => {
      if (idx !== rowIdx) return row;
      const updated = { ...row };
      if (color && color !== "default") updated.bgColor = color;
      else delete updated.bgColor;
      return updated;
    });
    onUpdate({ ...table, rows: nextRows });
  };

  const setCellBgColor = (rowId: string, colId: string, color: NotionColor) => {
    const key = cellBgKey(rowId, colId);
    const next = { ...(cellBgColors ?? {}) };
    if (color && color !== "default") next[key] = color;
    else delete next[key];
    onUpdate({
      ...table,
      cellBgColors: Object.keys(next).length > 0 ? next : undefined,
    });
  };

  const sortRowsByColumn = (colIdx: number, direction: "asc" | "desc") => {
    const pinned = headerRow && rows.length > 1 ? [rows[0]] : [];
    const sortable = headerRow && rows.length > 1 ? [...rows.slice(1)] : [...rows];
    sortable.sort((a, b) => {
      const aVal = (a.cells[colIdx] ?? "").trim();
      const bVal = (b.cells[colIdx] ?? "").trim();
      if (!aVal && !bVal) return 0;
      if (!aVal) return 1;
      if (!bVal) return -1;
      const cmp = aVal.localeCompare(bVal, undefined, {
        numeric: true,
        sensitivity: "base",
      });
      return direction === "asc" ? cmp : -cmp;
    });
    onUpdate({ ...table, rows: [...pinned, ...sortable] });
    setColMenu(null);
    setSortOpen(false);
  };

  const openAnchoredMenu = (
    triggerEl: HTMLElement,
    menuWidth: number,
    estimatedHeight: number,
    placement: "below" | "right"
  ) => {
    const rect = triggerEl.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const pad = 12;
    const rawLeft =
      placement === "below"
        ? rect.left + rect.width / 2 - menuWidth / 2
        : rect.right + 6;
    const rawTop = placement === "below" ? rect.bottom + 6 : rect.top;
    return {
      left: Math.max(pad, Math.min(rawLeft, vw - menuWidth - pad)),
      top: Math.max(pad, Math.min(rawTop, vh - estimatedHeight - pad)),
    };
  };

  const handleToggleFullscreen = async () => {
    if (isFullPage) {
      setIsFullPage(false);
      return;
    }
    const el = rootRef.current;
    if (!el) return;
    try {
      if (document.fullscreenElement === el) {
        await document.exitFullscreen();
      } else if (typeof el.requestFullscreen === "function") {
        await el.requestFullscreen();
      } else {
        setIsFullPage(true);
      }
    } catch {
      setIsFullPage(true);
    }
  };

  const handleCellKeyDown = (
    rowIdx: number,
    colIdx: number,
    e: KeyboardEvent<HTMLTextAreaElement>
  ) => {
    if (e.key === "Tab") {
      e.preventDefault();
      if (e.shiftKey) {
        if (colIdx > 0) {
          focusCell(rowIdx, colIdx - 1);
        } else if (rowIdx > 0) {
          focusCell(rowIdx - 1, columns.length - 1);
        }
      } else {
        if (colIdx + 1 < columns.length) {
          focusCell(rowIdx, colIdx + 1);
        } else if (rowIdx + 1 < rows.length) {
          focusCell(rowIdx + 1, 0);
        } else {
          const newIdx = addRow(rows.length);
          requestAnimationFrame(() => focusCell(newIdx, 0));
        }
      }
      return;
    }

    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      if (rowIdx + 1 < rows.length) {
        focusCell(rowIdx + 1, colIdx);
      } else {
        const newIdx = addRow(rows.length);
        requestAnimationFrame(() => focusCell(newIdx, colIdx));
      }
      return;
    }

    if (
      e.key === "ArrowUp" &&
      e.currentTarget.selectionStart === 0 &&
      e.currentTarget.selectionEnd === 0 &&
      rowIdx > 0
    ) {
      e.preventDefault();
      focusCell(rowIdx - 1, colIdx);
      return;
    }

    if (
      e.key === "ArrowDown" &&
      e.currentTarget.selectionStart === e.currentTarget.value.length &&
      e.currentTarget.selectionEnd === e.currentTarget.value.length &&
      rowIdx + 1 < rows.length
    ) {
      e.preventDefault();
      focusCell(rowIdx + 1, colIdx);
    }
  };

  const handleCellPaste = (
    startRowIdx: number,
    startColIdx: number,
    e: ClipboardEvent<HTMLTextAreaElement>
  ) => {
    const raw = e.clipboardData.getData("text/plain");
    if (!raw || (!raw.includes("\t") && !raw.includes("\n"))) return;
    const matrix = raw
      .replace(/\r\n/g, "\n")
      .replace(/\r/g, "\n")
      .split("\n")
      .filter((line, idx, arr) => idx < arr.length - 1 || line.length > 0)
      .map((line) => line.split("\t"));
    if (matrix.length <= 1 && (matrix[0]?.length ?? 0) <= 1) return;

    e.preventDefault();
    const maxPasteCols = Math.max(...matrix.map((r) => r.length));
    const neededCols = startColIdx + maxPasteCols;
    const neededRows = startRowIdx + matrix.length;

    const nextCols = [...columns];
    while (nextCols.length < neededCols) {
      nextCols.push(createTableColumn());
    }

    const nextRows = rows.map((r) => {
      const cells = [...r.cells];
      while (cells.length < nextCols.length) cells.push("");
      return { ...r, cells };
    });
    while (nextRows.length < neededRows) {
      nextRows.push(createTableRow(nextCols.length));
    }

    for (let r = 0; r < matrix.length; r++) {
      for (let c = 0; c < matrix[r].length; c++) {
        nextRows[startRowIdx + r].cells[startColIdx + c] = matrix[r][c];
      }
    }

    onUpdate({ ...table, columns: nextCols, rows: nextRows });
  };

  const resolvedBorderColor = borderColorVar(borderColor);
  const showOuterBorder = borderStyle !== "none";
  const showRowBorder =
    borderStyle === "all" || borderStyle === "horizontal";
  const showColBorder = borderStyle === "all";

  const activeRow = focusedCell ? rows[focusedCell.rowIdx] : undefined;
  const activeCol = focusedCell ? columns[focusedCell.colIdx] : undefined;
  const activeCellBg =
    activeRow && activeCol
      ? cellBgColors?.[cellBgKey(activeRow.id, activeCol.id)]
      : undefined;

  const isExpanded = isFullscreen || isFullPage;

  return (
    <div
      ref={rootRef}
      data-table-block="true"
      className={`group/table relative ${
        isExpanded
          ? "fixed inset-0 z-50 overflow-auto bg-canvas p-6 sm:p-10"
          : fullWidth
            ? "w-full"
            : ""
      }`}
    >
      {/* Top Toolbar: appears on hover or focus */}
      <div
        className={`mb-1.5 flex flex-wrap items-center justify-between gap-2 transition-opacity ${
          isExpanded
            ? "opacity-100"
            : "opacity-90 sm:opacity-0 sm:group-focus-within/table:opacity-100 sm:group-hover/table:opacity-100"
        }`}
      >
        <div className="flex flex-wrap items-center gap-1">
          <div className="relative" ref={stylePopoverRef}>
            <button
              type="button"
              aria-expanded={styleOpen}
              onClick={() => setStyleOpen((prev) => !prev)}
              className="inline-flex h-7 items-center gap-1.5 rounded-md border border-border bg-surface px-2.5 text-xs font-medium text-foreground shadow-2xs transition-colors hover:bg-secondary focus-visible:outline-2 focus-visible:outline-primary"
            >
              <Icon name="table" className="size-3.5 text-muted" />
              <span>Table options</span>
            </button>

            {styleOpen && (
              <div
                role="dialog"
                aria-label="Table options"
                className="absolute start-0 top-full z-30 mt-1 w-72 space-y-3 rounded-xl border border-border bg-canvas p-3 text-xs shadow-xl"
              >
                {/* Header & layout toggles */}
                <div className="space-y-1.5">
                  <p className="text-[11px] font-semibold tracking-wider text-muted uppercase">
                    Headers &amp; Layout
                  </p>
                  <label className="flex cursor-pointer items-center justify-between py-0.5 text-foreground">
                    <span>Header row</span>
                    <input
                      type="checkbox"
                      checked={headerRow}
                      onChange={(e) =>
                        onUpdate({
                          ...table,
                          headerRow: e.currentTarget.checked,
                        })
                      }
                      className="size-4 rounded border-border accent-primary"
                    />
                  </label>
                  <label className="flex cursor-pointer items-center justify-between py-0.5 text-foreground">
                    <span>Header column</span>
                    <input
                      type="checkbox"
                      checked={headerColumn}
                      onChange={(e) =>
                        onUpdate({
                          ...table,
                          headerColumn: e.currentTarget.checked,
                        })
                      }
                      className="size-4 rounded border-border accent-primary"
                    />
                  </label>
                  <label className="flex cursor-pointer items-center justify-between py-0.5 text-foreground">
                    <span>Striped rows</span>
                    <input
                      type="checkbox"
                      checked={stripedRows}
                      onChange={(e) =>
                        onUpdate({
                          ...table,
                          stripedRows: e.currentTarget.checked,
                        })
                      }
                      className="size-4 rounded border-border accent-primary"
                    />
                  </label>
                  <label className="flex cursor-pointer items-center justify-between py-0.5 text-foreground">
                    <span>Full width</span>
                    <input
                      type="checkbox"
                      checked={fullWidth}
                      onChange={(e) =>
                        onUpdate({
                          ...table,
                          fullWidth: e.currentTarget.checked,
                        })
                      }
                      className="size-4 rounded border-border accent-primary"
                    />
                  </label>
                </div>

                {/* Border style */}
                <div className="space-y-1.5 border-t border-border pt-2.5">
                  <p className="text-[11px] font-semibold tracking-wider text-muted uppercase">
                    Borders
                  </p>
                  <div className="grid grid-cols-2 gap-1">
                    {TABLE_BORDER_STYLES.map((b) => (
                      <button
                        key={b.id}
                        type="button"
                        aria-pressed={borderStyle === b.id}
                        onClick={() =>
                          onUpdate({
                            ...table,
                            borderStyle: b.id as TableBorderStyle,
                          })
                        }
                        className={`h-7 rounded-md border px-2 text-xs font-medium transition-colors ${
                          borderStyle === b.id
                            ? "border-primary bg-primary/10 text-primary"
                            : "border-border bg-surface text-foreground hover:bg-secondary"
                        }`}
                      >
                        {b.label}
                      </button>
                    ))}
                  </div>
                  {borderStyle !== "none" && (
                    <div className="flex flex-wrap items-center gap-1 pt-1">
                      {TABLE_COLORS.map((c) => (
                        <button
                          key={c.id}
                          type="button"
                          title={`Border: ${c.label}`}
                          aria-label={`Border color ${c.label}`}
                          onClick={() =>
                            onUpdate({ ...table, borderColor: c.id })
                          }
                          style={{
                            backgroundColor:
                              c.id === "default"
                                ? "var(--border)"
                                : `var(--notion-${c.id})`,
                          }}
                          className={`size-5 rounded-full border transition-transform hover:scale-110 ${
                            borderColor === c.id
                              ? "border-foreground ring-2 ring-primary ring-offset-1 ring-offset-canvas"
                              : "border-border"
                          }`}
                        />
                      ))}
                    </div>
                  )}
                </div>

                {/* Spacing */}
                <div className="space-y-1.5 border-t border-border pt-2.5">
                  <p className="text-[11px] font-semibold tracking-wider text-muted uppercase">
                    Cell spacing
                  </p>
                  <div className="grid grid-cols-3 gap-1 rounded-lg border border-border bg-surface p-0.5">
                    {TABLE_SPACINGS.map((sp) => (
                      <button
                        key={sp.id}
                        type="button"
                        aria-pressed={spacing === sp.id}
                        onClick={() => onUpdate({ ...table, spacing: sp.id })}
                        className={`h-7 rounded-md text-xs font-medium transition-colors ${
                          spacing === sp.id
                            ? "bg-canvas text-foreground shadow-2xs"
                            : "text-muted hover:text-foreground"
                        }`}
                      >
                        {sp.label}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Table-wide alignment */}
                <div className="space-y-1.5 border-t border-border pt-2.5">
                  <p className="text-[11px] font-semibold tracking-wider text-muted uppercase">
                    Align all columns
                  </p>
                  <div className="grid grid-cols-3 gap-1 rounded-lg border border-border bg-surface p-0.5">
                    {TABLE_ALIGNS.map((al) => (
                      <button
                        key={al.id}
                        type="button"
                        onClick={() =>
                          onUpdate({
                            ...table,
                            columns: columns.map((c) => ({
                              ...c,
                              align: al.id,
                            })),
                          })
                        }
                        className="h-7 rounded-md text-xs font-medium text-muted transition-colors hover:bg-canvas hover:text-foreground"
                      >
                        {al.label}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            )}
          </div>

          <div className="relative" ref={sortPopoverRef}>
            <button
              type="button"
              aria-expanded={sortOpen}
              onClick={() => setSortOpen((prev) => !prev)}
              className="inline-flex h-7 items-center gap-1.5 rounded-md border border-border bg-surface px-2.5 text-xs font-medium text-foreground shadow-2xs transition-colors hover:bg-secondary focus-visible:outline-2 focus-visible:outline-primary"
            >
              <Icon name="sort" className="size-3.5 text-muted" />
              <span>Sort</span>
            </button>

            {sortOpen && (
              <div
                role="dialog"
                aria-label="Sort table rows"
                className="absolute start-0 top-full z-30 mt-1 w-64 space-y-1.5 rounded-xl border border-border bg-canvas p-2.5 text-xs shadow-xl"
              >
                <p className="px-1 text-[11px] font-semibold tracking-wider text-muted uppercase">
                  Sort by column
                </p>
                <div className="max-h-56 space-y-1 overflow-y-auto">
                  {columns.map((col, idx) => {
                    const colLabel =
                      (headerRow ? rows[0]?.cells[idx]?.trim() : "") ||
                      `Column ${idx + 1}`;
                    return (
                      <div
                        key={col.id}
                        className="flex items-center justify-between gap-2 rounded-md px-1.5 py-1 hover:bg-surface"
                      >
                        <span className="min-w-0 truncate font-medium text-foreground">
                          {colLabel}
                        </span>
                        <div className="flex shrink-0 items-center gap-1">
                          <button
                            type="button"
                            onClick={() => sortRowsByColumn(idx, "asc")}
                            className="rounded border border-border bg-surface px-1.5 py-0.5 text-[11px] font-medium text-foreground hover:bg-secondary"
                          >
                            A→Z
                          </button>
                          <button
                            type="button"
                            onClick={() => sortRowsByColumn(idx, "desc")}
                            className="rounded border border-border bg-surface px-1.5 py-0.5 text-[11px] font-medium text-foreground hover:bg-secondary"
                          >
                            Z→A
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>

          {focusedCell && activeCol && activeRow && (
            <>
              {/* Quick align for focused column */}
              <div className="inline-flex h-7 items-center rounded-md border border-border bg-surface p-0.5">
                {TABLE_ALIGNS.map((al) => (
                  <button
                    key={al.id}
                    type="button"
                    aria-pressed={(activeCol.align ?? "left") === al.id}
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() =>
                      setColumnProp(focusedCell.colIdx, { align: al.id })
                    }
                    className={`h-6 rounded px-1.5 text-[11px] font-medium transition-colors ${
                      (activeCol.align ?? "left") === al.id
                        ? "bg-canvas text-foreground shadow-2xs"
                        : "text-muted hover:text-foreground"
                    }`}
                  >
                    {al.label}
                  </button>
                ))}
              </div>

              {/* Quick cell background swatch */}
              <div className="inline-flex h-7 items-center gap-1 rounded-md border border-border bg-surface px-2">
                <span className="text-[11px] text-muted">Cell:</span>
                {TABLE_COLORS.slice(0, 6).map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    title={`Cell background: ${c.label}`}
                    aria-label={`Cell background ${c.label}`}
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() =>
                      setCellBgColor(activeRow.id, activeCol.id, c.id)
                    }
                    style={{ backgroundColor: c.swatchVar }}
                    className={`size-4 rounded-full border transition-transform hover:scale-110 ${
                      (activeCellBg ?? "default") === c.id
                        ? "border-foreground ring-1 ring-primary"
                        : "border-border"
                    }`}
                  />
                ))}
              </div>
            </>
          )}
        </div>

        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => addRow()}
            className="inline-flex h-7 items-center gap-1 rounded-md border border-border bg-surface px-2 text-xs font-medium text-muted transition-colors hover:bg-secondary hover:text-foreground"
          >
            <Icon name="plus" className="size-3" />
            <span>Row</span>
          </button>
          <button
            type="button"
            onClick={() => addColumn()}
            className="inline-flex h-7 items-center gap-1 rounded-md border border-border bg-surface px-2 text-xs font-medium text-muted transition-colors hover:bg-secondary hover:text-foreground"
          >
            <Icon name="plus" className="size-3" />
            <span>Col</span>
          </button>
          {!isExpanded && (
            <button
              type="button"
              aria-label={
                fullWidth
                  ? "Switch table to default width"
                  : "Expand table to full width"
              }
              aria-pressed={fullWidth}
              title={fullWidth ? "Default width" : "Full width"}
              onClick={() => onUpdate({ ...table, fullWidth: !fullWidth })}
              className={`inline-flex h-7 items-center gap-1 rounded-md border border-border px-2 text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-primary ${
                fullWidth
                  ? "bg-secondary text-foreground"
                  : "bg-surface text-muted hover:bg-secondary hover:text-foreground"
              }`}
            >
              <Icon name="full-width" className="size-3.5" />
              <span className="hidden md:inline">Full width</span>
            </button>
          )}
          <button
            type="button"
            aria-label={isExpanded ? "Exit full screen" : "Full screen"}
            aria-pressed={isExpanded}
            title={isExpanded ? "Exit full screen (Esc)" : "Full screen"}
            onClick={() => void handleToggleFullscreen()}
            className={`inline-flex h-7 items-center gap-1 rounded-md border border-border px-2 text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-primary ${
              isExpanded
                ? "bg-secondary text-foreground"
                : "bg-surface text-muted hover:bg-secondary hover:text-foreground"
            }`}
          >
            <Icon
              name={isExpanded ? "minimize" : "maximize"}
              className="size-3.5"
            />
            <span className="hidden md:inline">
              {isExpanded ? "Exit" : "Full screen"}
            </span>
          </button>
        </div>
      </div>

      {/* Grid Container */}
      <div className="relative overflow-x-auto pb-2">
        <div className="inline-block min-w-full align-top">
          <table
            className="w-full border-collapse"
            style={
              {
                border: showOuterBorder
                  ? `1px solid ${resolvedBorderColor}`
                  : "none",
              } as CSSProperties
            }
          >
            <tbody>
              {rows.map((row, rowIdx) => {
                const isHeaderRow = headerRow && rowIdx === 0;
                const isStriped =
                  stripedRows && !isHeaderRow && rowIdx % 2 === 1;

                return (
                  <tr key={row.id} className="group/row relative">
                    {columns.map((col, colIdx) => {
                      const isHeaderCol = headerColumn && colIdx === 0;
                      const isHeader = isHeaderRow || isHeaderCol;
                      const align = col.align ?? "left";
                      const cellOverride =
                        cellBgColors?.[cellBgKey(row.id, col.id)];
                      const bgColor =
                        cellOverride ??
                        row.bgColor ??
                        col.bgColor ??
                        undefined;
                      const resolvedBg =
                        colorBgVar(bgColor) ??
                        (isHeader
                          ? "var(--surface)"
                          : isStriped
                            ? "color-mix(in srgb, var(--surface) 60%, transparent)"
                            : undefined);

                      const cellVal = row.cells[colIdx] ?? "";
                      const isFirstRow = rowIdx === 0;
                      const isFirstCol = colIdx === 0;

                      return (
                        <td
                          key={col.id}
                          style={{
                            backgroundColor: resolvedBg,
                            borderTop:
                              showRowBorder && rowIdx > 0
                                ? `1px solid ${resolvedBorderColor}`
                                : undefined,
                            borderLeft:
                              showColBorder && colIdx > 0
                                ? `1px solid ${resolvedBorderColor}`
                                : undefined,
                            minWidth: col.width ? `${col.width}px` : "7rem",
                          }}
                          className="relative p-0 align-top transition-colors"
                        >
                          {/* Column handle on top of row 0 */}
                          {isFirstRow && (
                            <div className="pointer-events-none absolute inset-x-0 -top-2 z-20 flex justify-center">
                              <button
                                type="button"
                                aria-label={`Column ${colIdx + 1} options`}
                                onClick={(e) => {
                                  if (colMenu?.idx === colIdx) {
                                    setColMenu(null);
                                    return;
                                  }
                                  const pos = openAnchoredMenu(
                                    e.currentTarget,
                                    224,
                                    320,
                                    "below"
                                  );
                                  setRowMenu(null);
                                  setColMenu({ idx: colIdx, ...pos });
                                }}
                                className="pointer-events-auto inline-flex h-4 w-7 items-center justify-center rounded border border-border bg-canvas text-[10px] text-muted opacity-0 shadow-2xs transition-opacity group-hover/table:opacity-100 hover:bg-secondary hover:text-foreground focus-visible:opacity-100 focus-visible:outline-2 focus-visible:outline-primary"
                              >
                                •••
                              </button>
                            </div>
                          )}

                          {/* Row handle on left of col 0 */}
                          {isFirstCol && (
                            <div className="pointer-events-none absolute -start-2.5 inset-y-0 z-20 flex items-center">
                              <button
                                type="button"
                                aria-label={`Row ${rowIdx + 1} options`}
                                onClick={(e) => {
                                  if (rowMenu?.idx === rowIdx) {
                                    setRowMenu(null);
                                    return;
                                  }
                                  const pos = openAnchoredMenu(
                                    e.currentTarget,
                                    208,
                                    260,
                                    "right"
                                  );
                                  setColMenu(null);
                                  setRowMenu({ idx: rowIdx, ...pos });
                                }}
                                className="pointer-events-auto inline-flex h-6 w-4 items-center justify-center rounded border border-border bg-canvas text-[10px] text-muted opacity-0 shadow-2xs transition-opacity group-hover/row:opacity-100 hover:bg-secondary hover:text-foreground focus-visible:opacity-100 focus-visible:outline-2 focus-visible:outline-primary"
                              >
                                ⋮
                              </button>
                            </div>
                          )}

                          <textarea
                            ref={(el) => setCellRef(row.id, col.id, el)}
                            rows={1}
                            aria-label={`Row ${rowIdx + 1}, Column ${colIdx + 1}`}
                            value={cellVal}
                            onFocus={() => setFocusedCell({ rowIdx, colIdx })}
                            onChange={(e) => {
                              updateCell(rowIdx, colIdx, e.target.value);
                              autoResizeTextarea(e.currentTarget);
                            }}
                            onKeyDown={(e) =>
                              handleCellKeyDown(rowIdx, colIdx, e)
                            }
                            onPaste={(e) =>
                              handleCellPaste(rowIdx, colIdx, e)
                            }
                            placeholder={isHeader ? "Header" : ""}
                            className={`block w-full resize-none overflow-hidden bg-transparent text-foreground placeholder:text-muted/40 focus:outline-2 focus:-outline-offset-2 focus:outline-primary ${
                              SPACING_CLASSES[spacing]
                            } ${ALIGN_CLASSES[align]} ${
                              isHeader ? "font-semibold" : "font-normal"
                            }`}
                          />
                        </td>
                      );
                    })}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Fixed-position Column Menu (never clipped by overflow-x-auto) */}
      {colMenu && columns[colMenu.idx] && (
        <div
          ref={colMenuRef}
          role="dialog"
          aria-label={`Column ${colMenu.idx + 1} menu`}
          style={{ top: colMenu.top, left: colMenu.left }}
          className="fixed z-[60] max-h-[75vh] w-56 space-y-2 overflow-y-auto rounded-xl border border-border bg-canvas p-2.5 text-xs shadow-xl"
        >
          <div>
            <p className="mb-1 text-[11px] font-semibold text-muted">
              Alignment
            </p>
            <div className="grid grid-cols-3 gap-1 rounded-md border border-border bg-surface p-0.5">
              {TABLE_ALIGNS.map((al) => {
                const colAlign = columns[colMenu.idx]?.align ?? "left";
                return (
                  <button
                    key={al.id}
                    type="button"
                    aria-pressed={colAlign === al.id}
                    onClick={() =>
                      setColumnProp(colMenu.idx, { align: al.id })
                    }
                    className={`h-6 rounded text-[11px] font-medium ${
                      colAlign === al.id
                        ? "bg-canvas text-foreground shadow-2xs"
                        : "text-muted hover:text-foreground"
                    }`}
                  >
                    {al.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="border-t border-border pt-2">
            <p className="mb-1.5 text-[11px] font-semibold text-muted">
              Column background
            </p>
            <div className="flex flex-wrap gap-1.5">
              {TABLE_COLORS.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  title={c.label}
                  aria-label={`Column background ${c.label}`}
                  onClick={() =>
                    setColumnProp(colMenu.idx, { bgColor: c.id })
                  }
                  style={{ backgroundColor: c.swatchVar }}
                  className={`size-5 rounded-full border transition-transform hover:scale-110 ${
                    (columns[colMenu.idx]?.bgColor ?? "default") === c.id
                      ? "border-foreground ring-2 ring-primary ring-offset-1 ring-offset-canvas"
                      : "border-border"
                  }`}
                />
              ))}
            </div>
          </div>

          <div className="flex flex-col border-t border-border pt-1.5">
            <button
              type="button"
              onClick={() => sortRowsByColumn(colMenu.idx, "asc")}
              className="rounded px-2 py-1 text-start text-foreground hover:bg-secondary"
            >
              Sort A → Z
            </button>
            <button
              type="button"
              onClick={() => sortRowsByColumn(colMenu.idx, "desc")}
              className="rounded px-2 py-1 text-start text-foreground hover:bg-secondary"
            >
              Sort Z → A
            </button>
            <button
              type="button"
              onClick={() => addColumn(colMenu.idx)}
              className="rounded px-2 py-1 text-start text-foreground hover:bg-secondary"
            >
              Insert left
            </button>
            <button
              type="button"
              onClick={() => addColumn(colMenu.idx + 1)}
              className="rounded px-2 py-1 text-start text-foreground hover:bg-secondary"
            >
              Insert right
            </button>
            {colMenu.idx > 0 && (
              <button
                type="button"
                onClick={() => moveColumn(colMenu.idx, -1)}
                className="rounded px-2 py-1 text-start text-foreground hover:bg-secondary"
              >
                Move left
              </button>
            )}
            {colMenu.idx + 1 < columns.length && (
              <button
                type="button"
                onClick={() => moveColumn(colMenu.idx, 1)}
                className="rounded px-2 py-1 text-start text-foreground hover:bg-secondary"
              >
                Move right
              </button>
            )}
            {columns.length > 1 && (
              <button
                type="button"
                onClick={() => deleteColumn(colMenu.idx)}
                className="rounded px-2 py-1 text-start text-danger hover:bg-secondary"
              >
                Delete column
              </button>
            )}
          </div>
        </div>
      )}

      {/* Fixed-position Row Menu (never clipped by overflow-x-auto) */}
      {rowMenu && rows[rowMenu.idx] && (
        <div
          ref={rowMenuRef}
          role="dialog"
          aria-label={`Row ${rowMenu.idx + 1} menu`}
          style={{ top: rowMenu.top, left: rowMenu.left }}
          className="fixed z-[60] max-h-[75vh] w-52 space-y-2 overflow-y-auto rounded-xl border border-border bg-canvas p-2.5 text-xs shadow-xl"
        >
          <div>
            <p className="mb-1.5 text-[11px] font-semibold text-muted">
              Row background
            </p>
            <div className="flex flex-wrap gap-1.5">
              {TABLE_COLORS.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  title={c.label}
                  aria-label={`Row background ${c.label}`}
                  onClick={() => setRowBgColor(rowMenu.idx, c.id)}
                  style={{ backgroundColor: c.swatchVar }}
                  className={`size-5 rounded-full border transition-transform hover:scale-110 ${
                    (rows[rowMenu.idx]?.bgColor ?? "default") === c.id
                      ? "border-foreground ring-2 ring-primary ring-offset-1 ring-offset-canvas"
                      : "border-border"
                  }`}
                />
              ))}
            </div>
          </div>

          <div className="flex flex-col border-t border-border pt-1.5">
            <button
              type="button"
              onClick={() => addRow(rowMenu.idx)}
              className="rounded px-2 py-1 text-start text-foreground hover:bg-secondary"
            >
              Insert above
            </button>
            <button
              type="button"
              onClick={() => addRow(rowMenu.idx + 1)}
              className="rounded px-2 py-1 text-start text-foreground hover:bg-secondary"
            >
              Insert below
            </button>
            {rowMenu.idx > 0 && (
              <button
                type="button"
                onClick={() => moveRow(rowMenu.idx, -1)}
                className="rounded px-2 py-1 text-start text-foreground hover:bg-secondary"
              >
                Move up
              </button>
            )}
            {rowMenu.idx + 1 < rows.length && (
              <button
                type="button"
                onClick={() => moveRow(rowMenu.idx, 1)}
                className="rounded px-2 py-1 text-start text-foreground hover:bg-secondary"
              >
                Move down
              </button>
            )}
            {rows.length > 1 && (
              <button
                type="button"
                onClick={() => deleteRow(rowMenu.idx)}
                className="rounded px-2 py-1 text-start text-danger hover:bg-secondary"
              >
                Delete row
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
