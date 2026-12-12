"use client";

import { type FormEvent, useEffect, useId, useState } from "react";
import { Icon } from "../../assets/icons";
import { type AssetDialogRequest, useAssets } from "../../lib/assets-store";
import {
  ASSET_GROWTH_PERIODS,
  type AssetGrowthPeriod,
  projectDisplayName,
  todayDateKey,
} from "../../lib/assets-utils";
import { COMMON_CURRENCIES, DEFAULT_CURRENCY } from "../../lib/finance-utils";
import {
  AssetDataEditor,
  type DataDraftRow,
  dataRecordToDraftRows,
  draftRowsToDataRecord,
} from "./AssetDataEditor";

function AssetDialogInner({
  request,
  onClose,
}: {
  request: AssetDialogRequest;
  onClose: () => void;
}) {
  const titleId = useId();
  const {
    projects,
    getProjectCurrencies,
    createAsset,
    updateAsset,
    deleteAsset,
  } = useAssets();

  const isEdit = request.mode === "edit";
  const initialProjectId = isEdit
    ? request.asset.projectId
    : request.projectId || projects[0]?.id || "";

  const suggestedCurrencies = getProjectCurrencies(initialProjectId);
  const defaultCurrency = isEdit
    ? request.asset.currency
    : suggestedCurrencies[0] || DEFAULT_CURRENCY;

  const [projectId, setProjectId] = useState(initialProjectId);
  const [name, setName] = useState(isEdit ? request.asset.name : "");
  const [description, setDescription] = useState(
    isEdit ? request.asset.description : ""
  );
  const [valueStr, setValueStr] = useState(
    isEdit ? String(request.asset.value) : ""
  );
  const [growthRateStr, setGrowthRateStr] = useState(
    isEdit && request.asset.growthRate !== undefined
      ? String(request.asset.growthRate)
      : ""
  );
  const [growthPeriod, setGrowthPeriod] = useState<AssetGrowthPeriod>(
    isEdit && request.asset.growthPeriod ? request.asset.growthPeriod : "year"
  );
  const [growthCustomDaysStr, setGrowthCustomDaysStr] = useState(
    isEdit && request.asset.growthCustomDays !== undefined
      ? String(request.asset.growthCustomDays)
      : "365"
  );
  const [currency, setCurrency] = useState(defaultCurrency);
  const [initialUnitsStr, setInitialUnitsStr] = useState("1");
  const [initialDate, setInitialDate] = useState(todayDateKey());
  const [dataRows, setDataRows] = useState<DataDraftRow[]>(() =>
    isEdit ? dataRecordToDraftRows(request.asset.data) : []
  );
  const [error, setError] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  const currencyOptions = Array.from(
    new Set([currency, ...suggestedCurrencies, ...COMMON_CURRENCIES])
  );

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    setError(null);

    if (!projectId) {
      setError("Please select or create a category first.");
      return;
    }
    if (!name.trim()) {
      setError("Asset name is required.");
      return;
    }

    const parsedValue = Number(valueStr || "0");
    if (!Number.isFinite(parsedValue) || parsedValue < 0) {
      setError("Unit value must be a valid non-negative number.");
      return;
    }

    const parsedGrowth =
      growthRateStr.trim() === "" ? undefined : Number(growthRateStr);
    if (parsedGrowth !== undefined && !Number.isFinite(parsedGrowth)) {
      setError("Growth rate must be a valid number.");
      return;
    }

    const parsedCustomDays =
      growthPeriod === "custom" ? Number(growthCustomDaysStr) : undefined;
    if (
      growthPeriod === "custom" &&
      (parsedCustomDays === undefined ||
        !Number.isFinite(parsedCustomDays) ||
        parsedCustomDays < 1)
    ) {
      setError("Custom period must be at least 1 day.");
      return;
    }

    const parsedData = draftRowsToDataRecord(dataRows);
    if (!parsedData.ok) {
      setError(parsedData.error);
      return;
    }

    if (isEdit) {
      updateAsset(request.asset.id, {
        projectId,
        name: name.trim(),
        description: description.trim(),
        value: parsedValue,
        growthRate: parsedGrowth,
        growthPeriod,
        growthCustomDays: parsedCustomDays,
        currency,
        data: parsedData.data,
      });
      onClose();
      return;
    }

    const parsedUnits = Number(initialUnitsStr);
    if (!Number.isFinite(parsedUnits)) {
      setError("Initial units must be a valid number.");
      return;
    }

    createAsset({
      projectId,
      name: name.trim(),
      description: description.trim(),
      value: parsedValue,
      growthRate: parsedGrowth,
      growthPeriod,
      growthCustomDays: parsedCustomDays,
      currency,
      data: parsedData.data,
      initialUnits: parsedUnits,
      initialDate,
    });
    onClose();
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="max-h-[90dvh] w-full max-w-xl overflow-y-auto rounded-xl border border-border bg-surface p-5 shadow-xl">
        <div className="flex items-center justify-between gap-2">
          <h2 id={titleId} className="text-lg font-semibold">
            {isEdit ? "Edit asset" : "New asset"}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close dialog"
            className="inline-flex size-8 items-center justify-center rounded-md text-muted transition-colors hover:bg-secondary hover:text-foreground"
          >
            <Icon name="x" className="size-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="mt-4 space-y-4">
          <div>
            <label className="mb-1 block text-xs font-medium text-foreground">
              Category
            </label>
            <select
              value={projectId}
              onChange={(e) => setProjectId(e.target.value)}
              className="h-9 w-full rounded-md border border-border bg-canvas px-3 text-sm outline-none focus:border-primary"
            >
              {projects.length === 0 && (
                <option value="">No projects available</option>
              )}
              {projects.map((p) => (
                <option key={p.id} value={p.id}>
                  {projectDisplayName(p)}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-foreground">
              Name
            </label>
            <input
              type="text"
              autoFocus
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Plot 42, Land Cruiser"
              className="h-9 w-full rounded-md border border-border bg-canvas px-3 text-sm outline-none focus:border-primary"
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-foreground">
              Description
            </label>
            <textarea
              rows={2}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Optional description or notes…"
              className="w-full rounded-md border border-border bg-canvas px-3 py-2 text-sm outline-none focus:border-primary"
            />
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-medium text-foreground">
                Default unit price
              </label>
              <input
                type="number"
                step="any"
                min="0"
                value={valueStr}
                onChange={(e) => setValueStr(e.target.value)}
                placeholder="0.00"
                className="h-9 w-full rounded-md border border-border bg-canvas px-3 text-sm tabular-nums outline-none focus:border-primary"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-foreground">
                Currency
              </label>
              <select
                value={currency}
                onChange={(e) => setCurrency(e.target.value)}
                className="h-9 w-full rounded-md border border-border bg-canvas px-3 text-sm outline-none focus:border-primary"
              >
                {currencyOptions.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div>
              <label className="mb-1 block text-xs font-medium text-foreground">
                Growth / Depr. (%)
              </label>
              <input
                type="number"
                step="any"
                value={growthRateStr}
                onChange={(e) => setGrowthRateStr(e.target.value)}
                placeholder="0"
                title="Positive = growth, negative = depreciation"
                className="h-9 w-full rounded-md border border-border bg-canvas px-3 text-sm tabular-nums outline-none focus:border-primary"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-foreground">
                Period
              </label>
              <select
                value={growthPeriod}
                onChange={(e) =>
                  setGrowthPeriod(e.target.value as AssetGrowthPeriod)
                }
                aria-label="Growth period"
                className="h-9 w-full rounded-md border border-border bg-canvas px-3 text-sm outline-none focus:border-primary"
              >
                {ASSET_GROWTH_PERIODS.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.label}
                  </option>
                ))}
              </select>
            </div>

            {growthPeriod === "custom" && (
              <div>
                <label className="mb-1 block text-xs font-medium text-foreground">
                  Every (days)
                </label>
                <input
                  type="number"
                  min="1"
                  step="1"
                  value={growthCustomDaysStr}
                  onChange={(e) => setGrowthCustomDaysStr(e.target.value)}
                  placeholder="365"
                  className="h-9 w-full rounded-md border border-border bg-canvas px-3 text-sm tabular-nums outline-none focus:border-primary"
                />
              </div>
            )}
          </div>

          {!isEdit && (
            <div className="rounded-lg border border-border bg-canvas/60 p-3">
              <p className="mb-2 text-xs font-medium text-foreground">
                Initial Acquisition{" "}
                <span className="font-normal text-muted">
                  (first [date: units] record)
                </span>
              </p>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-[11px] text-muted">
                    Date
                  </label>
                  <input
                    type="date"
                    value={initialDate}
                    onChange={(e) => setInitialDate(e.target.value)}
                    className="h-9 w-full rounded-md border border-border bg-surface px-3 text-sm outline-none focus:border-primary"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] text-muted">
                    Initial units
                  </label>
                  <input
                    type="number"
                    step="any"
                    value={initialUnitsStr}
                    onChange={(e) => setInitialUnitsStr(e.target.value)}
                    className="h-9 w-full rounded-md border border-border bg-surface px-3 text-sm tabular-nums outline-none focus:border-primary"
                  />
                </div>
              </div>
            </div>
          )}

          <AssetDataEditor rows={dataRows} onChange={setDataRows} />

          {error && (
            <p role="alert" className="text-xs font-medium text-danger">
              {error}
            </p>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-3">
            {isEdit ? (
              confirmDelete ? (
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      deleteAsset(request.asset.id);
                      onClose();
                    }}
                    className="inline-flex h-8 items-center rounded-md bg-danger px-3 text-xs font-medium text-white hover:opacity-90"
                  >
                    Confirm delete
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmDelete(false)}
                    className="inline-flex h-8 items-center rounded-md border border-border px-2.5 text-xs text-muted hover:bg-secondary"
                  >
                    Cancel
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirmDelete(true)}
                  className="inline-flex h-8 items-center gap-1 rounded-md px-2.5 text-xs font-medium text-danger transition-colors hover:bg-danger/10"
                >
                  <Icon name="trash" className="size-3.5" />
                  Delete asset
                </button>
              )
            ) : (
              <span />
            )}

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                className="inline-flex h-9 items-center rounded-md border border-border px-3 text-sm font-medium transition-colors hover:bg-secondary"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="inline-flex h-9 items-center rounded-md bg-primary px-4 text-sm font-medium text-primary-foreground transition-opacity hover:opacity-90"
              >
                {isEdit ? "Save changes" : "Add asset"}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}

export function AssetDialogHost() {
  const { assetDialog, closeAssetDialog } = useAssets();
  if (!assetDialog) return null;
  return (
    <AssetDialogInner
      key={
        assetDialog.mode === "edit"
          ? `edit-${assetDialog.asset.id}`
          : `new-${assetDialog.projectId ?? ""}`
      }
      request={assetDialog}
      onClose={closeAssetDialog}
    />
  );
}
