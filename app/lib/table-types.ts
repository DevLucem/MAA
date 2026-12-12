import type { NotionColor } from "./database-types";

export type TableBorderStyle = "all" | "horizontal" | "minimal" | "none";
export type TableCellAlign = "left" | "center" | "right";
export type TableSpacing = "compact" | "normal" | "comfortable";

export interface TableColumnConfig {
  id: string;
  align?: TableCellAlign;
  bgColor?: NotionColor;
  width?: number;
}

export interface TableRowConfig {
  id: string;
  cells: string[];
  bgColor?: NotionColor;
}

export interface TableData {
  columns: TableColumnConfig[];
  rows: TableRowConfig[];
  headerRow?: boolean;
  headerColumn?: boolean;
  borderStyle?: TableBorderStyle;
  borderColor?: NotionColor;
  spacing?: TableSpacing;
  stripedRows?: boolean;
  fullWidth?: boolean;
  cellBgColors?: Record<string, NotionColor>;
}

export const TABLE_BORDER_STYLES: readonly {
  id: TableBorderStyle;
  label: string;
}[] = [
  { id: "all", label: "All borders" },
  { id: "horizontal", label: "Horizontal" },
  { id: "minimal", label: "Outer only" },
  { id: "none", label: "None" },
];

export const TABLE_SPACINGS: readonly {
  id: TableSpacing;
  label: string;
}[] = [
  { id: "compact", label: "Compact" },
  { id: "normal", label: "Normal" },
  { id: "comfortable", label: "Comfortable" },
];

export const TABLE_ALIGNS: readonly {
  id: TableCellAlign;
  label: string;
}[] = [
  { id: "left", label: "Left" },
  { id: "center", label: "Center" },
  { id: "right", label: "Right" },
];

export const TABLE_COLORS: readonly {
  id: NotionColor;
  label: string;
  swatchVar: string;
}[] = [
  { id: "default", label: "None", swatchVar: "var(--canvas)" },
  { id: "gray", label: "Gray", swatchVar: "var(--notion-gray-bg)" },
  { id: "brown", label: "Brown", swatchVar: "var(--notion-brown-bg)" },
  { id: "orange", label: "Orange", swatchVar: "var(--notion-orange-bg)" },
  { id: "yellow", label: "Yellow", swatchVar: "var(--notion-yellow-bg)" },
  { id: "green", label: "Green", swatchVar: "var(--notion-green-bg)" },
  { id: "blue", label: "Blue", swatchVar: "var(--notion-blue-bg)" },
  { id: "purple", label: "Purple", swatchVar: "var(--notion-purple-bg)" },
  { id: "pink", label: "Pink", swatchVar: "var(--notion-pink-bg)" },
  { id: "red", label: "Red", swatchVar: "var(--notion-red-bg)" },
];

const VALID_COLORS = new Set<NotionColor>(TABLE_COLORS.map((c) => c.id));

function makeTablePartId(prefix: string): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return `${prefix}_${crypto.randomUUID().slice(0, 8)}`;
  }
  return `${prefix}_${Math.random().toString(36).slice(2, 10)}`;
}

export function createTableColumn(
  partial: Partial<TableColumnConfig> = {}
): TableColumnConfig {
  return {
    id: partial.id || makeTablePartId("tcol"),
    ...(partial.align ? { align: partial.align } : {}),
    ...(partial.bgColor && partial.bgColor !== "default"
      ? { bgColor: partial.bgColor }
      : {}),
    ...(typeof partial.width === "number" && Number.isFinite(partial.width)
      ? { width: Math.max(80, Math.min(800, Math.round(partial.width))) }
      : {}),
  };
}

export function createTableRow(
  colCount: number,
  partial: Partial<TableRowConfig> = {}
): TableRowConfig {
  const cells = Array.from({ length: Math.max(1, colCount) }, (_, idx) =>
    typeof partial.cells?.[idx] === "string" ? partial.cells[idx] : ""
  );
  return {
    id: partial.id || makeTablePartId("trow"),
    cells,
    ...(partial.bgColor && partial.bgColor !== "default"
      ? { bgColor: partial.bgColor }
      : {}),
  };
}

/** Creates a default 3x3 simple grid table with a header row. */
export function createDefaultTableData(rowCount = 3, colCount = 3): TableData {
  const cols = Array.from({ length: Math.max(1, colCount) }, () =>
    createTableColumn()
  );
  const rows = Array.from({ length: Math.max(1, rowCount) }, () =>
    createTableRow(cols.length)
  );
  return {
    columns: cols,
    rows,
    headerRow: true,
    headerColumn: false,
    borderStyle: "all",
    borderColor: "default",
    spacing: "normal",
    stripedRows: false,
    fullWidth: false,
  };
}

function normalizeColor(raw: unknown): NotionColor | undefined {
  if (typeof raw !== "string") return undefined;
  return VALID_COLORS.has(raw as NotionColor)
    ? (raw as NotionColor)
    : undefined;
}

export function normalizeTableData(raw: unknown): TableData {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return createDefaultTableData();
  }
  const obj = raw as Record<string, unknown>;

  const rawCols = Array.isArray(obj.columns) ? obj.columns : [];
  const columns: TableColumnConfig[] = rawCols
    .filter((c): c is Record<string, unknown> => Boolean(c && typeof c === "object"))
    .map((c) => {
      const align =
        c.align === "left" || c.align === "center" || c.align === "right"
          ? c.align
          : undefined;
      const bgColor = normalizeColor(c.bgColor);
      return createTableColumn({
        id: typeof c.id === "string" && c.id.trim() ? c.id.trim() : undefined,
        align,
        bgColor,
        width: typeof c.width === "number" ? c.width : undefined,
      });
    });

  if (columns.length === 0) {
    columns.push(createTableColumn(), createTableColumn(), createTableColumn());
  }

  const rawRows = Array.isArray(obj.rows) ? obj.rows : [];
  const rows: TableRowConfig[] = rawRows
    .filter((r): r is Record<string, unknown> => Boolean(r && typeof r === "object"))
    .map((r) => {
      const cells = Array.isArray(r.cells)
        ? r.cells.map((cell) => (typeof cell === "string" ? cell : String(cell ?? "")))
        : [];
      return createTableRow(columns.length, {
        id: typeof r.id === "string" && r.id.trim() ? r.id.trim() : undefined,
        cells,
        bgColor: normalizeColor(r.bgColor),
      });
    });

  if (rows.length === 0) {
    rows.push(createTableRow(columns.length), createTableRow(columns.length));
  }

  const borderStyle: TableBorderStyle =
    obj.borderStyle === "all" ||
    obj.borderStyle === "horizontal" ||
    obj.borderStyle === "minimal" ||
    obj.borderStyle === "none"
      ? obj.borderStyle
      : "all";

  const spacing: TableSpacing =
    obj.spacing === "compact" ||
    obj.spacing === "normal" ||
    obj.spacing === "comfortable"
      ? obj.spacing
      : "normal";

  const borderColor = normalizeColor(obj.borderColor) ?? "default";

  let cellBgColors: Record<string, NotionColor> | undefined;
  if (
    obj.cellBgColors &&
    typeof obj.cellBgColors === "object" &&
    !Array.isArray(obj.cellBgColors)
  ) {
    const validEntries: [string, NotionColor][] = [];
    for (const [k, v] of Object.entries(
      obj.cellBgColors as Record<string, unknown>
    )) {
      const c = normalizeColor(v);
      if (c && c !== "default") {
        validEntries.push([k, c]);
      }
    }
    if (validEntries.length > 0) {
      cellBgColors = Object.fromEntries(validEntries);
    }
  }

  return {
    columns,
    rows,
    headerRow: obj.headerRow === false ? false : true,
    headerColumn: obj.headerColumn === true,
    borderStyle,
    borderColor,
    spacing,
    stripedRows: obj.stripedRows === true,
    fullWidth: obj.fullWidth === true,
    ...(cellBgColors ? { cellBgColors } : {}),
  };
}

export function cloneTableData(data: TableData): TableData {
  return {
    ...data,
    columns: data.columns.map((c) => ({ ...c })),
    rows: data.rows.map((r) => ({ ...r, cells: [...r.cells] })),
    ...(data.cellBgColors ? { cellBgColors: { ...data.cellBgColors } } : {}),
  };
}
