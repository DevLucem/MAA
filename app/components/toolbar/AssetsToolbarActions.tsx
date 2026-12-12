"use client";

import { useRouter } from "next/navigation";
import { type CSSProperties, useId } from "react";
import { Icon } from "../../assets/icons";
import { useAssets } from "../../lib/assets-store";
import {
  type AssetProject,
  collectAssetProjectSubtree,
} from "../../lib/assets-utils";
import { buildAssetProjectHref } from "../../lib/entity-urls";
import {
  ADD_DESCRIPTION_EVENT,
  dispatchEntityHeaderAction,
  revealEmptyDescription,
  setDescriptionHidden,
  useEntityDescriptionVisible,
} from "../../lib/ui-prefs";
import { useToolbarMenu } from "./useToolbarMenu";

const menuItemClass =
  "flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-start text-sm text-foreground transition-colors hover:bg-secondary focus-visible:bg-secondary focus-visible:outline-none";

/** Right-aligned Assets project toolbar actions: Copy link and the `...` menu. */
export function AssetsToolbarActions({
  project,
  copiedLabel,
  onCopyLink,
}: {
  project: AssetProject;
  copiedLabel: string | null;
  onCopyLink: () => Promise<void>;
}) {
  const router = useRouter();
  const { projects, assets, createProject, moveProjectToTrash } = useAssets();

  const menuTriggerId = useId();
  const menuPopoverId = useId();
  const menuAnchorName = `--anchor-${menuTriggerId.replace(/[^a-zA-Z0-9_-]/g, "")}`;
  const { menuTriggerRef, menuPopoverRef, menuGroupRef, menuOpen, closeMenu } =
    useToolbarMenu(project.id);

  const scopeIds = collectAssetProjectSubtree(projects, project.id);
  const assetCount = assets.filter((a) => scopeIds.has(a.projectId)).length;
  const hasDescription = Boolean(project.description?.trim());
  const showDescription = useEntityDescriptionVisible(
    "asset-project",
    project.id,
    hasDescription
  );

  return (
    <div className="flex shrink-0 items-center gap-1">
      {copiedLabel && (
        <span className="rounded-full bg-secondary px-2 py-0.5 text-xs font-medium text-foreground">
          {copiedLabel}
        </span>
      )}

      <button
        type="button"
        aria-label="Copy link"
        onClick={() => void onCopyLink()}
        className="inline-flex size-8 items-center justify-center rounded-md text-foreground transition-colors hover:bg-secondary focus-visible:outline-2 focus-visible:outline-primary"
      >
        <Icon name="link" className="size-4" />
      </button>

      <button
        ref={menuTriggerRef}
        id={menuTriggerId}
        type="button"
        aria-label="Category actions"
        aria-haspopup="menu"
        aria-expanded={menuOpen}
        style={{ anchorName: menuAnchorName } as CSSProperties}
        {...({
          commandfor: menuPopoverId,
          command: "toggle-popover",
        } as Record<string, string>)}
        className={`inline-flex size-8 items-center justify-center rounded-md text-foreground transition-colors hover:bg-secondary focus-visible:outline-2 focus-visible:outline-primary ${
          menuOpen ? "bg-secondary" : ""
        }`}
      >
        <Icon name="ellipsis" className="size-4" />
      </button>

      <div
        ref={menuPopoverRef}
        id={menuPopoverId}
        {...({ popover: "auto" } as Record<string, string>)}
        style={{ positionAnchor: menuAnchorName } as CSSProperties}
        className="toolbar-popover w-56 rounded-lg border border-border bg-canvas p-1.5 text-foreground shadow-lg"
      >
        <div className="px-2 py-1.5 text-xs text-muted">
          {assetCount} {assetCount === 1 ? "asset" : "assets"}
        </div>
        <hr className="my-1 border-border" />
        <div
          ref={menuGroupRef}
          {...({ focusgroup: "menu nomemory" } as Record<string, string>)}
          aria-labelledby={menuTriggerId}
          className="flex flex-col"
        >
          {!hasDescription && !showDescription && (
            <button
              type="button"
              onClick={() => {
                closeMenu();
                setDescriptionHidden("asset-project", project.id, false);
                revealEmptyDescription("asset-project", project.id, true);
                dispatchEntityHeaderAction(
                  ADD_DESCRIPTION_EVENT,
                  "asset-project",
                  project.id
                );
              }}
              className={menuItemClass}
            >
              <Icon name="document" className="size-3.5 text-muted" />
              <span>Add description</span>
            </button>
          )}

          {(hasDescription || showDescription) && (
            <button
              type="button"
              aria-pressed={showDescription}
              onClick={() => {
                const nextVisible = !showDescription;
                setDescriptionHidden("asset-project", project.id, !nextVisible);
                if (nextVisible && !hasDescription) {
                  revealEmptyDescription("asset-project", project.id, true);
                }
                closeMenu();
              }}
              className={`${menuItemClass} justify-between`}
            >
              <span className="flex items-center gap-2">
                <Icon name="document" className="size-3.5 text-muted" />
                <span>Show description</span>
              </span>
              {showDescription && (
                <span aria-hidden="true" className="text-xs text-primary">
                  ✓
                </span>
              )}
            </button>
          )}

          <button
            type="button"
            onClick={() => {
              const sub = createProject(project.id);
              closeMenu();
              router.push(buildAssetProjectHref(sub));
            }}
            className={menuItemClass}
          >
            <Icon name="plus" className="size-3.5 text-muted" />
            <span>New sub-category</span>
          </button>

          <hr className="my-1 border-border" />

          <button
            type="button"
            onClick={() => {
              const parentProject = project.parentId
                ? projects.find((p) => p.id === project.parentId)
                : undefined;
              closeMenu();
              moveProjectToTrash(project.id);
              router.push(
                project.parentId
                  ? buildAssetProjectHref(
                      parentProject ?? { id: project.parentId }
                    )
                  : "/assets"
              );
            }}
            className={menuItemClass.replace("text-foreground", "text-danger")}
          >
            <Icon name="trash" className="size-3.5" />
            <span>Move to trash</span>
          </button>
        </div>
      </div>
    </div>
  );
}
