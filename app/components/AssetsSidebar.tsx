"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import type React from "react";
import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { Icon } from "../assets/icons";
import { useAssets } from "../lib/assets-store";
import {
  type AssetProject,
  buildAssetProjectTree,
  collectAssetProjectSubtree,
  getAssetProjectAncestors,
  projectDisplayName,
} from "../lib/assets-utils";
import {
  buildAssetProjectHref,
  extractAssetProjectIdFromPathname,
  isSameLogicalPathname,
} from "../lib/entity-urls";
import { updateUiPrefs, useUiPrefs } from "../lib/ui-prefs";
import { ItemIcon } from "./ItemIcon";
import {
  type MoveTreeTarget,
  useSidebarTreeDrag,
} from "./sidebar/useSidebarTreeDrag";

function getRowIndent(level: number): string {
  return `${1 + level * 0.75}rem`;
}

function getDropRowClass(
  itemId: string,
  dropTarget: MoveTreeTarget | null
): string {
  if (!dropTarget || dropTarget.type !== "item" || dropTarget.targetId !== itemId) {
    return "";
  }
  if (dropTarget.placement === "before") return "border-t-2 border-primary";
  if (dropTarget.placement === "after") return "border-b-2 border-primary";
  return "bg-secondary ring-2 ring-primary";
}

interface AssetProjectTreeNodeProps {
  project: AssetProject;
  childrenByParent: Map<string, AssetProject[]>;
  depth: number;
  pathname: string;
  collapsedIds: Set<string>;
  assetCountByProject: Map<string, number>;
  draggedId: string | null;
  dropTarget: MoveTreeTarget | null;
  grabbedId: string | null;
  onToggle: (id: string) => void;
  onNewAsset: (projectId: string) => void;
  onStartPointerDrag: (
    projectId: string,
    event: React.PointerEvent<HTMLElement>,
    fromHandle: boolean
  ) => void;
  onRegisterHandleRef: (id: string, el: HTMLButtonElement | null) => void;
  onHandleKeyDown: (
    project: AssetProject,
    event: React.KeyboardEvent<HTMLButtonElement>
  ) => void;
  onHandleBlur: (projectId: string) => void;
  onNavigate?: () => void;
}

function AssetProjectTreeNode({
  project,
  childrenByParent,
  depth,
  pathname,
  collapsedIds,
  assetCountByProject,
  draggedId,
  dropTarget,
  grabbedId,
  onToggle,
  onNewAsset,
  onStartPointerDrag,
  onRegisterHandleRef,
  onHandleKeyDown,
  onHandleBlur,
  onNavigate,
}: AssetProjectTreeNodeProps) {
  const handleRef = useRef<HTMLButtonElement>(null);
  const children = childrenByParent.get(project.id) ?? [];
  const hasChildren = children.length > 0;
  const isExpanded = !collapsedIds.has(project.id);
  const href = buildAssetProjectHref(project);
  const isActive = extractAssetProjectIdFromPathname(pathname) === project.id;
  const name = projectDisplayName(project);
  const assetCount = assetCountByProject.get(project.id) ?? 0;
  const isBeingDragged = draggedId === project.id;
  const isGrabbed = grabbedId === project.id;

  useEffect(() => {
    onRegisterHandleRef(project.id, handleRef.current);
    return () => onRegisterHandleRef(project.id, null);
  }, [project.id, onRegisterHandleRef]);

  return (
    <li>
      <div
        data-tree-drop-id={project.id}
        onPointerDown={(e) => onStartPointerDrag(project.id, e, false)}
        className={`group flex items-center gap-0.5 rounded-md pe-1 transition-colors ${
          isActive
            ? "bg-secondary font-medium text-foreground"
            : "text-muted hover:bg-secondary/70 hover:text-foreground"
        } ${isBeingDragged ? "opacity-50" : ""} ${
          isGrabbed ? "ring-2 ring-primary" : ""
        } ${getDropRowClass(project.id, dropTarget)}`}
        style={{ paddingInlineStart: getRowIndent(depth) }}
      >
        {hasChildren ? (
          <button
            type="button"
            aria-label={`Toggle ${name} sub-projects`}
            aria-expanded={isExpanded}
            onClick={() => onToggle(project.id)}
            className="inline-flex size-6 shrink-0 items-center justify-center rounded text-muted hover:bg-secondary hover:text-foreground focus-visible:outline-2 focus-visible:outline-primary"
          >
            <Icon
              name="chevron-right"
              className={`size-3.5 transition-transform ${
                isExpanded ? "rotate-90" : ""
              }`}
            />
          </button>
        ) : (
          <span aria-hidden="true" className="size-6 shrink-0" />
        )}

        <Link
          href={href}
          draggable={false}
          onClick={onNavigate}
          aria-current={isActive ? "page" : undefined}
          className="flex min-w-0 flex-1 items-center gap-1.5 rounded py-1.5 text-sm focus-visible:outline-2 focus-visible:outline-primary"
        >
          {project.icon ? (
            <span className="inline-flex size-4 shrink-0 items-center justify-center text-sm leading-none">
              <ItemIcon
                icon={project.icon}
                imageClassName="size-4 rounded-sm"
                textClassName="leading-none"
                compactTextClassName="text-[10px] font-semibold leading-none"
              />
            </span>
          ) : (
            <Icon name="database" className="size-4 shrink-0 text-muted" />
          )}
          <span className="truncate">{name}</span>
        </Link>

        {assetCount > 0 && (
          <span
            className="shrink-0 px-1 text-[11px] tabular-nums text-muted group-focus-within:hidden group-hover:hidden"
            aria-label={`${assetCount} ${assetCount === 1 ? "asset" : "assets"}`}
          >
            {assetCount}
          </span>
        )}

        <button
          ref={handleRef}
          type="button"
          aria-label={`Reorder or nest ${name}`}
          aria-pressed={isGrabbed}
          title="Drag to reorder or nest"
          onPointerDown={(e) => {
            e.stopPropagation();
            onStartPointerDrag(project.id, e, true);
          }}
          onKeyDown={(e) => onHandleKeyDown(project, e)}
          onBlur={() => onHandleBlur(project.id)}
          className={`doc-drag-handle inline-flex size-6 shrink-0 cursor-grab items-center justify-center rounded text-muted transition-opacity hover:bg-secondary hover:text-foreground focus-visible:opacity-100 focus-visible:outline-2 focus-visible:outline-primary active:cursor-grabbing ${
            isGrabbed
              ? "opacity-100 text-primary"
              : "opacity-0 group-focus-within:opacity-100 group-hover:opacity-100"
          }`}
        >
          <Icon name="grip" className="size-3.5" />
        </button>

        <button
          type="button"
          aria-label={`New asset in ${name}`}
          title="New asset"
          onClick={() => onNewAsset(project.id)}
          className="inline-flex size-6 shrink-0 items-center justify-center rounded text-muted opacity-0 transition-opacity group-focus-within:opacity-100 group-hover:opacity-100 hover:bg-secondary hover:text-foreground focus-visible:opacity-100 focus-visible:outline-2 focus-visible:outline-primary"
        >
          <Icon name="plus" className="size-3.5" />
        </button>
      </div>

      {hasChildren && isExpanded && (
        <ul className="mt-0.5 space-y-0.5">
          {children.map((child) => (
            <AssetProjectTreeNode
              key={child.id}
              project={child}
              childrenByParent={childrenByParent}
              depth={depth + 1}
              pathname={pathname}
              collapsedIds={collapsedIds}
              assetCountByProject={assetCountByProject}
              draggedId={draggedId}
              dropTarget={dropTarget}
              grabbedId={grabbedId}
              onToggle={onToggle}
              onNewAsset={onNewAsset}
              onStartPointerDrag={onStartPointerDrag}
              onRegisterHandleRef={onRegisterHandleRef}
              onHandleKeyDown={onHandleKeyDown}
              onHandleBlur={onHandleBlur}
              onNavigate={onNavigate}
            />
          ))}
        </ul>
      )}
    </li>
  );
}

/** Collapsible Assets navigation section with nested projects and drag-and-drop reordering/nesting. */
export function AssetsSidebar({ onNavigate }: { onNavigate?: () => void }) {
  const listId = useId();
  const navRef = useRef<HTMLElement>(null);
  const pathname = usePathname();
  const router = useRouter();
  const { projects, assets, createProject, moveProject, openAssetDialog } =
    useAssets();

  const uiPrefs = useUiPrefs();
  const expanded = uiPrefs.assetsSectionExpanded ?? true;
  const collapsedIds = useMemo(
    () => new Set(uiPrefs.assetsCollapsedIds ?? []),
    [uiPrefs.assetsCollapsedIds]
  );
  const [userClosedOnPath, setUserClosedOnPath] = useState<{
    path: string;
    ids: Set<string>;
  }>({ path: "", ids: new Set() });
  const [announcement, setAnnouncement] = useState("");

  const isOverview = pathname === "/assets";
  const activeProjectId = extractAssetProjectIdFromPathname(pathname);

  const { roots, childrenByParent } = useMemo(
    () => buildAssetProjectTree(projects),
    [projects]
  );

  const assetCountByProject = useMemo(() => {
    const map = new Map<string, number>();
    for (const asset of assets) {
      map.set(asset.projectId, (map.get(asset.projectId) ?? 0) + 1);
    }
    return map;
  }, [assets]);

  const effectiveCollapsedIds = useMemo(() => {
    if (!activeProjectId) return collapsedIds;
    const manuallyClosed = isSameLogicalPathname(userClosedOnPath.path, pathname)
      ? userClosedOnPath.ids
      : null;
    const next = new Set(collapsedIds);
    let changed = false;
    for (const ancestor of getAssetProjectAncestors(projects, activeProjectId)) {
      if (ancestor.id === activeProjectId) continue;
      if (next.has(ancestor.id) && !manuallyClosed?.has(ancestor.id)) {
        next.delete(ancestor.id);
        changed = true;
      }
    }
    return changed ? next : collapsedIds;
  }, [activeProjectId, collapsedIds, pathname, projects, userClosedOnPath]);

  const announce = useCallback((message: string) => {
    setAnnouncement("");
    requestAnimationFrame(() => setAnnouncement(message));
  }, []);

  const expandProjectBranch = useCallback((id: string) => {
    updateUiPrefs((prev) => {
      const next = new Set(prev.assetsCollapsedIds ?? []);
      next.delete(id);
      return {
        ...prev,
        assetsSectionExpanded: true,
        assetsCollapsedIds: Array.from(next),
      };
    });
  }, []);

  const isProjectDescendant = useCallback(
    (candidateId: string, ancestorId: string) =>
      collectAssetProjectSubtree(projects, ancestorId).has(candidateId),
    [projects]
  );

  const {
    draggedId,
    dropTarget,
    grabbedId,
    registerHandleRef,
    handleStartPointerDrag,
    handleKeyboardReorder,
    handleHandleBlur,
    handleNavClickCapture,
  } = useSidebarTreeDrag({
    items: projects,
    roots,
    childrenByParent,
    navRef,
    rootLabel: "Assets",
    getLabel: projectDisplayName,
    isDescendant: isProjectDescendant,
    moveItem: moveProject,
    onExpandItem: expandProjectBranch,
    announce,
  });

  const handleToggle = (id: string) => {
    const nextCollapsed = !effectiveCollapsedIds.has(id);
    if (nextCollapsed) {
      const subtreeIds = collectAssetProjectSubtree(projects, id);
      updateUiPrefs((prev) => {
        const next = new Set(prev.assetsCollapsedIds ?? []);
        for (const pId of subtreeIds) next.add(pId);
        return { ...prev, assetsCollapsedIds: Array.from(next) };
      });
      setUserClosedOnPath((prev) => {
        const ids = new Set(
          isSameLogicalPathname(prev.path, pathname) ? prev.ids : []
        );
        for (const pId of subtreeIds) ids.add(pId);
        return { path: pathname, ids };
      });
      return;
    }

    updateUiPrefs((prev) => {
      const next = new Set(prev.assetsCollapsedIds ?? []);
      next.delete(id);
      return { ...prev, assetsCollapsedIds: Array.from(next) };
    });
    setUserClosedOnPath((prev) => {
      const ids = new Set(
        isSameLogicalPathname(prev.path, pathname) ? prev.ids : []
      );
      ids.delete(id);
      return { path: pathname, ids };
    });
  };

  const handleCreate = () => {
    const proj = createProject();
    updateUiPrefs((prev) => ({ ...prev, assetsSectionExpanded: true }));
    onNavigate?.();
    router.push(buildAssetProjectHref(proj));
  };

  const handleNewAsset = (projectId: string) => {
    onNavigate?.();
    openAssetDialog({ mode: "new", projectId });
  };

  return (
    <nav
      ref={navRef}
      aria-label="Assets"
      onClickCapture={handleNavClickCapture}
      className="px-3 pb-3"
    >
      <div
        className={`flex items-center gap-1 rounded-md px-1 py-1 transition-colors ${
          isOverview ? "bg-secondary" : ""
        }`}
      >
        <button
          type="button"
          aria-label="Toggle Assets categories"
          aria-expanded={expanded}
          aria-controls={listId}
          onClick={() =>
            updateUiPrefs((prev) => ({
              ...prev,
              assetsSectionExpanded: !(prev.assetsSectionExpanded ?? true),
            }))
          }
          className="inline-flex size-7 shrink-0 items-center justify-center rounded-md text-muted transition-colors hover:bg-secondary hover:text-foreground focus-visible:outline-2 focus-visible:outline-primary"
        >
          <Icon
            name="chevron-right"
            className={`size-4 transition-transform ${expanded ? "rotate-90" : ""}`}
          />
        </button>

        <Link
          href="/assets"
          onClick={onNavigate}
          aria-current={isOverview ? "page" : undefined}
          className="min-w-0 flex-1 truncate rounded-md px-1.5 py-1 text-sm font-semibold text-foreground transition-colors hover:bg-secondary focus-visible:outline-2 focus-visible:outline-primary"
        >
          Assets
        </Link>

        <button
          type="button"
          aria-label="New asset category"
          onClick={() => handleCreate()}
          className="inline-flex size-7 shrink-0 items-center justify-center rounded-md text-muted transition-colors hover:bg-secondary hover:text-foreground focus-visible:outline-2 focus-visible:outline-primary"
        >
          <Icon name="plus" className="size-4" />
        </button>
      </div>

      {expanded && (
        <ul id={listId} className="mt-1 space-y-0.5">
          {draggedId && (
            <li
              data-tree-root-top
              aria-hidden="true"
              className={`h-2 rounded-sm transition-colors ${
                dropTarget?.type === "root" && dropTarget.position === "start"
                  ? "border-t-2 border-primary bg-primary/10"
                  : ""
              }`}
            />
          )}

          {roots.length === 0 ? (
            <li className="ps-10 pe-3 py-1.5 text-xs text-muted">
              No categories yet
            </li>
          ) : (
            roots.map((project) => (
              <AssetProjectTreeNode
                key={project.id}
                project={project}
                childrenByParent={childrenByParent}
                depth={0}
                pathname={pathname}
                collapsedIds={effectiveCollapsedIds}
                assetCountByProject={assetCountByProject}
                draggedId={draggedId}
                dropTarget={dropTarget}
                grabbedId={grabbedId}
                onToggle={handleToggle}
                onNewAsset={handleNewAsset}
                onStartPointerDrag={handleStartPointerDrag}
                onRegisterHandleRef={registerHandleRef}
                onHandleKeyDown={handleKeyboardReorder}
                onHandleBlur={handleHandleBlur}
                onNavigate={onNavigate}
              />
            ))
          )}

          {draggedId && (
            <li
              data-tree-root-bottom
              aria-hidden="true"
              className={`h-3 rounded-sm transition-colors ${
                dropTarget?.type === "root" && dropTarget.position === "end"
                  ? "border-b-2 border-primary bg-primary/10"
                  : ""
              }`}
            />
          )}
        </ul>
      )}

      <span role="status" aria-live="polite" className="sr-only">
        {announcement}
      </span>
    </nav>
  );
}
