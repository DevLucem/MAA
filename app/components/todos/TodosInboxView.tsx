"use client";

import { useSearchParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Icon } from "../../assets/icons";
import { extractEntityId } from "../../lib/entity-urls";
import { useTodos } from "../../lib/todos-store";
import {
  getSectionAncestors,
  sortTodoTasks,
  type TodoSortBy,
  type TodoTask,
  type TodoViewLayout,
} from "../../lib/todos-utils";
import { useTodayIsoDate } from "../../lib/use-client-date";
import { TodoSectionsPanel, useCopyLinkFeedback } from "./TodoSectionsPanel";
import { buildSubtasksMap } from "./TodoSharedBlocks";
import { TodoTaskRow } from "./TodoTaskRow";
import { TodoViewHeader } from "./TodoViewHeader";

/** Todoist-style Inbox view with sections, nested sub-sections, List & Board layouts, and drag-and-drop. */
export function TodosInboxView() {
  const searchParams = useSearchParams();
  const rawSectionParam = searchParams.get("section");
  const focusedSectionId = rawSectionParam
    ? extractEntityId(rawSectionParam) || null
    : null;
  const todayIso = useTodayIsoDate() ?? "";
  const { hydrated, sections, tasks, updateSection } = useTodos();

  const [layout, setLayout] = useState<TodoViewLayout>("list");
  const [sortBy, setSortBy] = useState<TodoSortBy>("manual");
  const [showCompleted, setShowCompleted] = useState(false);

  const sectionRefs = useRef<Map<string, HTMLElement>>(new Map());
  const lastScrolledFocusRef = useRef<string | null>(null);
  const { copiedFeedback, copyStatusMessage, copyLink } =
    useCopyLinkFeedback();

  const setSectionRef = useCallback((id: string, el: HTMLElement | null) => {
    if (el) sectionRefs.current.set(id, el);
    else sectionRefs.current.delete(id);
  }, []);

  const subtasksByParent = useMemo(() => buildSubtasksMap(tasks), [tasks]);

  const inboxSections = useMemo(
    () =>
      sections
        .filter((s) => s.projectId === null)
        .sort(
          (a, b) => a.order - b.order || a.createdAt.localeCompare(b.createdAt)
        ),
    [sections]
  );

  // Expand ancestors and scroll a ?section= deep link into view once hydrated.
  useEffect(() => {
    if (!hydrated || !focusedSectionId) return;
    const target = inboxSections.find((s) => s.id === focusedSectionId);
    if (!target) return;
    for (const anc of getSectionAncestors(inboxSections, target.id)) {
      if (anc.collapsed) {
        updateSection(anc.id, { collapsed: false });
      }
    }
    const focusKey = `inbox:${target.id}`;
    if (lastScrolledFocusRef.current === focusKey) return;
    lastScrolledFocusRef.current = focusKey;
    const frame = requestAnimationFrame(() => {
      const el = sectionRefs.current.get(target.id);
      if (!el) return;
      const reducedMotion = window.matchMedia(
        "(prefers-reduced-motion: reduce)"
      ).matches;
      el.scrollIntoView({
        behavior: reducedMotion ? "auto" : "smooth",
        block: "nearest",
      });
    });
    return () => cancelAnimationFrame(frame);
  }, [focusedSectionId, hydrated, inboxSections, updateSection]);

  const { openCount, unsectionedOpen, tasksBySection, completedTasks } =
    useMemo(() => {
      const inboxTop = tasks.filter(
        (t) => !t.parentId && t.projectId === null
      );
      const openTop = inboxTop.filter((t) => !t.completed);
      const doneTop = inboxTop
        .filter((t) => t.completed)
        .sort((a, b) =>
          (b.completedAt ?? b.updatedAt).localeCompare(
            a.completedAt ?? a.updatedAt
          )
        );

      const sectionIds = new Set(inboxSections.map((s) => s.id));
      const unsec: TodoTask[] = [];
      const bySec = new Map<string, TodoTask[]>();
      for (const sec of inboxSections) bySec.set(sec.id, []);

      for (const task of openTop) {
        if (task.sectionId && sectionIds.has(task.sectionId)) {
          bySec.get(task.sectionId)!.push(task);
        } else {
          unsec.push(task);
        }
      }

      for (const [secId, list] of bySec.entries()) {
        bySec.set(secId, sortTodoTasks(list, sortBy));
      }

      return {
        openCount: openTop.length,
        unsectionedOpen: sortTodoTasks(unsec, sortBy),
        tasksBySection: bySec,
        completedTasks: doneTop,
      };
    }, [inboxSections, sortBy, tasks]);

  if (!hydrated) {
    return (
      <div className="mx-auto max-w-3xl px-4 py-6 text-sm text-muted sm:px-8">
        Loading…
      </div>
    );
  }

  const canManualReorder = sortBy === "manual";
  const emptyListFallback =
    openCount === 0 && inboxSections.length === 0 ? (
      <div className="rounded-xl border border-dashed border-border bg-surface/60 px-6 py-10 text-center">
        <Icon name="inbox" className="mx-auto size-9 text-primary/80" />
        <p className="mt-3 text-sm font-semibold text-foreground">
          Your Inbox is clear
        </p>
        <p className="mt-1 text-xs text-muted">
          Capture quick thoughts here before organizing them into sections or
          projects.
        </p>
      </div>
    ) : undefined;

  return (
    <div
      className={`mx-auto space-y-6 px-4 py-6 sm:px-8 lg:px-12 ${
        layout === "board" ? "max-w-6xl" : "max-w-3xl"
      }`}
    >
      <TodoViewHeader
        title="Inbox"
        count={openCount}
        layout={layout}
        onLayoutChange={setLayout}
        sortBy={sortBy}
        onSortChange={setSortBy}
        showCompleted={showCompleted}
        onShowCompletedChange={setShowCompleted}
      />

      <span role="status" className="sr-only">
        {copyStatusMessage}
      </span>

      <TodoSectionsPanel
        projectId={null}
        project={null}
        layout={layout}
        canManualReorder={canManualReorder}
        sections={inboxSections}
        unsectionedTasks={unsectionedOpen}
        tasksBySection={tasksBySection}
        subtasksByParent={subtasksByParent}
        todayIso={todayIso}
        focusedSectionId={focusedSectionId}
        setSectionRef={setSectionRef}
        copiedFeedback={copiedFeedback}
        onCopyLink={copyLink}
        emptyListFallback={emptyListFallback}
      />

      {layout === "list" && showCompleted && completedTasks.length > 0 && (
        <section
          aria-label="Completed Inbox tasks"
          className="space-y-1 pt-4"
        >
          <h2 className="border-b border-border pb-1.5 text-xs font-semibold tracking-wider text-muted uppercase">
            Completed ({completedTasks.length})
          </h2>
          <div>
            {completedTasks.map((task) => (
              <TodoTaskRow
                key={task.id}
                task={task}
                showSection
                todayIso={todayIso}
                subtasks={subtasksByParent.get(task.id) ?? []}
              />
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
