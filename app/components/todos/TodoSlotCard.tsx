"use client";

import Link from "next/link";
import { type KeyboardEvent, useId, useMemo, useRef, useState } from "react";
import { Icon } from "../../assets/icons";
import { stripMarkdownLinks } from "../../lib/inline-links";
import { useTodos } from "../../lib/todos-store";
import {
  buildTodoProjectHref,
  formatRecurrenceLabel,
  formatSlotTimeRange,
  getSlotTaskIds,
  getVisibleSlotTasksForDate,
  projectDisplayName,
  type TodoSlot,
  type TodoTask,
} from "../../lib/todos-utils";
import { useDismissible } from "../../lib/use-dismissible";
import { isImeConfirming } from "../editor/block-tree";
import { ItemIcon } from "../ItemIcon";
import { RichLinkText } from "../RichLinkText";

export interface TodoSlotCardProps {
  slot: TodoSlot;
  dateIso: string;
  subtasksByParent: Map<string, TodoTask[]>;
  showCompleted?: boolean;
  compact?: boolean;
  draggedTaskId?: string | null;
  onTaskDragStart?: (taskId: string) => void;
  onTaskDragEnd?: () => void;
}

/**
 * Dashed time-slot card for Day, Week, and Month views.
 * Accepts dragged tasks, provides a `+ Task` search popover, and supports editing/deleting the slot.
 */
export function TodoSlotCard({
  slot,
  dateIso,
  subtasksByParent,
  showCompleted = false,
  compact = false,
  draggedTaskId,
  onTaskDragStart,
  onTaskDragEnd,
}: TodoSlotCardProps) {
  const {
    tasks,
    activeTasks,
    sections,
    getProject,
    toggleTaskComplete,
    openTaskModal,
    openSlotDialog,
    deleteSlot,
    assignTaskToSlot,
    unassignTaskFromSlot,
  } = useTodos();

  const searchInputId = useId();
  const searchWrapRef = useRef<HTMLDivElement>(null);

  const [dragOver, setDragOver] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [highlightIdx, setHighlightIdx] = useState(0);

  useDismissible(searchOpen, [searchWrapRef], () => {
    setSearchOpen(false);
    setSearchQuery("");
    setHighlightIdx(0);
  });

  const taskById = useMemo(
    () => new Map(tasks.map((t) => [t.id, t])),
    [tasks]
  );
  const sectionById = useMemo(
    () => new Map(sections.map((s) => [s.id, s])),
    [sections]
  );

  const assignedIds = useMemo(() => getSlotTaskIds(slot), [slot]);
  const assignedIdSet = useMemo(() => new Set(assignedIds), [assignedIds]);

  const slotTasks = useMemo(
    () => getVisibleSlotTasksForDate(slot, dateIso, taskById, showCompleted),
    [dateIso, showCompleted, slot, taskById]
  );

  const searchResults = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const candidates = activeTasks.filter(
      (t) => !t.completed && !t.parentId && !assignedIdSet.has(t.id)
    );
    if (!q) {
      return candidates.slice(0, 8);
    }

    const terms = q.split(/\s+/).filter(Boolean);
    const scored: Array<{ task: TodoTask; score: number }> = [];
    for (const task of candidates) {
      const proj = task.projectId ? getProject(task.projectId) : undefined;
      const projLabel = proj ? projectDisplayName(proj).toLowerCase() : "inbox";
      const sec = task.sectionId ? sectionById.get(task.sectionId) : undefined;
      const secLabel = sec?.name.toLowerCase() ?? "";
      const titleLower = stripMarkdownLinks(task.title).toLowerCase();

      const matchesAll = terms.every(
        (term) =>
          titleLower.includes(term) ||
          projLabel.includes(term) ||
          secLabel.includes(term) ||
          task.labels.some((lbl) =>
            lbl.toLowerCase().includes(term.replace(/^[@#]/, ""))
          )
      );
      if (!matchesAll) continue;

      let score = 10;
      if (titleLower.startsWith(q)) score += 50;
      else if (titleLower.includes(q)) score += 25;
      if (projLabel === q || secLabel === q) score += 20;
      scored.push({ task, score });
    }
    scored.sort((a, b) => b.score - a.score);
    return scored.slice(0, 10).map((s) => s.task);
  }, [activeTasks, assignedIdSet, getProject, searchQuery, sectionById]);

  const safeHighlightIdx =
    searchResults.length > 0
      ? Math.min(highlightIdx, searchResults.length - 1)
      : 0;

  const handleSelectTask = (taskId: string) => {
    assignTaskToSlot(slot.id, dateIso, taskId);
    setSearchQuery("");
    setHighlightIdx(0);
    setSearchOpen(false);
  };

  const handleSearchKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "ArrowDown") {
      if (searchResults.length === 0) return;
      event.preventDefault();
      setHighlightIdx((curr) => (curr + 1) % searchResults.length);
      return;
    }
    if (event.key === "ArrowUp") {
      if (searchResults.length === 0) return;
      event.preventDefault();
      setHighlightIdx(
        (curr) => (curr - 1 + searchResults.length) % searchResults.length
      );
      return;
    }
    if (event.key === "Escape") {
      event.preventDefault();
      setSearchOpen(false);
      setSearchQuery("");
      setHighlightIdx(0);
      return;
    }
    if (event.key === "Enter") {
      event.preventDefault();
      if (isImeConfirming(event)) return;
      const chosen = searchResults[safeHighlightIdx];
      if (chosen) {
        handleSelectTask(chosen.id);
      }
    }
  };

  const timeRange = formatSlotTimeRange(slot.startTime, slot.endTime);

  return (
    <div
      onDragOver={(e) => {
        e.preventDefault();
        e.stopPropagation();
        setDragOver(true);
      }}
      onDragLeave={(e) => {
        const nextTarget = e.relatedTarget as Node | null;
        if (nextTarget && e.currentTarget.contains(nextTarget)) return;
        setDragOver(false);
      }}
      onDrop={(e) => {
        e.preventDefault();
        e.stopPropagation();
        setDragOver(false);
        const taskId = e.dataTransfer.getData("text/plain") || draggedTaskId;
        if (taskId) {
          assignTaskToSlot(slot.id, dateIso, taskId, { syncDueDate: true });
        }
        onTaskDragEnd?.();
      }}
      className={`group/slot relative space-y-2.5 rounded-xl border border-dashed p-3 transition-colors ${
        dragOver
          ? "border-primary bg-secondary/45"
          : "border-border bg-surface/35"
      }`}
    >
      {/* Slot header */}
      <div className="space-y-1.5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-1.5">
            {timeRange && (
              <span className="inline-flex shrink-0 items-center gap-1 rounded-md border border-border bg-canvas px-2 py-0.5 text-xs font-medium text-foreground tabular-nums">
                <Icon name="clock" className="size-3.5 text-primary" />
                <span>{timeRange}</span>
              </span>
            )}
            {slot.recurrence && (
              <span
                title={formatRecurrenceLabel(slot.recurrence)}
                className="inline-flex shrink-0 items-center text-muted"
              >
                <Icon name="repeat" className="size-3" />
              </span>
            )}
          </div>

          <div className="ms-auto flex shrink-0 items-center gap-0.5">
          <div ref={searchWrapRef} className="relative">
            <button
              type="button"
              aria-expanded={searchOpen}
              onClick={() => {
                setSearchOpen((prev) => !prev);
                setHighlightIdx(0);
              }}
              className="inline-flex h-6 items-center gap-1 rounded-md px-2 text-xs font-medium text-primary transition-colors hover:bg-secondary focus-visible:outline-2 focus-visible:outline-primary"
            >
              <Icon name="plus" className="size-3" />
              <span>Task</span>
            </button>

            {searchOpen && (
              <div
                role="dialog"
                aria-label={`Add task to ${slot.name}`}
                className="absolute end-0 top-full z-30 mt-1.5 w-72 rounded-lg border border-border bg-canvas p-2 shadow-xl"
              >
                <div className="relative">
                  <Icon
                    name="search"
                    className="pointer-events-none absolute start-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted"
                  />
                  <label htmlFor={searchInputId} className="sr-only">
                    Search tasks
                  </label>
                  <input
                    id={searchInputId}
                    type="text"
                    autoFocus
                    value={searchQuery}
                    onChange={(e) => {
                      setSearchQuery(e.target.value);
                      setHighlightIdx(0);
                    }}
                    onKeyDown={handleSearchKeyDown}
                    placeholder="Search tasks to add…"
                    className="h-8 w-full rounded-md border border-border bg-surface ps-8 pe-2.5 text-xs text-foreground placeholder:text-muted focus-visible:outline-2 focus-visible:outline-primary"
                  />
                </div>

                <div className="mt-1.5 max-h-56 overflow-y-auto">
                  {searchResults.length > 0 ? (
                    <ul role="listbox" className="space-y-0.5">
                      {searchResults.map((candidate, idx) => {
                        const proj = candidate.projectId
                          ? getProject(candidate.projectId)
                          : undefined;
                        const isHighlighted = idx === safeHighlightIdx;
                        return (
                          <li key={candidate.id} role="option" aria-selected={isHighlighted}>
                            <button
                              type="button"
                              onMouseEnter={() => setHighlightIdx(idx)}
                              onClick={() => handleSelectTask(candidate.id)}
                              className={`flex w-full items-center justify-between gap-2 rounded-md px-2 py-1.5 text-start text-xs transition-colors ${
                                isHighlighted
                                  ? "bg-secondary text-foreground"
                                  : "text-foreground hover:bg-secondary/60"
                              }`}
                            >
                              <span className="min-w-0 flex-1 truncate font-medium">
                                {stripMarkdownLinks(candidate.title) || "Untitled task"}
                              </span>
                              <span className="inline-flex shrink-0 items-center gap-1 text-[11px] text-muted">
                                {proj ? (
                                  <>
                                    <span
                                      aria-hidden="true"
                                      style={{ color: `var(--notion-${proj.color})` }}
                                    >
                                      <Icon name="hash" className="size-2.5" />
                                    </span>
                                    <span className="max-w-20 truncate">
                                      {projectDisplayName(proj)}
                                    </span>
                                  </>
                                ) : (
                                  <>
                                    <Icon name="inbox" className="size-2.5" />
                                    <span>Inbox</span>
                                  </>
                                )}
                              </span>
                            </button>
                          </li>
                        );
                      })}
                    </ul>
                  ) : (
                    <p className="px-2 py-3 text-center text-xs text-muted">
                      {searchQuery.trim()
                        ? "No matching open tasks"
                        : "No available open tasks"}
                    </p>
                  )}
                </div>
              </div>
            )}
          </div>

          <button
            type="button"
            aria-label={`Edit slot ${slot.name}`}
            title="Edit slot"
            onClick={() => openSlotDialog({ mode: "edit", slotId: slot.id })}
            className="inline-flex size-6 items-center justify-center rounded text-muted transition-opacity [@media(hover:hover)]:opacity-0 [@media(hover:hover)]:group-hover/slot:opacity-100 [@media(hover:hover)]:group-focus-within/slot:opacity-100 focus-visible:opacity-100 hover:bg-secondary hover:text-foreground focus-visible:outline-2 focus-visible:outline-primary"
          >
            <Icon name="edit" className="size-3.5" />
          </button>

            <button
              type="button"
              aria-label={`Delete slot ${slot.name}`}
              title="Delete slot"
              onClick={() => deleteSlot(slot.id)}
              className="inline-flex size-6 items-center justify-center rounded text-muted transition-opacity [@media(hover:hover)]:opacity-0 [@media(hover:hover)]:group-hover/slot:opacity-100 [@media(hover:hover)]:group-focus-within/slot:opacity-100 focus-visible:opacity-100 hover:bg-danger/15 hover:text-danger focus-visible:outline-2 focus-visible:outline-primary"
            >
              <Icon name="trash" className="size-3.5" />
            </button>
          </div>
        </div>

        <div
          className={`w-full break-words font-semibold text-foreground ${
            compact ? "text-xs" : "text-sm"
          }`}
        >
          {slot.name}
        </div>
      </div>

      {/* Tasks assigned to this slot */}
      {slotTasks.length > 0 ? (
        <div className="space-y-2">
          {slotTasks.map((task) => {
            const proj = task.projectId ? getProject(task.projectId) : undefined;
            const sec = task.sectionId ? sectionById.get(task.sectionId) : undefined;
            const subs = subtasksByParent.get(task.id) ?? [];
            const doneSubs = subs.filter((s) => s.completed).length;

            return (
              <div
                key={task.id}
                draggable
                onDragStart={(e) => {
                  e.dataTransfer.setData("text/plain", task.id);
                  e.dataTransfer.effectAllowed = "move";
                  onTaskDragStart?.(task.id);
                }}
                onDragEnd={() => onTaskDragEnd?.()}
                className="group/item flex items-start gap-2.5 rounded-lg border border-border bg-canvas px-3 py-2.5 transition-colors hover:border-muted/60"
              >
                <label className="relative mt-[2px] inline-flex size-4 shrink-0 cursor-pointer items-center justify-center before:absolute before:-inset-2">
                  <input
                    type="checkbox"
                    checked={task.completed}
                    data-priority={task.priority}
                    aria-label={
                      task.completed
                        ? `Mark "${task.title}" incomplete`
                        : `Complete "${task.title}"`
                    }
                    onChange={() => toggleTaskComplete(task.id)}
                    className="todo-checkbox text-sm"
                  />
                </label>

                <div className="min-w-0 flex-1">
                  <div className="relative min-w-0">
                    <button
                      type="button"
                      aria-label={`Open task "${stripMarkdownLinks(task.title)}"`}
                      onClick={() => openTaskModal(task.id)}
                      className="absolute inset-0 rounded focus-visible:outline-2 focus-visible:outline-primary"
                    />
                    <span
                      className={`pointer-events-none relative block text-sm leading-5 ${
                        task.completed
                          ? "text-muted line-through"
                          : "font-medium text-foreground"
                      }`}
                    >
                      <RichLinkText text={task.title} />
                    </span>
                  </div>

                  <div className="mt-1 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[11px] text-muted">
                    <Link
                      href={
                        proj
                          ? buildTodoProjectHref(proj, sec)
                          : "/todos/inbox"
                      }
                      className="inline-flex min-w-0 max-w-full items-center gap-1 transition-colors hover:text-foreground"
                    >
                      {proj ? (
                        proj.icon ? (
                          <ItemIcon
                            icon={proj.icon}
                            imageClassName="size-3 rounded-sm"
                            textClassName="leading-none"
                            compactTextClassName="text-[10px] font-semibold leading-none"
                          />
                        ) : (
                          <span
                            aria-hidden="true"
                            className="inline-flex shrink-0 items-center"
                            style={{ color: `var(--notion-${proj.color})` }}
                          >
                            <Icon name="hash" className="size-3" />
                          </span>
                        )
                      ) : (
                        <Icon name="inbox" className="size-3 shrink-0 text-muted" />
                      )}
                      <span className="truncate">
                        {proj ? projectDisplayName(proj) : "Inbox"}
                      </span>
                    </Link>

                    {subs.length > 0 && (
                      <span className="inline-flex items-center gap-1 tabular-nums">
                        <Icon name="subtasks" className="size-3" />
                        {doneSubs}/{subs.length}
                      </span>
                    )}
                  </div>
                </div>

                <button
                  type="button"
                  aria-label={`Remove "${stripMarkdownLinks(task.title)}" from slot`}
                  title="Remove from slot"
                  onClick={() => unassignTaskFromSlot(slot.id, dateIso, task.id)}
                  className="inline-flex size-6 shrink-0 items-center justify-center rounded text-muted transition-opacity [@media(hover:hover)]:opacity-0 [@media(hover:hover)]:group-hover/item:opacity-100 [@media(hover:hover)]:group-focus-within/item:opacity-100 focus-visible:opacity-100 hover:bg-secondary hover:text-foreground focus-visible:outline-2 focus-visible:outline-primary"
                >
                  <Icon name="x" className="size-3.5" />
                </button>
              </div>
            );
          })}
        </div>
      ) : (
        <p className="rounded-lg border border-dashed border-border/60 bg-canvas/40 px-3 py-2 text-center text-xs text-muted">
          Drop tasks here or click + Task
        </p>
      )}
    </div>
  );
}
