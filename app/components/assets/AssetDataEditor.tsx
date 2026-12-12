"use client";

import { useState } from "react";
import { Icon } from "../../assets/icons";
import {
  type AssetDataRecord,
  formatAssetDataValue,
  isLocationObject,
} from "../../lib/assets-utils";

export type DataFieldType = "text" | "number" | "map" | "boolean" | "json";

export interface DataDraftRow {
  id: string;
  key: string;
  type: DataFieldType;
  textValue: string;
  latValue: string;
  longValue: string;
  boolValue: boolean;
}

let draftSeq = 0;
function nextDraftId(): string {
  draftSeq += 1;
  return `draft-${draftSeq}`;
}

export function dataRecordToDraftRows(data: AssetDataRecord): DataDraftRow[] {
  return Object.entries(data).map(([key, val]) => {
    if (isLocationObject(val)) {
      return {
        id: nextDraftId(),
        key,
        type: "map",
        textValue: "",
        latValue: String(val.lat),
        longValue: String(val.long),
        boolValue: false,
      };
    }
    if (typeof val === "number") {
      return {
        id: nextDraftId(),
        key,
        type: "number",
        textValue: String(val),
        latValue: "",
        longValue: "",
        boolValue: false,
      };
    }
    if (typeof val === "boolean") {
      return {
        id: nextDraftId(),
        key,
        type: "boolean",
        textValue: "",
        latValue: "",
        longValue: "",
        boolValue: val,
      };
    }
    if (typeof val === "string") {
      return {
        id: nextDraftId(),
        key,
        type: "text",
        textValue: val,
        latValue: "",
        longValue: "",
        boolValue: false,
      };
    }
    return {
      id: nextDraftId(),
      key,
      type: "json",
      textValue: JSON.stringify(val),
      latValue: "",
      longValue: "",
      boolValue: false,
    };
  });
}

export function draftRowsToDataRecord(rows: DataDraftRow[]): {
  ok: true;
  data: AssetDataRecord;
} | {
  ok: false;
  error: string;
} {
  const data: AssetDataRecord = {};
  for (const row of rows) {
    const key = row.key.trim();
    if (!key) continue;

    if (row.type === "number") {
      const n = Number(row.textValue);
      if (!Number.isFinite(n) || row.textValue.trim() === "") {
        return { ok: false, error: `"${key}" must be a valid number.` };
      }
      data[key] = n;
    } else if (row.type === "map") {
      const lat = Number(row.latValue);
      const long = Number(row.longValue);
      if (
        !Number.isFinite(lat) ||
        !Number.isFinite(long) ||
        row.latValue.trim() === "" ||
        row.longValue.trim() === ""
      ) {
        return {
          ok: false,
          error: `"${key}" map requires valid lat and long numbers.`,
        };
      }
      data[key] = { lat, long };
    } else if (row.type === "boolean") {
      data[key] = row.boolValue;
    } else if (row.type === "json") {
      try {
        data[key] = JSON.parse(row.textValue);
      } catch {
        return { ok: false, error: `"${key}" contains invalid JSON.` };
      }
    } else {
      data[key] = row.textValue;
    }
  }
  return { ok: true, data };
}

interface AssetDataEditorProps {
  rows: DataDraftRow[];
  onChange: (rows: DataDraftRow[]) => void;
}

export function AssetDataEditor({ rows, onChange }: AssetDataEditorProps) {
  const [quickKey, setQuickKey] = useState("");
  const [quickType, setQuickType] = useState<DataFieldType>("text");

  const handleAddRow = (presetKey?: string, presetType?: DataFieldType) => {
    const type = presetType ?? quickType;
    const key = (presetKey ?? quickKey).trim();
    onChange([
      ...rows,
      {
        id: nextDraftId(),
        key,
        type,
        textValue: "",
        latValue: "",
        longValue: "",
        boolValue: false,
      },
    ]);
    if (!presetKey) setQuickKey("");
  };

  const updateRow = (id: string, patch: Partial<DataDraftRow>) => {
    onChange(rows.map((r) => (r.id === id ? { ...r, ...patch } : r)));
  };

  const removeRow = (id: string) => {
    onChange(rows.filter((r) => r.id !== id));
  };

  return (
    <div className="space-y-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-xs font-medium text-foreground">
          Custom Data <span className="text-muted">(key-value)</span>
        </span>
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => handleAddRow("mileage", "number")}
            className="rounded border border-border px-2 py-0.5 text-[11px] text-muted transition-colors hover:bg-secondary hover:text-foreground"
          >
            + mileage
          </button>
          <button
            type="button"
            onClick={() => handleAddRow("map", "map")}
            className="rounded border border-border px-2 py-0.5 text-[11px] text-muted transition-colors hover:bg-secondary hover:text-foreground"
          >
            + map
          </button>
        </div>
      </div>

      {rows.length > 0 && (
        <div className="space-y-2">
          {rows.map((row) => (
            <div
              key={row.id}
              className="flex flex-wrap items-center gap-2 rounded-lg border border-border bg-canvas p-2"
            >
              <input
                type="text"
                value={row.key}
                onChange={(e) => updateRow(row.id, { key: e.target.value })}
                placeholder="Key (e.g. mileage)"
                aria-label="Data key"
                className="h-8 min-w-[7rem] flex-1 rounded-md border border-border bg-surface px-2.5 text-xs outline-none focus:border-primary"
              />

              <select
                value={row.type}
                onChange={(e) =>
                  updateRow(row.id, {
                    type: e.target.value as DataFieldType,
                  })
                }
                aria-label="Data type"
                className="h-8 rounded-md border border-border bg-surface px-2 text-xs outline-none focus:border-primary"
              >
                <option value="text">Text</option>
                <option value="number">Number</option>
                <option value="map">Map (lat, long)</option>
                <option value="boolean">Boolean</option>
                <option value="json">JSON</option>
              </select>

              {row.type === "map" ? (
                <div className="flex flex-[2] items-center gap-1.5">
                  <input
                    type="number"
                    step="any"
                    value={row.latValue}
                    onChange={(e) =>
                      updateRow(row.id, { latValue: e.target.value })
                    }
                    placeholder="lat"
                    aria-label="Latitude"
                    className="h-8 w-full min-w-[5rem] rounded-md border border-border bg-surface px-2 text-xs tabular-nums outline-none focus:border-primary"
                  />
                  <input
                    type="number"
                    step="any"
                    value={row.longValue}
                    onChange={(e) =>
                      updateRow(row.id, { longValue: e.target.value })
                    }
                    placeholder="long"
                    aria-label="Longitude"
                    className="h-8 w-full min-w-[5rem] rounded-md border border-border bg-surface px-2 text-xs tabular-nums outline-none focus:border-primary"
                  />
                </div>
              ) : row.type === "boolean" ? (
                <label className="flex flex-[2] items-center gap-2 px-1 text-xs">
                  <input
                    type="checkbox"
                    checked={row.boolValue}
                    onChange={(e) =>
                      updateRow(row.id, { boolValue: e.target.checked })
                    }
                    className="size-4 accent-primary"
                  />
                  <span>{row.boolValue ? "True" : "False"}</span>
                </label>
              ) : (
                <input
                  type={row.type === "number" ? "number" : "text"}
                  step={row.type === "number" ? "any" : undefined}
                  value={row.textValue}
                  onChange={(e) =>
                    updateRow(row.id, { textValue: e.target.value })
                  }
                  placeholder={
                    row.type === "number"
                      ? "0"
                      : row.type === "json"
                        ? '{"key": "value"}'
                        : "Value"
                  }
                  aria-label="Data value"
                  className="h-8 min-w-[8rem] flex-[2] rounded-md border border-border bg-surface px-2.5 text-xs outline-none focus:border-primary"
                />
              )}

              <button
                type="button"
                onClick={() => removeRow(row.id)}
                aria-label="Remove data field"
                className="inline-flex size-7 shrink-0 items-center justify-center rounded text-muted transition-colors hover:bg-secondary hover:text-danger"
              >
                <Icon name="trash" className="size-3.5" />
              </button>
            </div>
          ))}
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2">
        <input
          type="text"
          value={quickKey}
          onChange={(e) => setQuickKey(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              handleAddRow();
            }
          }}
          placeholder="New key name…"
          className="h-8 min-w-[8rem] flex-1 rounded-md border border-border bg-canvas px-2.5 text-xs outline-none focus:border-primary"
        />
        <select
          value={quickType}
          onChange={(e) => setQuickType(e.target.value as DataFieldType)}
          aria-label="New field type"
          className="h-8 rounded-md border border-border bg-canvas px-2 text-xs outline-none focus:border-primary"
        >
          <option value="text">Text</option>
          <option value="number">Number</option>
          <option value="map">Map (lat, long)</option>
          <option value="boolean">Boolean</option>
          <option value="json">JSON</option>
        </select>
        <button
          type="button"
          onClick={() => handleAddRow()}
          className="inline-flex h-8 items-center gap-1 rounded-md border border-border px-2.5 text-xs font-medium transition-colors hover:bg-secondary"
        >
          <Icon name="plus" className="size-3.5" />
          Add key
        </button>
      </div>
    </div>
  );
}

export function AssetDataBadges({ data }: { data: AssetDataRecord }) {
  const entries = Object.entries(data);
  if (entries.length === 0) return null;
  return (
    <div className="flex flex-wrap gap-1.5">
      {entries.map(([key, val]) => (
        <span
          key={key}
          className="inline-flex items-center gap-1 rounded-md bg-secondary/70 px-2 py-0.5 text-[11px] text-secondary-foreground"
        >
          <span className="font-medium text-muted">{key}:</span>
          <span className="tabular-nums">{formatAssetDataValue(val)}</span>
        </span>
      ))}
    </div>
  );
}
