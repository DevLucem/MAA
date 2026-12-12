"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import type React from "react";
import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { Icon } from "../assets/icons";
import {
  buildTodoProjectSlugHref,
  extractTodoProjectIdFromPathname,
  isSameLogicalPathname,
} from "../lib/entity-urls";
import { useTodos } from "../lib/todos-store";
import {
  buildProjectTree,
  collectProjectSubtree,
  getProjectAncestors,
  projectDisplayName,
  type TodoProject,
} from "../lib/todos-utils";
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

interface ProjectTreeNodeProps {
  project: TodoProject;
  childrenByParent: Map<string, TodoProject[]>;
  depth: number;
  pathname: string;
  collapsedIds: Set<string>;
  countByProject: Map<string, number>;
  draggedId: string | null;
  dropTarget: MoveTreeTarget | null;
  grabbedId: string | null;
  onToggle: (id: string) => void;
  onAddTask: (projectId: string) => void;
  onStartPointerDrag: (
    projectId: string,
    event: React.PointerEvent<HTMLElement>,
    fromHandle: boolean
  ) => void;
  onRegisterHandleRef: (id: string, el: HTMLButtonElement | null) => void;
  onHandleKeyDown: (
    project: TodoProject,
    event: React.KeyboardEvent<HTMLButtonElement>
  ) => void;
  onHandleBlur: (projectId: string) => void;
  onNavigate?: () => void;
}

function ProjectTreeNode({
  project,
  childrenByParent,
  depth,
  pathname,
  collapsedIds,
  countByProject,
  draggedId,
  dropTarget,
  grabbedId,
  onToggle,
  onAddTask,
  onStartPointerDrag,
  onRegisterHandleRef,
  onHandleKeyDown,
  onHandleBlur,
  onNavigate,
}: ProjectTreeNodeProps) {
  const handleRef = useRef<HTMLButtonElement>(null);
  const children = childrenByParent.get(project.id) ?? [];
  const hasChildren = children.length > 0;
  const isExpanded = !collapsedIds.has(project.id);
  const href = buildTodoProjectSlugHref(project);
  const isActive = extractTodoProjectIdFromPathname(pathname) === project.id;
  const name = projectDisplayName(project);
  const count = countByProject.get(project.id) ?? 0;
  const isBeingDragged = draggedId === project.id;
  const isGrabbed = grabbedId === project.id;

  useEffect(() => {
    onRegisterHandleRef(project.id, handleRef.current);
    return () => onRegisterHandleRef(project.id, null);
  }, [onRegisterHandleRef, project.id]);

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
            <span
              aria-hidden="true"
              className="inline-flex size-4 shrink-0 items-center justify-center"
              style={{ color: `var(--notion-${project.color})` }}
            >
              <Icon name="hash" className="size-3.5" />
            </span>
          )}
          <span className="truncate">{name}</span>
          {project.favorite && (
            <span
              aria-label="Favorite"
              className="inline-flex shrink-0 items-center"
              style={{ color: "var(--notion-yellow)" }}
            >
              <Icon name="star-solid" className="size-3" />
            </span>
          )}
        </Link>

        {count > 0 && (
          <span
            className="shrink-0 px-1 text-[11px] tabular-nums text-muted group-focus-within:hidden group-hover:hidden"
            aria-label={`${count} open ${count === 1 ? "task" : "tasks"}`}
          >
            {count}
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
          aria-label={`Add task to ${name}`}
          title="Add task"
          onClick={() => onAddTask(project.id)}
          className="inline-flex size-6 shrink-0 items-center justify-center rounded text-muted opacity-0 transition-opacity group-focus-within:opacity-100 group-hover:opacity-100 hover:bg-secondary hover:text-foreground focus-visible:opacity-100 focus-visible:outline-2 focus-visible:outline-primary"
        >
          <Icon name="plus" className="size-3.5" />
        </button>
      </div>

      {hasChildren && isExpanded && (
        <ul className="mt-0.5 space-y-0.5">
          {children.map((child) => (
            <ProjectTreeNode
              key={child.id}
              project={child}
              childrenByParent={childrenByParent}
              depth={depth + 1}
              pathname={pathname}
              collapsedIds={collapsedIds}
              countByProject={countByProject}
              draggedId={draggedId}
              dropTarget={dropTarget}
              grabbedId={grabbedId}
              onToggle={onToggle}
              onAddTask={onAddTask}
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

/** Collapsible Todoist-style Todos navigation section with Inbox and nested drag-and-drop projects. */
export function TodosSidebar({ onNavigate }: { onNavigate?: () => void }) {
  const listId = useId();
  const navRef = useRef<HTMLElement>(null);
  const pathname = usePathname();
  const {
    projects,
    inboxCount,
    todayCount,
    overdueCount,
    countByProject,
    moveProject,
    openQuickAdd,
    openProjectDialog,
  } = useTodos();

  const uiPrefs = useUiPrefs();
  const expanded = uiPrefs.todosSectionExpanded ?? true;
  const collapsedIds = useMemo(
    () => new Set(uiPrefs.todosCollapsedIds ?? []),
    [uiPrefs.todosCollapsedIds]
  );
  const [userClosedOnPath, setUserClosedOnPath] = useState<{
    path: string;
    ids: Set<string>;
  }>({ path: "", ids: new Set() });
  const [announcement, setAnnouncement] = useState("");

  const isTodosHome = pathname === "/todos";
  const isInbox = pathname === "/todos/inbox";
  const isTodosRoute =
    pathname === "/todos" || pathname.startsWith("/todos/");
  const activeProjectId = extractTodoProjectIdFromPathname(pathname);

  const { roots, childrenByParent } = useMemo(
    () => buildProjectTree(projects),
    [projects]
  );

  // Keep the active project's ancestors open unless manually collapsed on this route.
  const effectiveCollapsedIds = useMemo(() => {
    if (!activeProjectId) return collapsedIds;
    const manuallyClosed = isSameLogicalPathname(userClosedOnPath.path, pathname)
      ? userClosedOnPath.ids
      : null;
    const next = new Set(collapsedIds);
    let changed = false;
    for (const ancestor of getProjectAncestors(projects, activeProjectId)) {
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
      const next = new Set(prev.todosCollapsedIds ?? []);
      next.delete(id);
      return {
        ...prev,
        todosSectionExpanded: true,
        todosCollapsedIds: Array.from(next),
      };
    });
  }, []);

  const isProjectDescendant = useCallback(
    (candidateId: string, ancestorId: string) =>
      collectProjectSubtree(projects, ancestorId).has(candidateId),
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
    rootLabel: "Todos",
    getLabel: projectDisplayName,
    isDescendant: isProjectDescendant,
    moveItem: moveProject,
    onExpandItem: expandProjectBranch,
    announce,
  });

  const handleToggleProjectBranch = (id: string) => {
    const nextCollapsed = !effectiveCollapsedIds.has(id);
    if (nextCollapsed) {
      const subtreeIds = collectProjectSubtree(projects, id);
      updateUiPrefs((prev) => {
        const next = new Set(prev.todosCollapsedIds ?? []);
        for (const projId of subtreeIds) next.add(projId);
        return { ...prev, todosCollapsedIds: Array.from(next) };
      });
      setUserClosedOnPath((prev) => {
        const ids = new Set(
          isSameLogicalPathname(prev.path, pathname) ? prev.ids : []
        );
        for (const projId of subtreeIds) ids.add(projId);
        return { path: pathname, ids };
      });
      return;
    }

    updateUiPrefs((prev) => {
      const next = new Set(prev.todosCollapsedIds ?? []);
      next.delete(id);
      return { ...prev, todosCollapsedIds: Array.from(next) };
    });
    setUserClosedOnPath((prev) => {
      const ids = new Set(
        isSameLogicalPathname(prev.path, pathname) ? prev.ids : []
      );
      ids.delete(id);
      return { path: pathname, ids };
    });
  };

  return (
    <nav
      ref={navRef}
      aria-label="Todos"
      onClickCapture={handleNavClickCapture}
      className="px-3 pb-3"
    >
      <div
        className={`flex items-center gap-1 rounded-md px-1 py-1 transition-colors ${
          isTodosHome || (!expanded && isTodosRoute) ? "bg-secondary" : ""
        }`}
      >
        <button
          type="button"
          aria-label="Toggle Todos section"
          aria-expanded={expanded}
          aria-controls={listId}
          onClick={() =>
            updateUiPrefs((prev) => ({
              ...prev,
              todosSectionExpanded: !(prev.todosSectionExpanded ?? true),
            }))
          }
          className="inline-flex size-7 shrink-0 items-center justify-center rounded-md text-muted transition-colors hover:bg-secondary hover:text-foreground focus-visible:outline-2 focus-visible:outline-primary"
        >
          <Icon
            name="chevron-right"
            className={`size-4 transition-transform ${
              expanded ? "rotate-90" : ""
            }`}
          />
        </button>

        <Link
          href="/todos"
          onClick={onNavigate}
          aria-current={
            isTodosHome || (!expanded && isTodosRoute) ? "page" : undefined
          }
          className="min-w-0 flex-1 truncate rounded-md px-1.5 py-1 text-sm font-semibold text-foreground transition-colors hover:bg-secondary focus-visible:outline-2 focus-visible:outline-primary"
        >
          Todos
        </Link>

        {todayCount > 0 && (
          <span
            aria-label={`${todayCount} due today${overdueCount > 0 ? ` (${overdueCount} overdue)` : ""}`}
            className={`shrink-0 px-1 text-[11px] tabular-nums ${
              overdueCount > 0 ? "font-medium text-danger" : "text-muted"
            }`}
          >
            {todayCount}
          </span>
        )}

        <button
          type="button"
          aria-label="New project"
          title="New project"
          onClick={() => {
            updateUiPrefs((prev) => ({ ...prev, todosSectionExpanded: true }));
            onNavigate?.();
            openProjectDialog({ mode: "create" });
          }}
          className="inline-flex size-7 shrink-0 items-center justify-center rounded-md text-muted transition-colors hover:bg-secondary hover:text-foreground focus-visible:outline-2 focus-visible:outline-primary"
        >
          <Icon name="plus" className="size-4" />
        </button>
      </div>

      {expanded && (
        <ul id={listId} className="mt-1 space-y-0.5">
          <li>
            <div
              className={`group flex items-center gap-0.5 rounded-md pe-1 transition-colors ${
                isInbox
                  ? "bg-secondary font-medium text-foreground"
                  : "text-muted hover:bg-secondary/70 hover:text-foreground"
              }`}
              style={{ paddingInlineStart: getRowIndent(0) }}
            >
              <span aria-hidden="true" className="size-6 shrink-0" />

              <Link
                href="/todos/inbox"
                onClick={onNavigate}
                aria-current={isInbox ? "page" : undefined}
                className="flex min-w-0 flex-1 items-center gap-1.5 rounded py-1.5 text-sm focus-visible:outline-2 focus-visible:outline-primary"
              >
                <Icon
                  name="inbox"
                  className={`size-4 shrink-0 ${
                    isInbox ? "text-primary" : "text-muted"
                  }`}
                />
                <span className="truncate">Inbox</span>
              </Link>

              {inboxCount > 0 && (
                <span
                  className="shrink-0 px-1 text-[11px] tabular-nums text-muted group-focus-within:hidden group-hover:hidden"
                  aria-label={`${inboxCount} open ${inboxCount === 1 ? "task" : "tasks"}`}
                >
                  {inboxCount}
                </span>
              )}

              <button
                type="button"
                aria-label="Add task to Inbox"
                title="Add task"
                onClick={() => {
                  onNavigate?.();
                  openQuickAdd({ defaultProjectId: null });
                }}
                className="inline-flex size-6 shrink-0 items-center justify-center rounded text-muted opacity-0 transition-opacity group-focus-within:opacity-100 group-hover:opacity-100 hover:bg-secondary hover:text-foreground focus-visible:opacity-100 focus-visible:outline-2 focus-visible:outline-primary"
              >
                <Icon name="plus" className="size-3.5" />
              </button>
            </div>
          </li>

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

          {roots.map((project) => (
            <ProjectTreeNode
              key={project.id}
              project={project}
              childrenByParent={childrenByParent}
              depth={0}
              pathname={pathname}
              collapsedIds={effectiveCollapsedIds}
              countByProject={countByProject}
              draggedId={draggedId}
              dropTarget={dropTarget}
              grabbedId={grabbedId}
              onToggle={handleToggleProjectBranch}
              onAddTask={(projectId) => {
                onNavigate?.();
                openQuickAdd({ defaultProjectId: projectId });
              }}
              onStartPointerDrag={handleStartPointerDrag}
              onRegisterHandleRef={registerHandleRef}
              onHandleKeyDown={handleKeyboardReorder}
              onHandleBlur={handleHandleBlur}
              onNavigate={onNavigate}
            />
          ))}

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
