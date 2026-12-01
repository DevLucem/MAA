"use client";

import { useState } from "react";
import { Icon } from "../../assets/icons";
import {
  formatRecurrenceLabel,
  type TodoRecurrence,
  type TodoRecurrenceFrequency,
} from "../../lib/todos-utils";

export const RECURRENCE_PRESETS: ReadonlyArray<{
  id: string;
  label: string;
  value?: TodoRecurrence;
}> = [
  { id: "none", label: "No repeat" },
  { id: "daily", label: "Every day", value: { frequency: "daily", interval: 1 } },
  {
    id: "weekdays",
    label: "Every weekday",
    value: { frequency: "weekdays", interval: 1 },
  },
  { id: "weekly", label: "Every week", value: { frequency: "weekly", interval: 1 } },
  {
    id: "biweekly",
    label: "Every 2 weeks",
    value: { frequency: "weekly", interval: 2 },
  },
  { id: "monthly", label: "Every month", value: { frequency: "monthly", interval: 1 } },
  {
    id: "bimonthly",
    label: "Every 2 months",
    value: { frequency: "monthly", interval: 2 },
  },
  {
    id: "quarterly",
    label: "Every 3 months",
    value: { frequency: "monthly", interval: 3 },
  },
  { id: "yearly", label: "Every year", value: { frequency: "yearly", interval: 1 } },
];

export function getRecurrencePresetId(rec: TodoRecurrence | undefined): string {
  if (!rec) return "none";
  const interval = Math.max(1, Math.floor(rec.interval) || 1);
  if (rec.frequency === "daily" && interval === 1) return "daily";
  if (rec.frequency === "weekdays") return "weekdays";
  if (rec.frequency === "weekly" && rec.weekday === undefined) {
    if (interval === 1) return "weekly";
    if (interval === 2) return "biweekly";
  }
  if (rec.frequency === "monthly") {
    if (interval === 1) return "monthly";
    if (interval === 2) return "bimonthly";
    if (interval === 3) return "quarterly";
  }
  if (rec.frequency === "yearly" && interval === 1) return "yearly";
  return "custom";
}

export interface TodoRecurrenceControlProps {
  value?: TodoRecurrence;
  onChange: (next: TodoRecurrence | undefined) => void;
  surfaceClassName?: string;
  showIcon?: boolean;
}

/** Shared recurrence selector with presets (including Every 2/3 months) and custom interval/unit/weekday controls. */
export function TodoRecurrenceControl({
  value,
  onChange,
  surfaceClassName = "bg-surface",
  showIcon = false,
}: TodoRecurrenceControlProps) {
  const [forceCustomOpen, setForceCustomOpen] = useState(false);
  const [editingInterval, setEditingInterval] = useState<string | null>(null);

  const presetId = getRecurrencePresetId(value);
  const showCustom = forceCustomOpen || presetId === "custom";
  const selectValue = showCustom ? "custom" : presetId;

  const customRec: TodoRecurrence =
    value && value.frequency !== "weekdays"
      ? value
      : { frequency: "monthly", interval: 2 };

  return (
    <div className="space-y-2">
      <div className="flex items-center gap-1.5">
        {showIcon && (
          <Icon name="repeat" className="size-3.5 shrink-0 text-muted" />
        )}
        <select
          aria-label="Repeat schedule"
          value={selectValue}
          onChange={(e) => {
            const nextId = e.target.value;
            setEditingInterval(null);
            if (nextId === "custom") {
              setForceCustomOpen(true);
              if (!value || value.frequency === "weekdays") {
                onChange({ frequency: "monthly", interval: 2 });
              }
              return;
            }
            setForceCustomOpen(false);
            const preset = RECURRENCE_PRESETS.find((p) => p.id === nextId);
            onChange(preset?.value);
          }}
          className={`h-8 w-full rounded-md border border-border ${surfaceClassName} px-2 text-xs text-foreground focus-visible:outline-2 focus-visible:outline-primary`}
        >
          {RECURRENCE_PRESETS.map((preset) => (
            <option key={preset.id} value={preset.id}>
              {preset.label}
            </option>
          ))}
          <option value="custom">
            {presetId === "custom" && value
              ? `Custom (${formatRecurrenceLabel(value)})`
              : "Custom…"}
          </option>
        </select>
      </div>

      {showCustom && (
        <div className="space-y-1.5 rounded-md border border-border bg-secondary/40 p-2">
          <div className="flex items-center gap-1.5">
            <span className="text-[11px] font-medium text-muted">Every</span>
            <input
              type="number"
              min={1}
              max={365}
              inputMode="numeric"
              aria-label="Repeat interval"
              value={editingInterval ?? String(customRec.interval)}
              onChange={(e) => {
                const raw = e.target.value;
                setEditingInterval(raw);
                const parsed = Number.parseInt(raw, 10);
                if (Number.isFinite(parsed) && parsed >= 1) {
                  onChange({
                    ...customRec,
                    interval: Math.min(365, Math.max(1, parsed)),
                  });
                }
              }}
              onBlur={() => setEditingInterval(null)}
              className={`h-7 w-14 rounded-md border border-border ${surfaceClassName} px-1.5 text-center text-xs text-foreground focus-visible:outline-2 focus-visible:outline-primary`}
            />
            <select
              aria-label="Repeat unit"
              value={customRec.frequency}
              onChange={(e) => {
                const nextFreq = e.target.value as Exclude<
                  TodoRecurrenceFrequency,
                  "weekdays"
                >;
                const nextRec: TodoRecurrence = {
                  frequency: nextFreq,
                  interval: customRec.interval,
                };
                if (nextFreq === "weekly" && customRec.weekday !== undefined) {
                  nextRec.weekday = customRec.weekday;
                }
                onChange(nextRec);
              }}
              className={`h-7 min-w-0 flex-1 rounded-md border border-border ${surfaceClassName} px-1.5 text-xs text-foreground focus-visible:outline-2 focus-visible:outline-primary`}
            >
              <option value="daily">
                {customRec.interval === 1 ? "day" : "days"}
              </option>
              <option value="weekly">
                {customRec.interval === 1 ? "week" : "weeks"}
              </option>
              <option value="monthly">
                {customRec.interval === 1 ? "month" : "months"}
              </option>
              <option value="yearly">
                {customRec.interval === 1 ? "year" : "years"}
              </option>
            </select>
          </div>

          {customRec.frequency === "weekly" && (
            <div className="flex items-center gap-1.5">
              <span className="text-[11px] font-medium text-muted">On</span>
              <select
                aria-label="Repeat weekday"
                value={
                  customRec.weekday === undefined ? "" : String(customRec.weekday)
                }
                onChange={(e) => {
                  const raw = e.target.value;
                  if (raw === "") {
                    onChange({
                      frequency: "weekly",
                      interval: customRec.interval,
                    });
                  } else {
                    onChange({
                      frequency: "weekly",
                      interval: customRec.interval,
                      weekday: Number(raw),
                    });
                  }
                }}
                className={`h-7 min-w-0 flex-1 rounded-md border border-border ${surfaceClassName} px-1.5 text-xs text-foreground focus-visible:outline-2 focus-visible:outline-primary`}
              >
                <option value="">Same weekday</option>
                <option value="1">Monday</option>
                <option value="2">Tuesday</option>
                <option value="3">Wednesday</option>
                <option value="4">Thursday</option>
                <option value="5">Friday</option>
                <option value="6">Saturday</option>
                <option value="0">Sunday</option>
              </select>
            </div>
          )}

          {value && (
            <p className="text-[11px] font-medium text-primary">
              {formatRecurrenceLabel(value)}
            </p>
          )}
        </div>
      )}
    </div>
  );
}
