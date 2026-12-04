"use client";

import Link from "next/link";
import {
  type FormEvent,
  type KeyboardEvent,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from "react";
import { Icon } from "../../assets/icons";
import { formatPlainDate, todayPlainDate } from "../../lib/database-types";
import type {
  RoutineConfig,
  RoutineItem,
} from "../../lib/docs-utils";
import { markdownToPreviewText } from "../../lib/rich-markdown";
import { useTodos } from "../../lib/todos-store";
import {
  addDaysIso,
  buildTodoInboxHref,
  buildTodoProjectHref,
  collectSectionSubtree,
  computeNextRecurrenceDate,
  flattenProjectTree,
  flattenSectionTree,
  formatRecurrenceLabel,
  formatTodoDueLabel,
  getDefaultDueDateForRecurrence,
  getNextWeekendIso,
  getNextWeekMondayIso,
  getSectionPathLabel,
  PRIORITY_META,
  projectDisplayName,
  type TodoProject,
  type TodoRecurrence,
  type TodoSection,
  type TodoTask,
} from "../../lib/todos-utils";
import { useTodayIsoDate } from "../../lib/use-client-date";
import { useDismissible } from "../../lib/use-dismissible";
import { isImeConfirming } from "../editor/block-tree";
import { ItemIcon } from "../ItemIcon";
import { RichLinkText } from "../RichLinkText";
import { TodoRecurrenceControl } from "./TodoRecurrenceControl";

export interface InlineRoutineBlockProps {
  config?: RoutineConfig;
  label?: string;
  onUpdate: (next: RoutineConfig, label?: string) => void;
}

interface ResolvedRoutineTask {
  task: TodoTask;
  project?: TodoProject;
  section?: TodoSection;
  directItem: boolean;
  onNextOccurrence: boolean;
}

function getRoutineItemKey(item: RoutineItem): string {
  if (item.kind === "task") return `task:${item.taskId}`;
  if (item.kind === "project") return `project:${item.projectId}`;
  return `section:${item.projectId}:${item.sectionId}`;
}

/**
 * Scheduled multi-source Routine block for Docs.
 * Aggregates individual tasks, project sections, and entire Todo projects across the workspace;
 * removes completed non-recurring tasks completely, keeps recurring tasks on their next occurrence,
 * and marks the routine done automatically only when all tasks are completed.
 */
export function InlineRoutineBlock({
  config,
  label = "",
  onUpdate,
}: InlineRoutineBlockProps) {
  const {
    projects,
    sections,
    activeTasks,
    getProject,
    toggleTaskComplete,
    openTaskModal,
  } = useTodos();

  const clientTodayIso = useTodayIsoDate();
  const todayIso = clientTodayIso ?? formatPlainDate(todayPlainDate());

  const titleInputId = useId();
  const searchInputId = useId();
  const projectSelectId = useId();
  const sectionSelectId = useId();

  const effectiveConfig = useMemo<RoutineConfig>(
    () => config ?? { items: [] },
    [config]
  );

  const [scheduleOpen, setScheduleOpen] = useState(false);
  const [sourcePickerOpen, setSourcePickerOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [searchFocused, setSearchFocused] = useState(false);
  const [highlightedSearchIdx, setHighlightedSearchIdx] = useState(0);

  const flattenedProjects = useMemo(
    () => flattenProjectTree(projects),
    [projects]
  );

  const [selectedSourceProjectId, setSelectedSourceProjectId] = useState<string>(
    () => flattenedProjects[0]?.project.id ?? "inbox"
  );
  const [selectedSourceSectionId, setSelectedSourceSectionId] = useState("");

  const scheduleWrapRef = useRef<HTMLDivElement>(null);
  const searchWrapRef = useRef<HTMLDivElement>(null);

  useDismissible(scheduleOpen, [scheduleWrapRef], () => setScheduleOpen(false));
  useDismissible(searchFocused, [searchWrapRef], () => setSearchFocused(false));

  const effectiveSourceProjectId =
    selectedSourceProjectId === "inbox" ||
    projects.some((p) => p.id === selectedSourceProjectId)
      ? selectedSourceProjectId
      : (flattenedProjects[0]?.project.id ?? "inbox");

  const sourceProjectSections = useMemo(
    () =>
      flattenSectionTree(
        sections.filter((s) =>
          effectiveSourceProjectId === "inbox"
            ? s.projectId === null
            : s.projectId === effectiveSourceProjectId
        )
      ),
    [effectiveSourceProjectId, sections]
  );

  const effectiveSourceSectionId = sourceProjectSections.some(
    ({ section: s }) => s.id === selectedSourceSectionId
  )
    ? selectedSourceSectionId
    : "";

  const sectionById = useMemo(
    () => new Map(sections.map((s) => [s.id, s])),
    [sections]
  );
  const taskById = useMemo(
    () => new Map(activeTasks.map((t) => [t.id, t])),
    [activeTasks]
  );

  const subtasksCountByParent = useMemo(() => {
    const map = new Map<string, { total: number; done: number }>();
    for (const t of activeTasks) {
      if (!t.parentId) continue;
      const entry = map.get(t.parentId) ?? { total: 0, done: 0 };
      entry.total += 1;
      if (t.completed) entry.done += 1;
      map.set(t.parentId, entry);
    }
    return map;
  }, [activeTasks]);

  const isRecurringTaskOnNextOccurrence = (
    task: TodoTask,
    cfg: RoutineConfig
  ): boolean => {
    if (!task.recurrence || !task.dueDate || !todayIso) return false;
    if (task.dueDate <= todayIso) return false;
    const recordedDue = cfg.completedOccurrences?.[task.id];
    const completedToday = task.lastCompletedDate === todayIso;
    return recordedDue === task.dueDate || completedToday;
  };

  // Resolve all active & next-occurrence tasks from configured items
  const {
    pendingTasks,
    nextOccurrenceTasks,
    activeTaskIds,
    completedNonRecurringToPrune,
  } = useMemo(() => {
    const removedSet = new Set(effectiveConfig.removedTaskIds ?? []);
    const directIds = new Set(
      effectiveConfig.items
        .filter((it): it is Extract<RoutineItem, { kind: "task" }> => it.kind === "task")
        .map((it) => it.taskId)
    );

    const seenIds = new Set<string>();
    const pending: ResolvedRoutineTask[] = [];
    const nextOcc: ResolvedRoutineTask[] = [];
    const toPruneIds = new Set<string>();

    const considerTask = (task: TodoTask) => {
      if (seenIds.has(task.id)) return;

      if (!task.recurrence) {
        if (removedSet.has(task.id)) {
          if (directIds.has(task.id)) {
            toPruneIds.add(task.id);
          }
          return;
        }
        if (task.completed) {
          toPruneIds.add(task.id);
          return;
        }
      }

      seenIds.add(task.id);
      const proj = task.projectId ? getProject(task.projectId) : undefined;
      const sec = task.sectionId ? sectionById.get(task.sectionId) : undefined;
      const onNext = isRecurringTaskOnNextOccurrence(task, effectiveConfig);
      const entry: ResolvedRoutineTask = {
        task,
        project: proj,
        section: sec,
        directItem: directIds.has(task.id),
        onNextOccurrence: onNext,
      };
      if (onNext) {
        nextOcc.push(entry);
      } else {
        pending.push(entry);
      }
    };

    for (const item of effectiveConfig.items) {
      if (item.kind === "task") {
        const t = taskById.get(item.taskId);
        if (t) {
          considerTask(t);
        }
      } else if (item.kind === "section") {
        const targetProjId = item.projectId === "inbox" ? null : item.projectId;
        const containerSecs = sections.filter(
          (s) => s.projectId === targetProjId
        );
        const subtreeIds = collectSectionSubtree(containerSecs, item.sectionId);
        const sectionTasks = activeTasks
          .filter(
            (t) =>
              !t.parentId &&
              t.projectId === targetProjId &&
              Boolean(t.sectionId && subtreeIds.has(t.sectionId))
          )
          .sort((a, b) => a.order - b.order);
        for (const t of sectionTasks) {
          considerTask(t);
        }
      } else if (item.kind === "project") {
        const projTasks = activeTasks
          .filter((t) =>
            !t.parentId &&
            (item.projectId === "inbox"
              ? t.projectId === null
              : t.projectId === item.projectId)
          )
          .sort((a, b) => a.order - b.order);
        for (const t of projTasks) {
          considerTask(t);
        }
      }
    }

    return {
      pendingTasks: pending,
      nextOccurrenceTasks: nextOcc,
      activeTaskIds: seenIds,
      completedNonRecurringToPrune: Array.from(toPruneIds),
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeTasks, effectiveConfig, getProject, sectionById, taskById, todayIso]);

  const completedInCycleCount =
    (effectiveConfig.completedCountInCycle ?? 0) + nextOccurrenceTasks.length;
  const totalInCycleCount = pendingTasks.length + completedInCycleCount;

  const isRoutineDone =
    pendingTasks.length === 0 &&
    (completedInCycleCount > 0 || Boolean(effectiveConfig.completedAt));

  // Keep config synchronized if tasks are completed or reopened externally (e.g. from /todos or task modal)
  useEffect(() => {
    const needsPrune = completedNonRecurringToPrune.length > 0;
    const shouldReopenCompleted =
      pendingTasks.length > 0 && Boolean(effectiveConfig.completedAt);
    const shouldMarkDone =
      pendingTasks.length === 0 &&
      completedInCycleCount > 0 &&
      (effectiveConfig.recurrence
        ? effectiveConfig.lastCompletedDate !== todayIso &&
          (!effectiveConfig.dueDate || effectiveConfig.dueDate <= todayIso)
        : !effectiveConfig.completedAt);

    if (!needsPrune && !shouldReopenCompleted && !shouldMarkDone) return;

    const pruneSet = new Set(completedNonRecurringToPrune);
    const nextItems = needsPrune
      ? effectiveConfig.items.filter(
          (it) => !(it.kind === "task" && pruneSet.has(it.taskId))
        )
      : effectiveConfig.items;

    const existingRemoved = new Set(effectiveConfig.removedTaskIds ?? []);
    let newlyRemovedCount = 0;
    for (const id of completedNonRecurringToPrune) {
      if (!existingRemoved.has(id)) {
        existingRemoved.add(id);
        newlyRemovedCount += 1;
      }
    }

    const nextConfig: RoutineConfig = {
      ...effectiveConfig,
      items: nextItems,
      ...(existingRemoved.size > 0
        ? { removedTaskIds: Array.from(existingRemoved) }
        : {}),
      completedCountInCycle:
        (effectiveConfig.completedCountInCycle ?? 0) + newlyRemovedCount,
    };

    if (shouldReopenCompleted) {
      delete nextConfig.completedAt;
    } else if (pendingTasks.length === 0 && (completedInCycleCount > 0 || newlyRemovedCount > 0)) {
      if (nextConfig.recurrence) {
        if (
          nextConfig.lastCompletedDate !== todayIso &&
          (!nextConfig.dueDate || nextConfig.dueDate <= todayIso)
        ) {
          nextConfig.dueDate = computeNextRecurrenceDate(
            nextConfig.dueDate ?? todayIso,
            nextConfig.recurrence,
            todayIso
          );
          nextConfig.lastCompletedDate = todayIso;
        }
      } else if (!nextConfig.completedAt) {
        nextConfig.completedAt = new Date().toISOString();
        nextConfig.lastCompletedDate = todayIso;
      }
    }

    onUpdate(nextConfig);
  }, [
    completedInCycleCount,
    completedNonRecurringToPrune,
    effectiveConfig,
    onUpdate,
    pendingTasks.length,
    todayIso,
  ]);

  const applyRoutineCompletionIfAllDone = (
    draft: RoutineConfig,
    remainingPending: number
  ): RoutineConfig => {
    const updated: RoutineConfig = { ...draft };
    if (remainingPending > 0) {
      delete updated.completedAt;
      return updated;
    }
    if (updated.recurrence) {
      updated.dueDate = computeNextRecurrenceDate(
        updated.dueDate ?? todayIso,
        updated.recurrence,
        todayIso
      );
      updated.lastCompletedDate = todayIso;
      delete updated.completedAt;
    } else {
      updated.completedAt = new Date().toISOString();
      updated.lastCompletedDate = todayIso;
    }
    return updated;
  };

  const handleCompleteTask = (entry: ResolvedRoutineTask) => {
    const { task } = entry;
    const remainingPending = Math.max(0, pendingTasks.length - 1);

    if (task.recurrence) {
      const nextTaskDue = computeNextRecurrenceDate(
        task.dueDate ?? todayIso,
        task.recurrence,
        todayIso
      );
      toggleTaskComplete(task.id);
      const nextOccurrences = {
        ...(effectiveConfig.completedOccurrences ?? {}),
        [task.id]: nextTaskDue,
      };
      const draft: RoutineConfig = {
        ...effectiveConfig,
        completedOccurrences: nextOccurrences,
      };
      onUpdate(applyRoutineCompletionIfAllDone(draft, remainingPending));
      return;
    }

    // Non-recurring task: mark completed in Todos AND remove completely from this routine
    toggleTaskComplete(task.id);
    const removedSet = new Set(effectiveConfig.removedTaskIds ?? []);
    removedSet.add(task.id);
    const nextItems = effectiveConfig.items.filter(
      (it) => !(it.kind === "task" && it.taskId === task.id)
    );
    const draft: RoutineConfig = {
      ...effectiveConfig,
      items: nextItems,
      removedTaskIds: Array.from(removedSet),
      completedCountInCycle: (effectiveConfig.completedCountInCycle ?? 0) + 1,
    };
    onUpdate(applyRoutineCompletionIfAllDone(draft, remainingPending));
  };

  const handleAddItem = (newItem: RoutineItem) => {
    const newKey = getRoutineItemKey(newItem);
    const exists = effectiveConfig.items.some(
      (it) => getRoutineItemKey(it) === newKey
    );

    const nextRemoved =
      newItem.kind === "task" && effectiveConfig.removedTaskIds
        ? effectiveConfig.removedTaskIds.filter((id) => id !== newItem.taskId)
        : effectiveConfig.removedTaskIds;

    const nextConfig: RoutineConfig = {
      ...effectiveConfig,
      items: exists ? effectiveConfig.items : [...effectiveConfig.items, newItem],
      ...(nextRemoved && nextRemoved.length > 0
        ? { removedTaskIds: nextRemoved }
        : { removedTaskIds: undefined }),
    };
    delete nextConfig.completedAt;
    if (!nextConfig.removedTaskIds) {
      delete nextConfig.removedTaskIds;
    }
    onUpdate(nextConfig);
  };

  const handleRemoveItem = (targetKey: string) => {
    const nextItems = effectiveConfig.items.filter(
      (it) => getRoutineItemKey(it) !== targetKey
    );
    onUpdate({
      ...effectiveConfig,
      items: nextItems,
    });
  };

  const handleAddSourceSubmit = (event: FormEvent) => {
    event.preventDefault();
    if (effectiveSourceSectionId) {
      handleAddItem({
        kind: "section",
        projectId: effectiveSourceProjectId,
        sectionId: effectiveSourceSectionId,
      });
    } else {
      handleAddItem({
        kind: "project",
        projectId: effectiveSourceProjectId,
      });
    }
    setSourcePickerOpen(false);
  };

  // Search open tasks across all projects & Inbox that aren't already active in this routine
  const searchableResults = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const candidates = activeTasks.filter(
      (t) => !t.completed && !t.parentId && !activeTaskIds.has(t.id)
    );

    if (!q) {
      return candidates.slice(0, 8);
    }

    const terms = q.split(/\s+/).filter(Boolean);
    const scored: {
      task: TodoTask;
      project?: TodoProject;
      section?: TodoSection;
      score: number;
    }[] = [];

    for (const task of candidates) {
      const proj = task.projectId ? getProject(task.projectId) : undefined;
      const projLabel = proj ? projectDisplayName(proj).toLowerCase() : "inbox";
      const sec = task.sectionId ? sectionById.get(task.sectionId) : undefined;
      const secLabel = sec?.name.toLowerCase() ?? "";
      const titleLower = task.title.toLowerCase();

      const matchesAll = terms.every(
        (term) =>
          titleLower.includes(term) ||
          projLabel.includes(term) ||
          secLabel.includes(term) ||
          task.labels.some((lbl) => lbl.toLowerCase().includes(term.replace(/^#/, "")))
      );
      if (!matchesAll) continue;

      let score = 10;
      if (titleLower.startsWith(q)) score += 50;
      else if (titleLower.includes(q)) score += 25;
      if (projLabel === q || secLabel === q) score += 30;
      scored.push({ task, project: proj, section: sec, score });
    }

    scored.sort((a, b) => b.score - a.score);
    return scored.slice(0, 10).map((s) => s.task);
  }, [activeTaskIds, activeTasks, getProject, searchQuery, sectionById]);

  const safeHighlightIdx =
    searchableResults.length > 0
      ? Math.min(highlightedSearchIdx, searchableResults.length - 1)
      : 0;

  const handleSearchKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "ArrowDown") {
      if (searchableResults.length === 0) return;
      event.preventDefault();
      setSearchFocused(true);
      setHighlightedSearchIdx((curr) => (curr + 1) % searchableResults.length);
      return;
    }
    if (event.key === "ArrowUp") {
      if (searchableResults.length === 0) return;
      event.preventDefault();
      setSearchFocused(true);
      setHighlightedSearchIdx(
        (curr) => (curr - 1 + searchableResults.length) % searchableResults.length
      );
      return;
    }
    if (event.key === "Escape") {
      setSearchFocused(false);
      return;
    }
    if (event.key === "Enter") {
      event.preventDefault();
      if (isImeConfirming(event)) return;
      const chosen = searchableResults[safeHighlightIdx];
      if (chosen) {
        handleAddItem({ kind: "task", taskId: chosen.id });
        setSearchQuery("");
        setHighlightedSearchIdx(0);
      }
    }
  };

  // Schedule display helpers
  const scheduleDueInfo = useMemo(() => {
    if (!effectiveConfig.dueDate) return null;
    return formatTodoDueLabel(
      effectiveConfig.dueDate,
      effectiveConfig.dueTime,
      todayIso
    );
  }, [effectiveConfig.dueDate, effectiveConfig.dueTime, todayIso]);

  const scheduleSummaryLabel = useMemo(() => {
    const recText = effectiveConfig.recurrence
      ? formatRecurrenceLabel(effectiveConfig.recurrence)
      : "";
    if (recText && scheduleDueInfo) {
      return `${recText} · ${scheduleDueInfo.label}`;
    }
    if (recText) return recText;
    if (scheduleDueInfo) return scheduleDueInfo.label;
    return "Set schedule";
  }, [effectiveConfig.recurrence, scheduleDueInfo]);

  const updateSchedule = (
    patch: Partial<Pick<RoutineConfig, "dueDate" | "dueTime" | "recurrence">>
  ) => {
    const next: RoutineConfig = { ...effectiveConfig, ...patch };
    if (!next.dueDate) {
      delete next.dueDate;
      delete next.dueTime;
    }
    if (!next.dueTime) {
      delete next.dueTime;
    }
    if (!next.recurrence) {
      delete next.recurrence;
    }
    onUpdate(next);
  };

  const containerScopes = effectiveConfig.items.filter(
    (
      it
    ): it is Extract<RoutineItem, { kind: "project" } | { kind: "section" }> =>
      it.kind === "project" || it.kind === "section"
  );

  const routineTitle = label.trim() || "Routine";
  const isFullWidth = Boolean(effectiveConfig.fullWidth);

  return (
    <section
      aria-label={`${routineTitle} routine`}
      className="@container space-y-3 rounded-xl border border-border bg-canvas p-4 shadow-2xs"
    >
      {/* Header Row: Status badge + Editable Routine Name + Schedule + Full-width */}
      <header className="space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex min-w-0 flex-1 items-center gap-2">
            {/* Automatic completion indicator (marked done ONLY when all tasks are completed) */}
            <span
              title={
                isRoutineDone
                  ? "All tasks in this routine are done"
                  : "Routine is marked as done automatically when all tasks are completed"
              }
              className={`inline-flex shrink-0 items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-semibold select-none ${
                isRoutineDone
                  ? "border-success/35 bg-success/12 text-success"
                  : "border-border bg-surface text-muted"
              }`}
            >
              <Icon
                name={isRoutineDone ? "check-circle" : "repeat"}
                className="size-3.5 shrink-0"
              />
              <span>{isRoutineDone ? "Done" : "Routine"}</span>
            </span>

            <label htmlFor={titleInputId} className="sr-only">
              Routine title
            </label>
            <input
              id={titleInputId}
              type="text"
              value={label}
              placeholder="Routine"
              onChange={(e) => onUpdate(effectiveConfig, e.currentTarget.value)}
              className="min-w-32 flex-1 rounded-md bg-transparent px-1.5 py-0.5 text-base font-semibold text-foreground placeholder:text-muted/70 hover:bg-surface focus-visible:bg-surface focus-visible:outline-2 focus-visible:outline-primary"
            />
          </div>

          {/* Right controls: Recurring Schedule Popover + Add Project/Section + Full Width */}
          <div className="flex flex-wrap items-center gap-1.5">
            <div ref={scheduleWrapRef} className="relative">
              <button
                type="button"
                aria-label="Routine schedule"
                aria-expanded={scheduleOpen}
                onClick={() => setScheduleOpen((curr) => !curr)}
                className={`inline-flex h-7 items-center gap-1.5 rounded-md border px-2 text-xs transition-colors focus-visible:outline-2 focus-visible:outline-primary ${
                  effectiveConfig.dueDate || effectiveConfig.recurrence
                    ? "border-border bg-secondary/70 font-medium text-foreground"
                    : "border-border text-muted hover:bg-secondary hover:text-foreground"
                }`}
              >
                <Icon
                  name={effectiveConfig.recurrence ? "repeat" : "calendar"}
                  className="size-3.5 shrink-0 text-primary"
                />
                <span className="max-w-48 truncate">{scheduleSummaryLabel}</span>
              </button>

              {scheduleOpen && (
                <div
                  role="dialog"
                  aria-label="Routine schedule"
                  className="absolute end-0 top-full z-30 mt-1 w-64 rounded-lg border border-border bg-canvas p-2.5 shadow-lg"
                >
                  <div className="space-y-1">
                    <button
                      type="button"
                      onClick={() => {
                        updateSchedule({ dueDate: todayIso });
                        setScheduleOpen(false);
                      }}
                      className="flex w-full items-center justify-between rounded-md px-2 py-1.5 text-xs text-foreground hover:bg-secondary"
                    >
                      <span className="flex items-center gap-2">
                        <Icon name="sun" className="size-3.5 text-success" />
                        Today
                      </span>
                      <span className="text-muted">{todayIso}</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        updateSchedule({ dueDate: addDaysIso(todayIso, 1) });
                        setScheduleOpen(false);
                      }}
                      className="flex w-full items-center justify-between rounded-md px-2 py-1.5 text-xs text-foreground hover:bg-secondary"
                    >
                      <span className="flex items-center gap-2">
                        <Icon
                          name="calendar"
                          className="size-3.5 notion-text-orange"
                        />
                        Tomorrow
                      </span>
                      <span className="text-muted">
                        {addDaysIso(todayIso, 1)}
                      </span>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        updateSchedule({ dueDate: getNextWeekendIso(todayIso) });
                        setScheduleOpen(false);
                      }}
                      className="flex w-full items-center justify-between rounded-md px-2 py-1.5 text-xs text-foreground hover:bg-secondary"
                    >
                      <span className="flex items-center gap-2">
                        <Icon name="calendar" className="size-3.5 text-primary" />
                        This weekend
                      </span>
                      <span className="text-muted">
                        {getNextWeekendIso(todayIso)}
                      </span>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        updateSchedule({
                          dueDate: getNextWeekMondayIso(todayIso),
                        });
                        setScheduleOpen(false);
                      }}
                      className="flex w-full items-center justify-between rounded-md px-2 py-1.5 text-xs text-foreground hover:bg-secondary"
                    >
                      <span className="flex items-center gap-2">
                        <Icon
                          name="calendar"
                          className="size-3.5 notion-text-purple"
                        />
                        Next week
                      </span>
                      <span className="text-muted">
                        {getNextWeekMondayIso(todayIso)}
                      </span>
                    </button>

                    {(effectiveConfig.dueDate || effectiveConfig.recurrence) && (
                      <button
                        type="button"
                        onClick={() => {
                          updateSchedule({
                            dueDate: undefined,
                            dueTime: undefined,
                            recurrence: undefined,
                          });
                          setScheduleOpen(false);
                        }}
                        className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-xs text-muted hover:bg-secondary hover:text-danger"
                      >
                        <Icon name="x" className="size-3.5" />
                        Clear schedule
                      </button>
                    )}
                  </div>

                  <hr className="my-2 border-border" />

                  <div className="space-y-2">
                    <div className="flex items-center gap-1.5">
                      <input
                        type="date"
                        aria-label="Routine date"
                        value={effectiveConfig.dueDate ?? ""}
                        onChange={(e) => {
                          const val = e.currentTarget.value;
                          if (!val) {
                            updateSchedule({
                              dueDate: undefined,
                              dueTime: undefined,
                              recurrence: undefined,
                            });
                          } else {
                            updateSchedule({ dueDate: val });
                          }
                        }}
                        className="h-8 min-w-0 flex-1 rounded-md border border-border bg-surface px-2 text-xs text-foreground focus-visible:outline-2 focus-visible:outline-primary"
                      />
                      <input
                        type="time"
                        aria-label="Routine time"
                        value={effectiveConfig.dueTime ?? ""}
                        onChange={(e) => {
                          const val = e.currentTarget.value;
                          updateSchedule({
                            dueDate:
                              val && !effectiveConfig.dueDate
                                ? todayIso
                                : effectiveConfig.dueDate,
                            dueTime: val || undefined,
                          });
                        }}
                        className="h-8 w-24 rounded-md border border-border bg-surface px-1.5 text-xs text-foreground focus-visible:outline-2 focus-visible:outline-primary"
                      />
                    </div>

                    <TodoRecurrenceControl
                      value={effectiveConfig.recurrence as TodoRecurrence | undefined}
                      showIcon
                      onChange={(nextRec) => {
                        updateSchedule({
                          recurrence: nextRec,
                          dueDate:
                            nextRec && !effectiveConfig.dueDate
                              ? getDefaultDueDateForRecurrence(nextRec, todayIso)
                              : effectiveConfig.dueDate,
                        });
                      }}
                    />
                  </div>
                </div>
              )}
            </div>

            <button
              type="button"
              aria-expanded={sourcePickerOpen}
              onClick={() => setSourcePickerOpen((curr) => !curr)}
              className={`inline-flex h-7 items-center gap-1 rounded-md border border-border px-2 text-xs transition-colors focus-visible:outline-2 focus-visible:outline-primary ${
                sourcePickerOpen
                  ? "bg-secondary font-medium text-foreground"
                  : "text-muted hover:bg-secondary hover:text-foreground"
              }`}
            >
              <Icon name="plus" className="size-3.5" />
              <span>Project / Section</span>
            </button>

            <button
              type="button"
              aria-label={
                isFullWidth
                  ? "Switch routine to page width"
                  : "Expand routine to full width"
              }
              aria-pressed={isFullWidth}
              title={isFullWidth ? "Default width" : "Full width"}
              onClick={() =>
                onUpdate({ ...effectiveConfig, fullWidth: !isFullWidth })
              }
              className={`inline-flex h-7 items-center gap-1 rounded px-2 text-xs transition-colors focus-visible:outline-2 focus-visible:outline-primary ${
                isFullWidth
                  ? "bg-secondary font-medium text-foreground"
                  : "text-muted hover:bg-secondary hover:text-foreground"
              }`}
            >
              <Icon name="full-width" className="size-3.5" />
              <span className="hidden sm:inline">Full width</span>
            </button>
          </div>
        </div>

        {/* Completion Progress Bar */}
        {(totalInCycleCount > 0 || isRoutineDone) && (
          <div className="space-y-1">
            <div className="flex items-center justify-between gap-2 text-[11px] text-muted">
              <span className="tabular-nums">
                {isRoutineDone
                  ? effectiveConfig.recurrence && effectiveConfig.dueDate
                    ? `All tasks done · Next routine occurrence: ${effectiveConfig.dueDate}`
                    : "All tasks done"
                  : `${completedInCycleCount} of ${totalInCycleCount} ${
                      totalInCycleCount === 1 ? "task" : "tasks"
                    } done (${pendingTasks.length} remaining)`}
              </span>
              <span className="tabular-nums font-medium">
                {isRoutineDone
                  ? "100%"
                  : `${Math.round(
                      (completedInCycleCount / Math.max(1, totalInCycleCount)) *
                        100
                    )}%`}
              </span>
            </div>
            <progress
              aria-label={`${routineTitle} completion progress`}
              data-complete={isRoutineDone ? "true" : "false"}
              max={Math.max(1, totalInCycleCount)}
              value={
                isRoutineDone ? Math.max(1, totalInCycleCount) : completedInCycleCount
              }
              className="routine-progress block h-1.5 w-full"
            />
          </div>
        )}

        {/* Linked Project / Section Sources Strip */}
        {containerScopes.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
            <span className="text-[11px] font-medium text-muted">Sources:</span>
            {containerScopes.map((scope) => {
              const key = getRoutineItemKey(scope);
              const isInbox = scope.projectId === "inbox";
              const proj = isInbox ? undefined : getProject(scope.projectId);
              const sec =
                scope.kind === "section"
                  ? sectionById.get(scope.sectionId)
                  : undefined;
              const secLabel = sec
                ? getSectionPathLabel(
                    sections.filter((s) => s.projectId === sec.projectId),
                    sec.id
                  )
                : undefined;
              const projLabel = isInbox
                ? "Inbox"
                : proj
                  ? projectDisplayName(proj)
                  : "Deleted project";
              const fullLabel =
                scope.kind === "section"
                  ? `${projLabel} / ${secLabel ?? "Deleted section"}`
                  : projLabel;
              const href = isInbox
                ? buildTodoInboxHref(
                    scope.kind === "section" ? (sec ?? scope.sectionId) : undefined
                  )
                : buildTodoProjectHref(
                    proj ?? scope.projectId,
                    scope.kind === "section" ? (sec ?? scope.sectionId) : undefined
                  );

              return (
                <span
                  key={key}
                  className="inline-flex items-center gap-1 rounded-full border border-border bg-surface py-0.5 ps-2 pe-1 text-[11px] font-medium text-foreground"
                >
                  <Link
                    href={href}
                    className="inline-flex items-center gap-1 hover:text-primary"
                  >
                    {isInbox ? (
                      <Icon name="inbox" className="size-3 text-primary" />
                    ) : proj?.icon ? (
                      <ItemIcon
                        icon={proj.icon}
                        imageClassName="size-3 rounded-sm"
                        textClassName="leading-none"
                        compactTextClassName="text-[9px] font-semibold leading-none"
                      />
                    ) : (
                      <span
                        aria-hidden="true"
                        className="inline-flex items-center"
                        style={
                          proj
                            ? { color: `var(--notion-${proj.color})` }
                            : undefined
                        }
                      >
                        <Icon name="hash" className="size-3" />
                      </span>
                    )}
                    <span className="max-w-44 truncate">{fullLabel}</span>
                  </Link>
                  <button
                    type="button"
                    aria-label={`Remove ${fullLabel} from routine`}
                    title="Remove source from routine"
                    onClick={() => handleRemoveItem(key)}
                    className="inline-flex size-4 items-center justify-center rounded-full text-muted hover:bg-secondary hover:text-danger focus-visible:outline-2 focus-visible:outline-primary"
                  >
                    <Icon name="x" className="size-2.5" />
                  </button>
                </span>
              );
            })}
          </div>
        )}
      </header>

      {/* Collapsible Add Project or Section Panel */}
      {sourcePickerOpen && (
        <form
          onSubmit={handleAddSourceSubmit}
          className="flex flex-wrap items-end gap-2 rounded-lg border border-border bg-surface/60 p-3"
        >
          <div className="min-w-40 flex-1 space-y-1">
            <label
              htmlFor={projectSelectId}
              className="block text-[11px] font-medium text-muted"
            >
              Todos project
            </label>
            <select
              id={projectSelectId}
              value={effectiveSourceProjectId}
              onChange={(e) => {
                setSelectedSourceProjectId(e.currentTarget.value);
                setSelectedSourceSectionId("");
              }}
              className="h-8 w-full rounded-md border border-border bg-canvas px-2 text-xs text-foreground focus-visible:outline-2 focus-visible:outline-primary"
            >
              <option value="inbox">Inbox</option>
              {flattenedProjects.map(({ project: p, depth }) => (
                <option key={p.id} value={p.id}>
                  {"\u00A0\u00A0".repeat(depth)}
                  {projectDisplayName(p)}
                </option>
              ))}
            </select>
          </div>

          <div className="min-w-40 flex-1 space-y-1">
            <label
              htmlFor={sectionSelectId}
              className="block text-[11px] font-medium text-muted"
            >
              Scope
            </label>
            <select
              id={sectionSelectId}
              value={effectiveSourceSectionId}
              onChange={(e) => setSelectedSourceSectionId(e.currentTarget.value)}
              className="h-8 w-full rounded-md border border-border bg-canvas px-2 text-xs text-foreground focus-visible:outline-2 focus-visible:outline-primary"
            >
              <option value="">
                {effectiveSourceProjectId === "inbox"
                  ? "Entire Inbox"
                  : "Entire project"}
              </option>
              {sourceProjectSections.map(({ section: sec, depth }) => (
                <option key={sec.id} value={sec.id}>
                  {"\u00A0\u00A0".repeat(depth)}
                  Section: {sec.name}
                </option>
              ))}
            </select>
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="submit"
              className="primary inline-flex h-8 items-center gap-1 rounded-md px-3 text-xs font-medium"
            >
              <Icon name="plus" className="size-3.5" />
              <span>Add source</span>
            </button>
            <button
              type="button"
              onClick={() => setSourcePickerOpen(false)}
              className="inline-flex h-8 items-center rounded-md border border-border bg-canvas px-2.5 text-xs text-muted hover:bg-secondary hover:text-foreground"
            >
              Cancel
            </button>
          </div>
        </form>
      )}

      {/* Active Routine Tasks */}
      {pendingTasks.length > 0 ? (
        <ul className="divide-y divide-border overflow-hidden rounded-lg border border-border bg-canvas">
          {pendingTasks.map((entry) => {
            const { task, project, section, directItem } = entry;
            const prioMeta = PRIORITY_META[task.priority];
            const dueInfo = task.dueDate
              ? formatTodoDueLabel(task.dueDate, task.dueTime, todayIso)
              : null;
            const subCounts = subtasksCountByParent.get(task.id);
            const descPreview = task.description
              ? markdownToPreviewText(task.description)
              : "";
            const originHref = project
              ? buildTodoProjectHref(project, section)
              : "/todos/inbox";
            const originLabel = project
              ? section
                ? `${projectDisplayName(project)} / ${section.name}`
                : projectDisplayName(project)
              : "Inbox";

            return (
              <li
                key={task.id}
                className="group/routine-row flex items-start gap-2.5 px-3 py-2 transition-colors hover:bg-surface/60"
              >
                <button
                  type="button"
                  aria-label={`Complete "${task.title}"`}
                  title={
                    task.recurrence
                      ? "Complete and advance to next occurrence"
                      : "Complete and remove from routine"
                  }
                  onClick={() => handleCompleteTask(entry)}
                  style={{ borderColor: prioMeta.colorVar }}
                  className="mt-0.5 inline-flex size-4 shrink-0 cursor-pointer items-center justify-center rounded-full border-2 bg-canvas text-transparent transition-colors hover:bg-primary/15 hover:text-primary focus-visible:outline-2 focus-visible:outline-primary"
                >
                  <Icon name="check-circle" className="size-3" />
                </button>

                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => openTaskModal(task.id)}
                      className="min-w-0 flex-1 truncate text-start text-sm font-medium text-foreground hover:text-primary focus-visible:outline-2 focus-visible:outline-primary"
                    >
                      {task.title}
                    </button>

                    <div className="flex shrink-0 items-center gap-1.5">
                      <Link
                        href={originHref}
                        className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] text-muted transition-colors hover:bg-secondary hover:text-foreground"
                      >
                        {project ? (
                          project.icon ? (
                            <ItemIcon
                              icon={project.icon}
                              imageClassName="size-3 rounded-sm"
                              textClassName="leading-none"
                              compactTextClassName="text-[10px] font-semibold leading-none"
                            />
                          ) : (
                            <span
                              aria-hidden="true"
                              className="inline-flex items-center"
                              style={{ color: `var(--notion-${project.color})` }}
                            >
                              <Icon name="hash" className="size-3" />
                            </span>
                          )
                        ) : (
                          <Icon name="inbox" className="size-3 text-muted" />
                        )}
                        <span className="max-w-36 truncate">{originLabel}</span>
                      </Link>

                      {directItem && (
                        <button
                          type="button"
                          aria-label={`Remove "${task.title}" from routine`}
                          title="Remove from routine without completing"
                          onClick={() => handleRemoveItem(`task:${task.id}`)}
                          className="inline-flex size-5 items-center justify-center rounded text-muted opacity-0 transition-opacity group-focus-within/routine-row:opacity-100 group-hover/routine-row:opacity-100 hover:bg-secondary hover:text-danger focus-visible:opacity-100 focus-visible:outline-2 focus-visible:outline-primary"
                        >
                          <Icon name="x" className="size-3" />
                        </button>
                      )}
                    </div>
                  </div>

                  {descPreview && (
                    <p className="mt-0.5 line-clamp-1 text-xs text-muted">
                      <RichLinkText text={descPreview} />
                    </p>
                  )}

                  {(dueInfo || task.recurrence || subCounts) && (
                    <div className="mt-1 flex flex-wrap items-center gap-2 text-[11px] text-muted">
                      {dueInfo && (
                        <span className="inline-flex items-center gap-1">
                          <Icon name="calendar" className="size-3" />
                          <span>{dueInfo.label}</span>
                        </span>
                      )}
                      {task.recurrence && (
                        <span className="inline-flex items-center gap-1 text-primary">
                          <Icon name="repeat" className="size-3" />
                          <span>{formatRecurrenceLabel(task.recurrence)}</span>
                        </span>
                      )}
                      {subCounts && (
                        <span className="inline-flex items-center gap-1 tabular-nums">
                          <Icon name="subtasks" className="size-3" />
                          <span>
                            {subCounts.done}/{subCounts.total}
                          </span>
                        </span>
                      )}
                    </div>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      ) : isRoutineDone ? (
        <div className="flex items-center gap-2.5 rounded-lg border border-success/30 bg-success/8 px-3.5 py-3 text-xs text-foreground">
          <Icon name="check-circle" className="size-4 shrink-0 text-success" />
          <div className="min-w-0 flex-1">
            <p className="font-semibold text-success">
              Routine completed — all tasks are done!
            </p>
            <p className="mt-0.5 text-muted">
              {effectiveConfig.recurrence && effectiveConfig.dueDate
                ? `Scheduled next for ${effectiveConfig.dueDate} (${formatRecurrenceLabel(
                    effectiveConfig.recurrence
                  )}). Non-recurring tasks were removed; recurring tasks stay below for their next occurrence.`
                : "Non-recurring tasks were removed from this routine."}
            </p>
          </div>
        </div>
      ) : (
        <div className="rounded-lg border border-dashed border-border bg-surface/40 px-3.5 py-4 text-center text-xs text-muted">
          No open tasks in this routine yet. Search tasks across projects below
          or add a project / section above.
        </div>
      )}

      {/* Recurring Tasks Waiting on Their Next Occurrence */}
      {nextOccurrenceTasks.length > 0 && (
        <div className="space-y-1.5">
          <p className="flex items-center gap-1.5 text-[11px] font-semibold text-muted">
            <Icon name="repeat" className="size-3 text-primary" />
            <span>On next occurrence ({nextOccurrenceTasks.length})</span>
          </p>
          <ul className="divide-y divide-border overflow-hidden rounded-lg border border-border bg-surface/50">
            {nextOccurrenceTasks.map(({ task, project, section, directItem }) => {
              const dueInfo = task.dueDate
                ? formatTodoDueLabel(task.dueDate, task.dueTime, todayIso)
                : null;
              const originLabel = project
                ? section
                  ? `${projectDisplayName(project)} / ${section.name}`
                  : projectDisplayName(project)
                : "Inbox";
              return (
                <li
                  key={task.id}
                  className="group/routine-next flex items-center justify-between gap-2 px-3 py-1.5 text-xs text-muted"
                >
                  <div className="flex min-w-0 flex-1 items-center gap-2">
                    <Icon
                      name="check-circle"
                      className="size-3.5 shrink-0 text-success"
                    />
                    <button
                      type="button"
                      onClick={() => openTaskModal(task.id)}
                      className="truncate text-start font-medium text-foreground/80 hover:text-primary"
                    >
                      {task.title}
                    </button>
                    {task.recurrence && (
                      <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-secondary px-2 py-0.5 text-[10px] font-medium text-foreground">
                        <Icon name="repeat" className="size-2.5 text-primary" />
                        <span>
                          {dueInfo
                            ? `Next: ${dueInfo.label}`
                            : formatRecurrenceLabel(task.recurrence)}
                        </span>
                      </span>
                    )}
                  </div>

                  <div className="flex shrink-0 items-center gap-1.5">
                    <span className="max-w-32 truncate text-[11px] text-muted">
                      {originLabel}
                    </span>
                    {directItem && (
                      <button
                        type="button"
                        aria-label={`Remove "${task.title}" from routine`}
                        onClick={() => handleRemoveItem(`task:${task.id}`)}
                        className="inline-flex size-5 items-center justify-center rounded text-muted opacity-0 transition-opacity group-focus-within/routine-next:opacity-100 group-hover/routine-next:opacity-100 hover:bg-secondary hover:text-danger focus-visible:opacity-100"
                      >
                        <Icon name="x" className="size-3" />
                      </button>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        </div>
      )}

      {/* Multi-Project Task Search Bar */}
      <div ref={searchWrapRef} className="relative">
        <label htmlFor={searchInputId} className="sr-only">
          Search tasks across projects to add to routine
        </label>
        <div className="relative flex items-center">
          <Icon
            name="search"
            className="pointer-events-none absolute start-2.5 size-3.5 text-muted"
          />
          <input
            id={searchInputId}
            type="text"
            value={searchQuery}
            onFocus={() => setSearchFocused(true)}
            onChange={(e) => {
              setSearchQuery(e.currentTarget.value);
              setHighlightedSearchIdx(0);
              setSearchFocused(true);
            }}
            onKeyDown={handleSearchKeyDown}
            placeholder="Search tasks to add (by name, project like Ino or Sample, or #label)…"
            className="h-8 w-full rounded-md border border-border bg-surface/70 ps-8 pe-7 text-xs text-foreground placeholder:text-muted focus-visible:bg-canvas focus-visible:outline-2 focus-visible:outline-primary"
          />
          {searchQuery && (
            <button
              type="button"
              aria-label="Clear task search"
              onClick={() => {
                setSearchQuery("");
                setHighlightedSearchIdx(0);
              }}
              className="absolute end-1.5 inline-flex size-5 items-center justify-center rounded text-muted hover:bg-secondary hover:text-foreground"
            >
              <Icon name="x" className="size-3" />
            </button>
          )}
        </div>

        {(searchFocused || searchQuery.trim().length > 0) && (
          <div
            role="listbox"
            aria-label="Matching tasks to add to routine"
            className="mt-1.5 max-h-52 overflow-y-auto rounded-lg border border-border bg-canvas p-1 shadow-md"
          >
            {searchableResults.length > 0 ? (
              searchableResults.map((candidate, idx) => {
                const proj = candidate.projectId
                  ? getProject(candidate.projectId)
                  : undefined;
                const sec =
                  candidate.sectionId && candidate.projectId
                    ? sectionById.get(candidate.sectionId)
                    : undefined;
                const originText = proj
                  ? sec
                    ? `${projectDisplayName(proj)} / ${sec.name}`
                    : projectDisplayName(proj)
                  : "Inbox";
                const isActive = idx === safeHighlightIdx;

                return (
                  <button
                    key={candidate.id}
                    type="button"
                    role="option"
                    aria-selected={isActive}
                    onMouseEnter={() => setHighlightedSearchIdx(idx)}
                    onClick={() => {
                      handleAddItem({ kind: "task", taskId: candidate.id });
                      setSearchQuery("");
                      setHighlightedSearchIdx(0);
                    }}
                    className={`flex w-full items-center justify-between gap-2 rounded-md px-2.5 py-1.5 text-start text-xs transition-colors ${
                      isActive
                        ? "bg-secondary text-foreground"
                        : "text-foreground hover:bg-secondary/70"
                    }`}
                  >
                    <span className="flex min-w-0 flex-1 items-center gap-2">
                      <Icon
                        name="plus"
                        className="size-3.5 shrink-0 text-primary"
                      />
                      <span className="truncate font-medium">
                        {candidate.title}
                      </span>
                      {candidate.recurrence && (
                        <span className="inline-flex shrink-0 items-center gap-0.5 text-[10px] text-primary">
                          <Icon name="repeat" className="size-2.5" />
                          <span>
                            {formatRecurrenceLabel(candidate.recurrence)}
                          </span>
                        </span>
                      )}
                    </span>

                    <span className="inline-flex shrink-0 items-center gap-1 text-[11px] text-muted">
                      {proj ? (
                        proj.icon ? (
                          <ItemIcon
                            icon={proj.icon}
                            imageClassName="size-3 rounded-sm"
                            textClassName="leading-none"
                            compactTextClassName="text-[9px] font-semibold leading-none"
                          />
                        ) : (
                          <span
                            aria-hidden="true"
                            style={{ color: `var(--notion-${proj.color})` }}
                          >
                            <Icon name="hash" className="size-3" />
                          </span>
                        )
                      ) : (
                        <Icon name="inbox" className="size-3 text-muted" />
                      )}
                      <span className="max-w-36 truncate">{originText}</span>
                    </span>
                  </button>
                );
              })
            ) : (
              <p className="px-2.5 py-2 text-center text-xs text-muted">
                No matching open tasks outside this routine.
              </p>
            )}
          </div>
        )}
      </div>

      <span role="status" aria-live="polite" className="sr-only">
        {isRoutineDone ? `${routineTitle} completed.` : ""}
      </span>
    </section>
  );
}
