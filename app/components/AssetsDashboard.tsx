"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo } from "react";
import { Icon } from "../assets/icons";
import { useAssets } from "../lib/assets-store";
import {
  assetCurrentUnitValue,
  assetDisplayName,
  assetTotalUnits,
  assetTotalValue,
  buildAssetProjectTree,
  collectAssetProjectSubtree,
  formatAssetUnits,
  formatAssetValue,
  projectDisplayName,
  summarizeAssetsByCurrency,
} from "../lib/assets-utils";
import {
  buildAssetDetailHref,
  buildAssetProjectHref,
} from "../lib/entity-urls";
import { ItemIcon } from "./ItemIcon";
import { AssetDataBadges } from "./assets/AssetDataEditor";

/** Assets overview: summary stats across all projects, project cards, and all assets list. */
export function AssetsDashboard() {
  const router = useRouter();
  const {
    hydrated,
    projects,
    assets,
    createProject,
    openAssetDialog,
    getProject,
  } = useAssets();

  const summaries = useMemo(() => summarizeAssetsByCurrency(assets), [assets]);
  const roots = useMemo(
    () => buildAssetProjectTree(projects).roots,
    [projects]
  );

  const handleCreateProject = () => {
    const project = createProject();
    router.push(buildAssetProjectHref(project));
  };

  return (
    <div className="mx-auto max-w-6xl space-y-6 px-4 py-6 sm:px-8 lg:px-12">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Assets</h1>
          <p className="mt-1 text-sm text-muted">
            Organize assets by category, track unit values, custom data, and
            acquisitions.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {projects.length > 0 && (
            <button
              type="button"
              onClick={() => openAssetDialog({ mode: "new" })}
              className="inline-flex h-9 items-center gap-1.5 rounded-md bg-primary px-3.5 text-sm font-medium text-primary-foreground transition-opacity hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
            >
              <Icon name="plus" className="size-4" />
              Add asset
            </button>
          )}
          <button
            type="button"
            onClick={handleCreateProject}
            className="inline-flex h-9 items-center gap-1.5 rounded-md border border-border px-3 text-sm font-medium transition-colors hover:bg-secondary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
          >
            <Icon name="database" className="size-4" />
            New category
          </button>
        </div>
      </div>

      {!hydrated ? (
        <p className="text-sm text-muted">Loading…</p>
      ) : (
        <>
          {summaries.length === 0 ? (
            <div className="rounded-xl border border-dashed border-border bg-surface p-6 text-center">
              <p className="text-sm font-medium text-foreground">
                No assets recorded yet
              </p>
              <p className="mt-1 text-xs text-muted">
                Create a category (like Lands) and add your first asset to see
                portfolio totals here.
              </p>
            </div>
          ) : (
            <section
              aria-label="Totals by currency"
              className="summary-scroller -mx-1 flex snap-x snap-mandatory gap-4 overflow-x-auto px-1 pb-2"
            >
              {summaries.map((s) => (
                <div
                  key={s.currency}
                  className="w-max min-w-[min(18rem,80vw)] max-w-[90vw] shrink-0 snap-start rounded-xl border border-border bg-surface p-4"
                >
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-xs font-medium text-muted">
                      Total Value · {s.currency}
                    </p>
                    <span className="rounded-full bg-secondary px-2 py-0.5 text-[11px] font-medium text-secondary-foreground">
                      {s.assetCount} {s.assetCount === 1 ? "asset" : "assets"}
                    </span>
                  </div>
                  <p className="mt-2 text-2xl font-bold tracking-tight tabular-nums">
                    {formatAssetValue(s.totalValue, s.currency)}
                  </p>
                  <p className="mt-2 border-t border-border pt-2 text-xs text-muted tabular-nums">
                    {formatAssetUnits(s.totalUnits)} total units
                  </p>
                </div>
              ))}
            </section>
          )}

          <section aria-label="Categories" className="space-y-3">
            <h2 className="text-sm font-semibold text-foreground">
              Categories
            </h2>
            {roots.length === 0 ? (
              <div className="rounded-xl border border-dashed border-border bg-surface p-6 text-center">
                <p className="text-sm text-muted">
                  No categories yet. Click &ldquo;New category&rdquo; to create
                  one (for example, Lands).
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {roots.map((project) => {
                  const subtree = collectAssetProjectSubtree(
                    projects,
                    project.id
                  );
                  const projAssets = assets.filter((a) =>
                    subtree.has(a.projectId)
                  );
                  const projSummaries = summarizeAssetsByCurrency(projAssets);
                  const totalUnits = projAssets.reduce(
                    (acc, a) => acc + assetTotalUnits(a),
                    0
                  );

                  return (
                    <Link
                      key={project.id}
                      href={buildAssetProjectHref(project)}
                      className="group flex flex-col justify-between rounded-xl border border-border bg-surface p-4 transition-colors hover:border-primary/40 hover:bg-secondary/30"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex min-w-0 items-center gap-2.5">
                          {project.icon ? (
                            <span className="inline-flex size-7 shrink-0 items-center justify-center rounded-md bg-secondary text-base">
                              <ItemIcon
                                icon={project.icon}
                                imageClassName="size-6 rounded"
                                textClassName="leading-none"
                                compactTextClassName="text-xs font-semibold leading-none"
                              />
                            </span>
                          ) : (
                            <span className="inline-flex size-7 shrink-0 items-center justify-center rounded-md bg-secondary text-muted">
                              <Icon name="database" className="size-4" />
                            </span>
                          )}
                          <div className="min-w-0">
                            <p className="truncate font-semibold text-foreground group-hover:text-primary">
                              {projectDisplayName(project)}
                            </p>
                            {project.description && (
                              <p className="mt-0.5 line-clamp-1 text-xs text-muted">
                                {project.description}
                              </p>
                            )}
                          </div>
                        </div>
                        <span className="shrink-0 rounded-full bg-secondary px-2 py-0.5 text-[11px] font-medium text-secondary-foreground tabular-nums">
                          {projAssets.length}
                        </span>
                      </div>

                      <div className="mt-4 border-t border-border pt-3 text-xs">
                        {projSummaries.length > 0 ? (
                          <div className="flex flex-wrap items-baseline justify-between gap-2">
                            <span className="font-semibold text-foreground tabular-nums">
                              {projSummaries
                                .map((s) =>
                                  formatAssetValue(s.totalValue, s.currency)
                                )
                                .join(" · ")}
                            </span>
                            <span className="text-muted tabular-nums">
                              {formatAssetUnits(totalUnits)} units
                            </span>
                          </div>
                        ) : (
                          <span className="text-muted">No assets yet</span>
                        )}
                      </div>
                    </Link>
                  );
                })}
              </div>
            )}
          </section>

          {assets.length > 0 && (
            <section aria-label="All assets" className="space-y-3">
              <h2 className="text-sm font-semibold text-foreground">
                All Assets
              </h2>
              <div className="divide-y divide-border rounded-xl border border-border bg-surface">
                {assets.map((asset) => {
                  const proj = getProject(asset.projectId);
                  if (!proj) return null;
                  const units = assetTotalUnits(asset);
                  const total = assetTotalValue(asset);
                  return (
                    <div
                      key={asset.id}
                      className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 transition-colors hover:bg-secondary/30"
                    >
                      <Link
                        href={buildAssetDetailHref(proj, asset)}
                        className="min-w-0 flex-1 space-y-1"
                      >
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-medium text-foreground hover:text-primary">
                            {assetDisplayName(asset)}
                          </span>
                          <span className="rounded bg-secondary px-1.5 py-0.5 text-[11px] text-muted">
                            {projectDisplayName(proj)}
                          </span>
                        </div>
                        {asset.description && (
                          <p className="line-clamp-1 text-xs text-muted">
                            {asset.description}
                          </p>
                        )}
                        <AssetDataBadges data={asset.data} />
                      </Link>

                      <div className="flex items-center gap-3">
                        <div className="text-end">
                          <p className="text-sm font-semibold tabular-nums">
                            {formatAssetValue(total, asset.currency)}
                          </p>
                          <p className="text-[11px] text-muted tabular-nums">
                            {formatAssetUnits(units)} ×{" "}
                            {formatAssetValue(assetCurrentUnitValue(asset), asset.currency)}
                            {asset.growthRate ? (
                              <span
                                className={`ms-1 font-medium ${
                                  asset.growthRate > 0 ? "text-success" : "text-danger"
                                }`}
                              >
                                ({asset.growthRate > 0 ? `+${asset.growthRate}%` : `${asset.growthRate}%`})
                              </span>
                            ) : null}
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() =>
                            openAssetDialog({ mode: "edit", asset })
                          }
                          aria-label={`Edit ${assetDisplayName(asset)}`}
                          title="Edit asset"
                          className="inline-flex size-8 items-center justify-center rounded-md text-muted transition-colors hover:bg-secondary hover:text-foreground"
                        >
                          <Icon name="edit" className="size-4" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          )}
        </>
      )}
    </div>
  );
}
