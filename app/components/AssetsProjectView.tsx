"use client";

import Link from "next/link";
import { useParams, usePathname } from "next/navigation";
import { useEffect, useId, useRef, useState } from "react";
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
import { resolveCoverBackground } from "../lib/docs-utils";
import {
  buildAssetDetailHref,
  buildAssetProjectHref,
  extractAssetProjectIdFromPathname,
  extractEntityId,
} from "../lib/entity-urls";
import { useCanonicalUrl } from "../lib/use-canonical-url";
import { useDismissible } from "../lib/use-dismissible";
import {
  ADD_DESCRIPTION_EVENT,
  type EntityHeaderActionDetail,
  useEntityDescriptionVisible,
} from "../lib/ui-prefs";
import { AssetDataBadges } from "./assets/AssetDataEditor";
import { CoverPickerPopover, PageCoverBanner } from "./editor/PageCoverHeader";
import { IconPickerPopover } from "./IconPickerPopover";
import { ItemIcon } from "./ItemIcon";
import { RichDescriptionEditor } from "./RichDescriptionEditor";

/** Single asset project page: editable cover/name/icon/description, summary stats, and its assets. */
export function AssetsProjectView() {
  const params = useParams<{ projectId: string }>();
  const pathname = usePathname();
  const nameId = useId();

  const projectId =
    extractAssetProjectIdFromPathname(pathname) ??
    extractEntityId(params.projectId ?? "");

  const {
    hydrated,
    projects,
    assets,
    getProject,
    updateProject,
    openAssetDialog,
  } = useAssets();

  const [iconPickerOpen, setIconPickerOpen] = useState(false);
  const [coverPickerOpen, setCoverPickerOpen] = useState(false);
  const [nameFocused, setNameFocused] = useState(false);

  const project = getProject(projectId);
  const canonicalHref = project ? buildAssetProjectHref(project) : null;
  useCanonicalUrl(project?.id, canonicalHref, { disabled: nameFocused });

  const iconWrapRef = useRef<HTMLDivElement>(null);
  const addIconBtnRef = useRef<HTMLButtonElement>(null);
  const coverPickerRef = useRef<HTMLDivElement>(null);
  const addCoverBtnRef = useRef<HTMLButtonElement>(null);
  const changeCoverBtnRef = useRef<HTMLButtonElement>(null);
  const descWrapRef = useRef<HTMLDivElement>(null);

  const hasDescription = Boolean(project?.description?.trim());
  const showDescription = useEntityDescriptionVisible(
    "asset-project",
    projectId,
    hasDescription
  );

  useDismissible(
    iconPickerOpen,
    [iconWrapRef, addIconBtnRef],
    () => setIconPickerOpen(false)
  );
  useDismissible(
    coverPickerOpen,
    [coverPickerRef, addCoverBtnRef, changeCoverBtnRef],
    (reason) => {
      setCoverPickerOpen(false);
      if (reason === "escape") {
        (project?.cover ? changeCoverBtnRef : addCoverBtnRef).current?.focus();
      }
    }
  );

  useEffect(() => {
    const handleAddDescription = (event: Event) => {
      const detail = (event as CustomEvent<EntityHeaderActionDetail>).detail;
      if (
        detail?.entityType === "asset-project" &&
        detail.entityId === projectId
      ) {
        requestAnimationFrame(() => {
          descWrapRef.current
            ?.querySelector<HTMLElement>('[contenteditable="true"]')
            ?.focus();
        });
      }
    };
    window.addEventListener(ADD_DESCRIPTION_EVENT, handleAddDescription);
    return () => {
      window.removeEventListener(ADD_DESCRIPTION_EVENT, handleAddDescription);
    };
  }, [projectId]);

  const subProjects =
    buildAssetProjectTree(projects).childrenByParent.get(projectId) ?? [];

  const scopeIds = collectAssetProjectSubtree(projects, projectId);
  const scopedAssets = assets.filter((a) => scopeIds.has(a.projectId));

  const summaries = summarizeAssetsByCurrency(scopedAssets);

  if (!hydrated) {
    return (
      <div className="mx-auto max-w-6xl px-4 py-6 text-sm text-muted sm:px-8 lg:px-12">
        Loading category…
      </div>
    );
  }

  if (!project) {
    return (
      <div className="mx-auto max-w-6xl space-y-4 px-4 py-8 sm:px-8 lg:px-12">
        <p className="text-sm text-muted">Category not found.</p>
        <Link
          href="/assets"
          className="inline-flex h-9 items-center gap-1.5 rounded-md border border-border px-3 text-sm font-medium hover:bg-secondary"
        >
          Back to Assets
        </Link>
      </div>
    );
  }

  const coverBg = resolveCoverBackground(project.cover);

  return (
    <div className="min-h-full pb-12">
      {coverBg && (
        <PageCoverBanner
          coverBg={coverBg}
          containerClassName="max-w-6xl px-4 sm:px-8 lg:px-12"
          changeBtnRef={changeCoverBtnRef}
          onTogglePicker={() => setCoverPickerOpen((prev) => !prev)}
          onRemove={() => {
            updateProject(project.id, { cover: undefined });
            setCoverPickerOpen(false);
          }}
        />
      )}

      <div className="mx-auto max-w-6xl space-y-6 px-4 py-6 sm:px-8 lg:px-12">
        {/* Project Header (matches TodosProjectView) */}
        <header className="relative space-y-3 border-b border-border pb-4">
          {(!project.icon || !coverBg) && (
            <div className="flex flex-wrap items-center gap-2">
              {!project.icon && (
                <button
                  ref={addIconBtnRef}
                  type="button"
                  aria-expanded={iconPickerOpen}
                  onClick={() => setIconPickerOpen((prev) => !prev)}
                  className="inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-xs font-medium text-muted transition-colors hover:bg-secondary hover:text-foreground focus-visible:outline-2 focus-visible:outline-primary"
                >
                  <Icon name="smile" className="size-3.5" />
                  <span>Add icon</span>
                </button>
              )}
              {!coverBg && (
                <button
                  ref={addCoverBtnRef}
                  type="button"
                  aria-expanded={coverPickerOpen}
                  onClick={() => setCoverPickerOpen((prev) => !prev)}
                  className="inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-xs font-medium text-muted transition-colors hover:bg-secondary hover:text-foreground focus-visible:outline-2 focus-visible:outline-primary"
                >
                  <Icon name="image" className="size-3.5" />
                  <span>Add cover</span>
                </button>
              )}
            </div>
          )}

          {coverPickerOpen && (
            <CoverPickerPopover
              coverPickerRef={coverPickerRef}
              currentCover={project.cover}
              onSelectCover={(cover) => {
                updateProject(project.id, { cover });
                setCoverPickerOpen(false);
              }}
            />
          )}

          {!project.icon && iconPickerOpen && (
            <div ref={iconWrapRef} className="relative">
              <IconPickerPopover
                selectedIcon={project.icon}
                label="Choose category icon"
                onSelect={(icon) => {
                  updateProject(project.id, { icon });
                  setIconPickerOpen(false);
                }}
              />
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex min-w-0 flex-1 items-center gap-2">
              {project.icon && (
                <div ref={iconWrapRef} className="relative shrink-0">
                  <button
                    type="button"
                    aria-label="Change category icon"
                    aria-expanded={iconPickerOpen}
                    onClick={() => setIconPickerOpen((prev) => !prev)}
                    className="inline-flex size-10 items-center justify-center rounded-lg text-xl transition-colors hover:bg-secondary focus-visible:outline-2 focus-visible:outline-primary"
                  >
                    <ItemIcon
                      icon={project.icon}
                      imageClassName="size-6 rounded-md"
                      textClassName="leading-none"
                      compactTextClassName="text-sm font-bold leading-none"
                    />
                  </button>
                  {iconPickerOpen && (
                    <IconPickerPopover
                      selectedIcon={project.icon}
                      label="Choose category icon"
                      onSelect={(icon) => {
                        updateProject(project.id, { icon });
                        setIconPickerOpen(false);
                      }}
                    />
                  )}
                </div>
              )}

              <label htmlFor={nameId} className="sr-only">
                Category name
              </label>
              <input
                id={nameId}
                key={project.id}
                type="text"
                autoFocus={!project.name}
                autoComplete="off"
                value={project.name}
                onFocus={() => setNameFocused(true)}
                onBlur={() => setNameFocused(false)}
                onChange={(e) =>
                  updateProject(project.id, { name: e.target.value })
                }
                placeholder="Untitled category"
                className="min-w-0 flex-1 rounded-md bg-transparent px-1 py-1 text-2xl font-bold tracking-tight text-foreground placeholder:text-muted/60 focus-visible:outline-2 focus-visible:outline-primary"
              />
            </div>

            <div className="flex shrink-0 items-center gap-1.5">
              <button
                type="button"
                onClick={() =>
                  openAssetDialog({ mode: "new", projectId: project.id })
                }
                className="inline-flex h-8 items-center gap-1.5 rounded-md bg-primary px-3 text-xs font-medium text-primary-foreground transition-opacity hover:opacity-90"
              >
                <Icon name="plus" className="size-3.5" />
                Add asset
              </button>
            </div>
          </div>

          {showDescription && (
            <div ref={descWrapRef}>
              <RichDescriptionEditor
                key={`${project.id}-desc`}
                ariaLabel="Category description"
                value={project.description ?? ""}
                onChange={(next) =>
                  updateProject(project.id, { description: next })
                }
                onCommit={(next) =>
                  updateProject(project.id, {
                    description: next.trim() ? next : undefined,
                  })
                }
                placeholder="Add a description…"
                className="min-h-7 w-full rounded-md bg-transparent px-1 py-0.5 text-sm text-muted focus-within:outline-2 focus-within:outline-primary"
              />
            </div>
          )}
        </header>

        {summaries.length > 0 && (
          <section
            aria-label="Category totals"
            className="summary-scroller -mx-1 flex snap-x snap-mandatory gap-4 overflow-x-auto px-1 pb-2"
          >
            {summaries.map((s) => (
              <div
                key={s.currency}
                className="w-max min-w-[min(18rem,80vw)] max-w-[90vw] shrink-0 snap-start rounded-xl border border-border bg-surface p-4"
              >
                <div className="flex items-center justify-between gap-2">
                  <p className="text-xs font-medium text-muted">
                    Category Value · {s.currency}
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

        {subProjects.length > 0 && (
          <section aria-label="Sub-categories" className="space-y-2">
            <h2 className="text-xs font-semibold tracking-wide text-muted uppercase">
              Sub-categories
            </h2>
            <div className="flex flex-wrap gap-2">
              {subProjects.map((sub) => (
                <Link
                  key={sub.id}
                  href={buildAssetProjectHref(sub)}
                  className="inline-flex items-center gap-2 rounded-lg border border-border bg-surface px-3 py-2 text-sm font-medium transition-colors hover:bg-secondary"
                >
                  {sub.icon ? (
                    <ItemIcon
                      icon={sub.icon}
                      imageClassName="size-4 rounded-sm"
                      textClassName="leading-none"
                      compactTextClassName="text-[10px] font-semibold leading-none"
                    />
                  ) : (
                    <Icon name="database" className="size-4 text-muted" />
                  )}
                  <span>{projectDisplayName(sub)}</span>
                </Link>
              ))}
            </div>
          </section>
        )}

        <section aria-label="Assets list" className="space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-foreground">
              Assets ({scopedAssets.length})
            </h2>
          </div>

          {scopedAssets.length === 0 ? (
            <div className="rounded-xl border border-dashed border-border bg-surface p-8 text-center">
              <p className="text-sm font-medium text-foreground">
                No assets in {projectDisplayName(project)} yet
              </p>
              <p className="mt-1 text-xs text-muted">
                Record your first asset with unit value, custom data keys, and
                initial units.
              </p>
              <button
                type="button"
                onClick={() =>
                  openAssetDialog({ mode: "new", projectId: project.id })
                }
                className="mt-4 inline-flex h-9 items-center gap-1.5 rounded-md bg-primary px-3.5 text-sm font-medium text-primary-foreground transition-opacity hover:opacity-90"
              >
                <Icon name="plus" className="size-4" />
                Add asset
              </button>
            </div>
          ) : (
            <div className="divide-y divide-border rounded-xl border border-border bg-surface">
              {scopedAssets.map((asset) => {
                const ownerProject = getProject(asset.projectId) ?? project;
                const units = assetTotalUnits(asset);
                const total = assetTotalValue(asset);
                const acqCount = asset.acquisitions.length;

                return (
                  <div
                    key={asset.id}
                    className="flex flex-wrap items-center justify-between gap-3 px-4 py-3.5 transition-colors hover:bg-secondary/30"
                  >
                    <Link
                      href={buildAssetDetailHref(ownerProject, asset)}
                      className="min-w-0 flex-1 space-y-1.5"
                    >
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-semibold text-foreground hover:text-primary">
                          {assetDisplayName(asset)}
                        </span>
                        {asset.projectId !== project.id && (
                          <span className="rounded bg-secondary px-1.5 py-0.5 text-[11px] text-muted">
                            {projectDisplayName(ownerProject)}
                          </span>
                        )}
                        <span className="rounded-full bg-secondary/80 px-2 py-0.5 text-[11px] text-muted tabular-nums">
                          {acqCount}{" "}
                          {acqCount === 1 ? "acquisition" : "acquisitions"}
                        </span>
                      </div>
                      {asset.description && (
                        <p className="line-clamp-2 text-xs text-muted">
                          {asset.description}
                        </p>
                      )}
                      <AssetDataBadges data={asset.data} />
                    </Link>

                    <div className="flex items-center gap-3">
                      <Link
                        href={buildAssetDetailHref(ownerProject, asset)}
                        className="text-end"
                      >
                        <p className="text-sm font-semibold tabular-nums">
                          {formatAssetValue(total, asset.currency)}
                        </p>
                        <p className="text-[11px] text-muted tabular-nums">
                          {formatAssetUnits(units)} units @{" "}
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
                      </Link>
                      <button
                        type="button"
                        onClick={() => openAssetDialog({ mode: "edit", asset })}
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
          )}
        </section>
      </div>
    </div>
  );
}
