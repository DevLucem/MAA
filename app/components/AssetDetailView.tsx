"use client";

import Link from "next/link";
import { useParams, usePathname } from "next/navigation";
import { type FormEvent, useState } from "react";
import { Icon } from "../assets/icons";
import { useAssets } from "../lib/assets-store";
import {
  assetAcquisitionCurrentWorth,
  assetCurrentUnitValue,
  assetDisplayName,
  assetTotalCost,
  assetTotalUnits,
  assetTotalValue,
  formatAssetDataValue,
  formatAssetDate,
  formatAssetUnits,
  formatAssetValue,
  formatGrowthPeriodShort,
  isLocationObject,
  projectDisplayName,
  todayDateKey,
} from "../lib/assets-utils";
import {
  buildAssetDetailHref,
  buildAssetProjectHref,
  extractAssetIdFromPathname,
  extractAssetProjectIdFromPathname,
  extractEntityId,
} from "../lib/entity-urls";
import { useCanonicalUrl } from "../lib/use-canonical-url";

/** Single asset detail page: unit value, custom data, and its [date: units] acquisitions list. */
export function AssetDetailView() {
  const params = useParams<{ projectId: string; assetId: string }>();
  const pathname = usePathname();

  const projectId =
    extractAssetProjectIdFromPathname(pathname) ??
    extractEntityId(params.projectId ?? "");
  const assetId =
    extractAssetIdFromPathname(pathname) ??
    extractEntityId(params.assetId ?? "");

  const {
    hydrated,
    getProject,
    getAsset,
    openAssetDialog,
    addAcquisition,
    updateAcquisition,
    deleteAcquisition,
  } = useAssets();

  const asset = getAsset(assetId);
  const project = getProject(asset?.projectId ?? projectId);

  const canonicalHref =
    project && asset ? buildAssetDetailHref(project, asset) : null;
  useCanonicalUrl(asset?.id, canonicalHref);

  const [acqMode, setAcqMode] = useState<"add" | "reduce">("add");
  const [acqDate, setAcqDate] = useState(todayDateKey());
  const [acqUnits, setAcqUnits] = useState("1");
  const [acqPrice, setAcqPrice] = useState("");
  const [acqNote, setAcqNote] = useState("");
  const [acqError, setAcqError] = useState<string | null>(null);

  const [editingAcqId, setEditingAcqId] = useState<string | null>(null);
  const [editDate, setEditDate] = useState("");
  const [editUnits, setEditUnits] = useState("");
  const [editPrice, setEditPrice] = useState("");
  const [editNote, setEditNote] = useState("");

  const sortedAcquisitions = asset
    ? [...asset.acquisitions].sort((a, b) => b.date.localeCompare(a.date))
    : [];

  if (!hydrated) {
    return (
      <div className="mx-auto max-w-6xl px-4 py-6 text-sm text-muted sm:px-8 lg:px-12">
        Loading asset…
      </div>
    );
  }

  if (!asset || !project) {
    return (
      <div className="mx-auto max-w-6xl space-y-4 px-4 py-8 sm:px-8 lg:px-12">
        <p className="text-sm text-muted">Asset not found.</p>
        <Link
          href={project ? buildAssetProjectHref(project) : "/assets"}
          className="inline-flex h-9 items-center gap-1.5 rounded-md border border-border px-3 text-sm font-medium hover:bg-secondary"
        >
          Back to {project ? projectDisplayName(project) : "Assets"}
        </Link>
      </div>
    );
  }

  const totalUnits = assetTotalUnits(asset);
  const currentUnitValue = assetCurrentUnitValue(asset);
  const totalCost = assetTotalCost(asset);
  const totalValue = assetTotalValue(asset);
  const growthRate = asset.growthRate ?? 0;
  const periodShort = formatGrowthPeriodShort(
    asset.growthPeriod,
    asset.growthCustomDays
  );
  const dataEntries = Object.entries(asset.data);

  const handleAddAcquisition = (e: FormEvent) => {
    e.preventDefault();
    setAcqError(null);
    const parsedUnits = Number(acqUnits);
    if (!Number.isFinite(parsedUnits) || parsedUnits === 0) {
      setAcqError("Units must be a valid non-zero number.");
      return;
    }
    const parsedPrice =
      acqPrice.trim() === "" ? undefined : Number(acqPrice);
    if (
      parsedPrice !== undefined &&
      (!Number.isFinite(parsedPrice) || parsedPrice < 0)
    ) {
      setAcqError("Purchase price must be a valid non-negative number.");
      return;
    }
    const signedUnits =
      acqMode === "reduce" ? -Math.abs(parsedUnits) : Math.abs(parsedUnits);
    addAcquisition(asset.id, {
      date: acqDate,
      units: signedUnits,
      ...(parsedPrice !== undefined ? { price: parsedPrice } : {}),
      note: acqNote.trim() || undefined,
    });
    setAcqUnits("1");
    setAcqPrice("");
    setAcqNote("");
  };

  const startEditAcq = (
    id: string,
    date: string,
    units: number,
    price?: number,
    note?: string
  ) => {
    setEditingAcqId(id);
    setEditDate(date);
    setEditUnits(String(units));
    setEditPrice(price !== undefined ? String(price) : "");
    setEditNote(note ?? "");
  };

  const saveEditAcq = (id: string) => {
    const parsedUnits = Number(editUnits);
    if (!Number.isFinite(parsedUnits)) return;
    const parsedPrice =
      editPrice.trim() === "" ? null : Number(editPrice);
    if (
      parsedPrice !== null &&
      (!Number.isFinite(parsedPrice) || parsedPrice < 0)
    ) {
      return;
    }
    updateAcquisition(asset.id, id, {
      date: editDate,
      units: parsedUnits,
      price: parsedPrice,
      note: editNote.trim(),
    });
    setEditingAcqId(null);
  };

  return (
    <div className="mx-auto max-w-6xl space-y-6 px-4 py-6 sm:px-8 lg:px-12">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0 flex-1 space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <Link
              href={buildAssetProjectHref(project)}
              className="rounded-md bg-secondary px-2 py-0.5 text-xs font-medium text-muted transition-colors hover:text-foreground"
            >
              {projectDisplayName(project)}
            </Link>
          </div>
          <h1 className="text-2xl font-bold tracking-tight">
            {assetDisplayName(asset)}
          </h1>
          {asset.description && (
            <p className="text-sm text-muted">{asset.description}</p>
          )}
        </div>

        <button
          type="button"
          onClick={() => openAssetDialog({ mode: "edit", asset })}
          className="inline-flex h-9 items-center gap-1.5 rounded-md border border-border px-3 text-sm font-medium transition-colors hover:bg-secondary"
        >
          <Icon name="edit" className="size-4" />
          Edit asset
        </button>
      </div>

      <section
        aria-label="Asset valuation summary"
        className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4"
      >
        <div className="rounded-xl border border-border bg-surface p-4">
          <p className="text-xs font-medium text-muted">Current Worth</p>
          <p className="mt-1.5 text-2xl font-bold tracking-tight tabular-nums">
            {formatAssetValue(totalValue, asset.currency)}
          </p>
          {(growthRate !== 0 || totalCost !== totalValue) && (
            <p className="mt-0.5 text-[11px] text-muted tabular-nums">
              Cost {formatAssetValue(totalCost, asset.currency)}
            </p>
          )}
        </div>
        <div className="rounded-xl border border-border bg-surface p-4">
          <p className="text-xs font-medium text-muted">Total Units</p>
          <p className="mt-1.5 text-2xl font-bold tracking-tight tabular-nums">
            {formatAssetUnits(totalUnits)}
          </p>
        </div>
        <div className="rounded-xl border border-border bg-surface p-4">
          <p className="text-xs font-medium text-muted">Avg Current Unit Value</p>
          <p className="mt-1.5 text-2xl font-bold tracking-tight tabular-nums">
            {formatAssetValue(currentUnitValue, asset.currency)}
          </p>
          <p className="mt-0.5 text-[11px] text-muted tabular-nums">
            Default {formatAssetValue(asset.value, asset.currency)}
          </p>
        </div>
        <div className="rounded-xl border border-border bg-surface p-4">
          <p className="text-xs font-medium text-muted">
            {growthRate < 0 ? "Depreciation" : "Growth Rate"}
          </p>
          <p
            className={`mt-1.5 text-2xl font-bold tracking-tight tabular-nums ${
              growthRate > 0
                ? "text-success"
                : growthRate < 0
                  ? "text-danger"
                  : "text-foreground"
            }`}
          >
            {growthRate > 0 ? `+${growthRate}%` : `${growthRate}%`}
            {growthRate !== 0 && (
              <span className="ms-1 text-xs font-medium text-muted">
                / {periodShort}
              </span>
            )}
          </p>
        </div>
      </section>

      <section
        aria-label="Custom data"
        className="rounded-xl border border-border bg-surface p-4"
      >
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-sm font-semibold text-foreground">Data</h2>
          <button
            type="button"
            onClick={() => openAssetDialog({ mode: "edit", asset })}
            className="text-xs font-medium text-primary hover:underline"
          >
            Edit keys
          </button>
        </div>

        {dataEntries.length === 0 ? (
          <p className="mt-2 text-xs text-muted">
            No custom data keys added yet (e.g. mileage, map).
          </p>
        ) : (
          <dl className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {dataEntries.map(([key, val]) => (
              <div
                key={key}
                className="rounded-lg border border-border bg-canvas px-3 py-2"
              >
                <dt className="text-[11px] font-medium text-muted">{key}</dt>
                <dd className="mt-0.5 text-sm font-medium text-foreground tabular-nums">
                  {isLocationObject(val) ? (
                    <span>
                      lat {val.lat}, long {val.long}
                    </span>
                  ) : (
                    formatAssetDataValue(val)
                  )}
                </dd>
              </div>
            ))}
          </dl>
        )}
      </section>

      <section aria-label="Acquisitions" className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold text-foreground">
              Acquisitions ({sortedAcquisitions.length})
            </h2>
            <p className="text-xs text-muted">
              Date and unit records for this asset.
            </p>
          </div>
        </div>

        <form
          onSubmit={handleAddAcquisition}
          className="flex flex-wrap items-end gap-3 rounded-xl border border-border bg-surface p-4"
        >
          <div>
            <span className="mb-1 block text-xs font-medium text-muted">
              Action
            </span>
            <div className="inline-flex h-9 rounded-md border border-border bg-canvas p-0.5">
              <button
                type="button"
                aria-pressed={acqMode === "add"}
                onClick={() => setAcqMode("add")}
                className={`rounded px-2.5 text-xs font-medium transition-colors ${
                  acqMode === "add"
                    ? "bg-success/15 text-success"
                    : "text-muted hover:text-foreground"
                }`}
              >
                Add
              </button>
              <button
                type="button"
                aria-pressed={acqMode === "reduce"}
                onClick={() => setAcqMode("reduce")}
                className={`rounded px-2.5 text-xs font-medium transition-colors ${
                  acqMode === "reduce"
                    ? "bg-danger/15 text-danger"
                    : "text-muted hover:text-foreground"
                }`}
              >
                Reduce
              </button>
            </div>
          </div>
          <div className="min-w-[9rem] flex-1">
            <label className="mb-1 block text-xs font-medium text-muted">
              Date
            </label>
            <input
              type="date"
              value={acqDate}
              onChange={(e) => setAcqDate(e.target.value)}
              className="h-9 w-full rounded-md border border-border bg-canvas px-3 text-sm outline-none focus:border-primary"
            />
          </div>
          <div className="min-w-[7rem] flex-1">
            <label className="mb-1 block text-xs font-medium text-muted">
              Units
            </label>
            <input
              type="number"
              step="any"
              min="0"
              value={acqUnits}
              onChange={(e) => setAcqUnits(e.target.value)}
              className="h-9 w-full rounded-md border border-border bg-canvas px-3 text-sm tabular-nums outline-none focus:border-primary"
            />
          </div>
          <div className="min-w-[8rem] flex-1">
            <label className="mb-1 block text-xs font-medium text-muted">
              Unit price ({asset.currency})
            </label>
            <input
              type="number"
              step="any"
              min="0"
              value={acqPrice}
              onChange={(e) => setAcqPrice(e.target.value)}
              placeholder={String(asset.value)}
              className="h-9 w-full rounded-md border border-border bg-canvas px-3 text-sm tabular-nums outline-none focus:border-primary"
            />
          </div>
          <div className="min-w-[12rem] flex-[2]">
            <label className="mb-1 block text-xs font-medium text-muted">
              Note (optional)
            </label>
            <input
              type="text"
              value={acqNote}
              onChange={(e) => setAcqNote(e.target.value)}
              placeholder={
                acqMode === "reduce" ? "e.g. Sold / consumed" : "e.g. Phase 2 purchase"
              }
              className="h-9 w-full rounded-md border border-border bg-canvas px-3 text-sm outline-none focus:border-primary"
            />
          </div>
          <button
            type="submit"
            className="inline-flex h-9 items-center gap-1.5 rounded-md bg-primary px-4 text-sm font-medium text-primary-foreground transition-opacity hover:opacity-90"
          >
            <Icon name="plus" className="size-4" />
            {acqMode === "reduce" ? "Reduce units" : "Add units"}
          </button>
          {acqError && (
            <p role="alert" className="w-full text-xs text-danger">
              {acqError}
            </p>
          )}
        </form>

        {sortedAcquisitions.length === 0 ? (
          <div className="rounded-xl border border-dashed border-border bg-surface p-6 text-center">
            <p className="text-sm text-muted">No acquisitions recorded yet.</p>
          </div>
        ) : (
          <div className="divide-y divide-border rounded-xl border border-border bg-surface">
            {sortedAcquisitions.map((acq) => {
              const isEditing = editingAcqId === acq.id;
              const lotUnitPrice = acq.price ?? asset.value;
              const entryVal = assetAcquisitionCurrentWorth(acq, asset);

              if (isEditing) {
                return (
                  <div
                    key={acq.id}
                    className="flex flex-wrap items-center gap-2 px-4 py-3"
                  >
                    <input
                      type="date"
                      value={editDate}
                      onChange={(e) => setEditDate(e.target.value)}
                      className="h-8 rounded-md border border-border bg-canvas px-2 text-xs outline-none focus:border-primary"
                    />
                    <input
                      type="number"
                      step="any"
                      value={editUnits}
                      onChange={(e) => setEditUnits(e.target.value)}
                      className="h-8 w-24 rounded-md border border-border bg-canvas px-2 text-xs tabular-nums outline-none focus:border-primary"
                    />
                    <input
                      type="number"
                      step="any"
                      min="0"
                      value={editPrice}
                      onChange={(e) => setEditPrice(e.target.value)}
                      placeholder={String(asset.value)}
                      aria-label="Unit price"
                      className="h-8 w-28 rounded-md border border-border bg-canvas px-2 text-xs tabular-nums outline-none focus:border-primary"
                    />
                    <input
                      type="text"
                      value={editNote}
                      onChange={(e) => setEditNote(e.target.value)}
                      placeholder="Note"
                      className="h-8 min-w-[10rem] flex-1 rounded-md border border-border bg-canvas px-2 text-xs outline-none focus:border-primary"
                    />
                    <button
                      type="button"
                      onClick={() => saveEditAcq(acq.id)}
                      className="inline-flex h-8 items-center rounded-md bg-primary px-3 text-xs font-medium text-primary-foreground"
                    >
                      Save
                    </button>
                    <button
                      type="button"
                      onClick={() => setEditingAcqId(null)}
                      className="inline-flex h-8 items-center rounded-md border border-border px-2.5 text-xs text-muted hover:bg-secondary"
                    >
                      Cancel
                    </button>
                  </div>
                );
              }

              return (
                <div
                  key={acq.id}
                  className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 transition-colors hover:bg-secondary/30"
                >
                  <div className="min-w-0 space-y-0.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-medium text-foreground">
                        {formatAssetDate(acq.date)}
                      </span>
                      <span
                        className={`rounded-full px-2 py-0.5 text-xs font-semibold tabular-nums ${
                          acq.units >= 0
                            ? "bg-success/15 text-success"
                            : "bg-danger/15 text-danger"
                        }`}
                      >
                        {acq.units >= 0 ? `+${formatAssetUnits(acq.units)}` : formatAssetUnits(acq.units)}{" "}
                        {Math.abs(acq.units) === 1 ? "unit" : "units"}
                      </span>
                      <span className="text-xs text-muted tabular-nums">
                        @ {formatAssetValue(lotUnitPrice, asset.currency)}
                      </span>
                    </div>
                    {acq.note && (
                      <p className="text-xs text-muted">{acq.note}</p>
                    )}
                  </div>

                  <div className="flex items-center gap-2">
                    <span className="text-sm font-semibold tabular-nums">
                      {formatAssetValue(entryVal, asset.currency)}
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        startEditAcq(acq.id, acq.date, acq.units, acq.price, acq.note)
                      }
                      aria-label="Edit acquisition"
                      title="Edit acquisition"
                      className="inline-flex size-7 items-center justify-center rounded text-muted transition-colors hover:bg-secondary hover:text-foreground"
                    >
                      <Icon name="edit" className="size-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => deleteAcquisition(asset.id, acq.id)}
                      aria-label="Delete acquisition"
                      title="Delete acquisition"
                      className="inline-flex size-7 items-center justify-center rounded text-muted transition-colors hover:bg-danger/10 hover:text-danger"
                    >
                      <Icon name="trash" className="size-3.5" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
