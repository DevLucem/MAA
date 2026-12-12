"use client";

import {
  type FormEvent,
  type ReactNode,
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from "react";
import { Icon } from "../../assets/icons";
import { extractTags } from "../../lib/finance-utils";
import { useTodos } from "../../lib/todos-store";
import { EntityTagsBar } from "../EntityTagsBar";
import {
  buildSectionTree,
  buildTodoInboxUrl,
  buildTodoProjectUrl,
  flattenSectionTree,
  getSectionPathLabel,
  type TodoProject,
  type TodoSection,
  type TodoTask,
  type TodoViewLayout,
} from "../../lib/todos-utils";
import { InlineAddTaskTrigger } from "./TodoSharedBlocks";
import {
  getActiveDraggedTaskId,
  TODO_TASK_DRAG_MIME,
  TodoTaskRow,
} from "./TodoTaskRow";

function legacyCopyText(text: string): boolean {
  const field = Object.assign(document.createElement("textarea"), {
    value: text,
  });
  field.setAttribute("readonly", "");
  field.style.cssText = "position:fixed;inset-block-start:0;opacity:0";
  document.body.append(field);
  field.select();
  try {
    return document.execCommand("copy");
  } finally {
    field.remove();
  }
}

/** Shared clipboard copy feedback hook for Todo views and section links. */
export function useCopyLinkFeedback() {
  const [copiedFeedback, setCopiedFeedback] = useState<{
    key: string;
    ok: boolean;
  } | null>(null);
  const [copyStatusMessage, setCopyStatusMessage] = useState("");
  const copyTimerRef = useRef<number | null>(null);
  const lastCopyAnnouncementRef = useRef("");

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  const copyLink = useCallback(async (key: string, url: string) => {
    let ok = false;
    try {
      await navigator.clipboard.writeText(url);
      ok = true;
    } catch {
      try {
        ok = legacyCopyText(url);
      } catch {
        ok = false;
      }
    }

    if (copyTimerRef.current !== null) {
      window.clearTimeout(copyTimerRef.current);
    }

    let message = ok ? "Copied link" : "Copy failed";
    if (message === lastCopyAnnouncementRef.current) {
      message += "\u00A0";
    }
    lastCopyAnnouncementRef.current = message;

    setCopyStatusMessage("");
    setCopiedFeedback({ key, ok });
    requestAnimationFrame(() => setCopyStatusMessage(message));

    copyTimerRef.current = window.setTimeout(() => {
      setCopiedFeedback(null);
      setCopyStatusMessage("");
      copyTimerRef.current = null;
    }, 2000);
  }, []);

  return { copiedFeedback, copyStatusMessage, copyLink };
}

interface TodoSectionsPanelProps {
  projectId: string | null;
  project?: TodoProject | null;
  layout: TodoViewLayout;
  canManualReorder: boolean;
  sections: TodoSection[];
  unsectionedTasks: TodoTask[];
  tasksBySection: Map<string, TodoTask[]>;
  subtasksByParent: Map<string, TodoTask[]>;
  todayIso: string;
  focusedSectionId: string | null;
  setSectionRef: (id: string, el: HTMLElement | null) => void;
  copiedFeedback: { key: string; ok: boolean } | null;
  onCopyLink: (key: string, url: string) => void;
  emptyListFallback?: ReactNode;
}

/**
 * Recursive sections renderer for both Todo projects and Inbox in List and Board layouts.
 * Supports top-level sections, nested sub-sections, copy-link, inline rename, and drag-and-drop.
 */
export function TodoSectionsPanel({
  projectId,
  project,
  layout,
  canManualReorder,
  sections,
  unsectionedTasks,
  tasksBySection,
  subtasksByParent,
  todayIso,
  focusedSectionId,
  setSectionRef,
  copiedFeedback,
  onCopyLink,
  emptyListFallback,
}: TodoSectionsPanelProps) {
  const { createSection, updateSection, deleteSection, moveTask } = useTodos();
  const newSectionInputId = useId();
  const parentSelectId = useId();

  const [addingSection, setAddingSection] = useState(false);
  const [newSectionName, setNewSectionName] = useState("");
  const [newSectionParentId, setNewSectionParentId] = useState<string>("");
  const [addingSubSectionParentId, setAddingSubSectionParentId] = useState<
    string | null
  >(null);
  const [newSubSectionName, setNewSubSectionName] = useState("");
  const [draggedTaskId, setDraggedTaskId] = useState<string | null>(null);
  const [hoverSectionDrop, setHoverSectionDrop] = useState<
    string | "__none__" | null
  >(null);

  const sectionTree = useMemo(() => buildSectionTree(sections), [sections]);
  const flattenedSections = useMemo(
    () => flattenSectionTree(sections),
    [sections]
  );

  const subtreeTaskCountBySection = useMemo(() => {
    const counts = new Map<string, number>();
    const countNode = (secId: string): number => {
      if (counts.has(secId)) return counts.get(secId)!;
      let total = (tasksBySection.get(secId) ?? []).length;
      for (const child of sectionTree.childrenByParent.get(secId) ?? []) {
        total += countNode(child.id);
      }
      counts.set(secId, total);
      return total;
    };
    for (const sec of sections) countNode(sec.id);
    return counts;
  }, [sectionTree.childrenByParent, sections, tasksBySection]);

  const buildSectionCopyUrl = (sec: { id: string; name?: string | null }) => {
    const origin = window.location.origin;
    return project
      ? buildTodoProjectUrl(project, sec, origin)
      : buildTodoInboxUrl(sec, origin);
  };

  const handleAddTopLevelOrBoardSection = (event: FormEvent) => {
    event.preventDefault();
    const { text, tags } = extractTags(newSectionName, false);
    if (!text.trim()) return;
    createSection(
      projectId,
      text.trim(),
      layout === "board" && newSectionParentId ? newSectionParentId : null,
      tags
    );
    setNewSectionName("");
    setNewSectionParentId("");
    setAddingSection(false);
  };

  const handleAddSubSection = (event: FormEvent, parentSecId: string) => {
    event.preventDefault();
    const { text, tags } = extractTags(newSubSectionName, false);
    if (!text.trim()) return;
    createSection(projectId, text.trim(), parentSecId, tags);
    setNewSubSectionName("");
    setAddingSubSectionParentId(null);
  };

  const openSubSectionComposer = (sec: TodoSection) => {
    if (sec.collapsed) {
      updateSection(sec.id, { collapsed: false });
    }
    setAddingSubSectionParentId(sec.id);
    setNewSubSectionName("");
  };

  const renderTaskList = (
    list: TodoTask[],
    targetSectionId: string | null
  ) => (
    <div>
      {list.map((task, idx) => (
        <TodoTaskRow
          key={task.id}
          task={task}
          todayIso={todayIso}
          subtasks={subtasksByParent.get(task.id) ?? []}
          draggable
          onDragStart={(e) => {
            e.dataTransfer.setData("text/plain", task.id);
            e.dataTransfer.effectAllowed = "move";
            setDraggedTaskId(task.id);
          }}
          onDragOver={(e) => {
            if (
              draggedTaskId ||
              getActiveDraggedTaskId() ||
              e.dataTransfer.types.includes(TODO_TASK_DRAG_MIME)
            ) {
              e.preventDefault();
              e.stopPropagation();
            }
          }}
          onDrop={(e) => {
            e.preventDefault();
            e.stopPropagation();
            const sourceId =
              e.dataTransfer.getData(TODO_TASK_DRAG_MIME) ||
              e.dataTransfer.getData("text/plain") ||
              draggedTaskId ||
              getActiveDraggedTaskId();
            setDraggedTaskId(null);
            setHoverSectionDrop(null);
            if (sourceId && sourceId !== task.id) {
              moveTask(sourceId, {
                projectId,
                sectionId: targetSectionId,
                parentId: null,
                beforeTaskId: task.id,
              });
            }
          }}
          onMoveUp={
            canManualReorder && idx > 0
              ? () =>
                  moveTask(task.id, {
                    projectId,
                    sectionId: targetSectionId,
                    beforeTaskId: list[idx - 1].id,
                  })
              : undefined
          }
          onMoveDown={
            canManualReorder && idx < list.length - 1
              ? () =>
                  moveTask(task.id, {
                    projectId,
                    sectionId: targetSectionId,
                    afterTaskId: list[idx + 1].id,
                  })
              : undefined
          }
        />
      ))}
    </div>
  );

  if (layout === "board") {
    const columns = [
      {
        id: "__none__" as const,
        name: "(No section)",
        sectionId: null as string | null,
        depth: 0,
        parentPath: "",
        section: undefined as TodoSection | undefined,
      },
      ...flattenedSections.map(({ section, depth }) => {
        const fullPath = getSectionPathLabel(sections, section.id);
        const lastSep = fullPath.lastIndexOf(" / ");
        const parentPath = lastSep >= 0 ? fullPath.slice(0, lastSep) : "";
        return {
          id: section.id,
          section,
          name: section.name,
          sectionId: section.id as string | null,
          depth,
          parentPath,
        };
      }),
    ];

    return (
      <div className="flex gap-4 overflow-x-auto pb-4">
        {columns.map((col) => {
          const colTasks =
            col.sectionId === null
              ? unsectionedTasks
              : (tasksBySection.get(col.sectionId) ?? []);
          const isOver = hoverSectionDrop === col.id;
          const isFocusedSec =
            col.sectionId !== null && focusedSectionId === col.sectionId;
          const copyKey = col.sectionId ? `sec:${col.sectionId}` : "";
          const isSecCopied =
            Boolean(copyKey) &&
            copiedFeedback?.key === copyKey &&
            copiedFeedback.ok;
          const isSecFailed =
            Boolean(copyKey) &&
            copiedFeedback?.key === copyKey &&
            !copiedFeedback.ok;

          return (
            <section
              key={col.id}
              ref={
                col.sectionId
                  ? (el) => setSectionRef(col.sectionId!, el)
                  : undefined
              }
              aria-label={col.name}
              onDragOver={(e) => {
                if (
                  !draggedTaskId &&
                  !getActiveDraggedTaskId() &&
                  !e.dataTransfer.types.includes(TODO_TASK_DRAG_MIME)
                ) {
                  return;
                }
                e.preventDefault();
                setHoverSectionDrop(col.id);
              }}
              onDragLeave={() => {
                setHoverSectionDrop((curr) =>
                  curr === col.id ? null : curr
                );
              }}
              onDrop={(e) => {
                e.preventDefault();
                const id =
                  e.dataTransfer.getData(TODO_TASK_DRAG_MIME) ||
                  e.dataTransfer.getData("text/plain") ||
                  draggedTaskId ||
                  getActiveDraggedTaskId();
                setDraggedTaskId(null);
                setHoverSectionDrop(null);
                if (id) {
                  moveTask(id, {
                    projectId,
                    sectionId: col.sectionId,
                    parentId: null,
                  });
                }
              }}
              className={`flex w-72 shrink-0 flex-col rounded-xl border p-3 transition-colors ${
                isOver
                  ? "border-primary bg-secondary/70"
                  : isFocusedSec
                    ? "border-primary/60 bg-secondary/35"
                    : "border-border bg-surface/60"
              }`}
            >
              <div className="group mb-2.5 flex items-start justify-between gap-2 px-1">
                <div className="min-w-0 flex-1">
                  {col.parentPath && (
                    <p
                      className="truncate text-[10px] font-medium text-muted"
                      title={col.parentPath}
                    >
                      {col.parentPath}
                    </p>
                  )}
                  <h2 className="truncate text-xs font-semibold text-foreground">
                    {col.name}
                  </h2>
                  {col.section && (
                    <EntityTagsBar
                      compact
                      tags={col.section.tags ?? []}
                      onChange={(nextTags) =>
                        updateSection(col.section!.id, { tags: nextTags })
                      }
                      className="mt-1"
                    />
                  )}
                </div>
                <div className="flex shrink-0 items-center gap-0.5">
                  {col.section && (
                    <>
                      <button
                        type="button"
                        aria-label={`Add sub-section to ${col.name}`}
                        title="Add sub-section"
                        onClick={() => openSubSectionComposer(col.section!)}
                        className="inline-flex min-h-6 min-w-6 items-center justify-center rounded text-muted transition-opacity [@media(hover:hover)]:opacity-0 [@media(hover:hover)]:group-hover:opacity-100 [@media(hover:hover)]:group-focus-within:opacity-100 focus-visible:opacity-100 hover:bg-secondary hover:text-foreground focus-visible:outline-2 focus-visible:outline-primary"
                      >
                        <Icon name="plus" className="size-3.5" />
                      </button>
                      <button
                        type="button"
                        aria-label={`Copy link to section ${col.name}`}
                        title="Copy section link"
                        data-copied={isSecCopied ? "" : undefined}
                        data-failed={isSecFailed ? "" : undefined}
                        onClick={() =>
                          onCopyLink(copyKey, buildSectionCopyUrl(col.section!))
                        }
                        className={`inline-flex min-h-6 min-w-6 items-center justify-center rounded transition-opacity [@media(hover:hover)]:opacity-0 [@media(hover:hover)]:group-hover:opacity-100 [@media(hover:hover)]:group-focus-within:opacity-100 data-[copied]:opacity-100 data-[failed]:opacity-100 focus-visible:opacity-100 hover:bg-secondary focus-visible:outline-2 focus-visible:outline-primary ${
                          isSecCopied
                            ? "text-success"
                            : isSecFailed
                              ? "text-danger"
                              : "text-muted hover:text-foreground"
                        }`}
                      >
                        <Icon
                          name={isSecCopied ? "check-circle" : "link"}
                          className="size-3.5"
                        />
                      </button>
                    </>
                  )}
                  <span className="ps-0.5 text-[11px] text-muted tabular-nums">
                    {colTasks.length}
                  </span>
                </div>
              </div>

              {col.sectionId && addingSubSectionParentId === col.sectionId && (
                <form
                  onSubmit={(e) => handleAddSubSection(e, col.sectionId!)}
                  className="mb-2.5 space-y-2 rounded-lg border border-border bg-canvas p-2.5"
                >
                  <input
                    type="text"
                    autoFocus
                    value={newSubSectionName}
                    onChange={(e) => setNewSubSectionName(e.target.value)}
                    placeholder="Sub-section name"
                    className="h-7 w-full rounded-md border border-border bg-surface px-2 text-xs text-foreground placeholder:text-muted focus-visible:outline-2 focus-visible:outline-primary"
                  />
                  <div className="flex justify-end gap-1.5">
                    <button
                      type="button"
                      onClick={() => setAddingSubSectionParentId(null)}
                      className="h-6 rounded px-2 text-[11px] text-muted hover:bg-secondary"
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      disabled={!newSubSectionName.trim()}
                      className="primary h-6 rounded px-2.5 text-[11px] font-medium disabled:opacity-45"
                    >
                      Add
                    </button>
                  </div>
                </form>
              )}

              <div className="space-y-2">
                {colTasks.map((task) => (
                  <TodoTaskRow
                    key={task.id}
                    task={task}
                    variant="card"
                    todayIso={todayIso}
                    subtasks={subtasksByParent.get(task.id) ?? []}
                    draggable
                    onDragStart={(e) => {
                      e.dataTransfer.setData("text/plain", task.id);
                      e.dataTransfer.effectAllowed = "move";
                      setDraggedTaskId(task.id);
                    }}
                    onDragOver={(e) => {
                      if (
                        draggedTaskId ||
                        getActiveDraggedTaskId() ||
                        e.dataTransfer.types.includes(TODO_TASK_DRAG_MIME)
                      ) {
                        e.preventDefault();
                      }
                    }}
                    onDrop={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      const sourceId =
                        e.dataTransfer.getData(TODO_TASK_DRAG_MIME) ||
                        e.dataTransfer.getData("text/plain") ||
                        draggedTaskId ||
                        getActiveDraggedTaskId();
                      setDraggedTaskId(null);
                      setHoverSectionDrop(null);
                      if (sourceId && sourceId !== task.id) {
                        moveTask(sourceId, {
                          projectId,
                          sectionId: col.sectionId,
                          parentId: null,
                          beforeTaskId: task.id,
                        });
                      }
                    }}
                  />
                ))}
              </div>

              <div className="mt-2 pt-1">
                <InlineAddTaskTrigger
                  compact
                  defaultProjectId={projectId}
                  defaultSectionId={col.sectionId}
                />
              </div>
            </section>
          );
        })}

        {/* Add section column */}
        <div className="w-72 shrink-0">
          {addingSection ? (
            <form
              onSubmit={handleAddTopLevelOrBoardSection}
              className="space-y-2 rounded-xl border border-border bg-surface p-3"
            >
              <input
                type="text"
                autoFocus
                value={newSectionName}
                onChange={(e) => setNewSectionName(e.target.value)}
                placeholder="Section name"
                className="h-8 w-full rounded-md border border-border bg-canvas px-2.5 text-xs text-foreground placeholder:text-muted focus-visible:outline-2 focus-visible:outline-primary"
              />
              {flattenedSections.length > 0 && (
                <div className="space-y-1">
                  <label
                    htmlFor={parentSelectId}
                    className="block text-[11px] font-medium text-muted"
                  >
                    Inside section (optional)
                  </label>
                  <select
                    id={parentSelectId}
                    value={newSectionParentId}
                    onChange={(e) => setNewSectionParentId(e.target.value)}
                    className="h-8 w-full rounded-md border border-border bg-canvas px-2 text-xs text-foreground focus-visible:outline-2 focus-visible:outline-primary"
                  >
                    <option value="">Top-level section</option>
                    {flattenedSections.map(({ section, depth }) => (
                      <option key={section.id} value={section.id}>
                        {"\u00A0".repeat(depth * 2)}
                        {section.name}
                      </option>
                    ))}
                  </select>
                </div>
              )}
              <div className="flex justify-end gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    setAddingSection(false);
                    setNewSectionParentId("");
                  }}
                  className="h-7 rounded-md px-2.5 text-xs text-muted hover:bg-secondary"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={!newSectionName.trim()}
                  className="primary h-7 rounded-md px-3 text-xs font-medium disabled:opacity-45"
                >
                  Add section
                </button>
              </div>
            </form>
          ) : (
            <button
              type="button"
              onClick={() => setAddingSection(true)}
              className="flex w-full items-center justify-center gap-1.5 rounded-xl border border-dashed border-border py-3 text-xs font-medium text-muted transition-colors hover:border-primary hover:text-primary"
            >
              <Icon name="plus" className="size-3.5" />
              <span>Add section</span>
            </button>
          )}
        </div>
      </div>
    );
  }

  const renderSectionNode = (sec: TodoSection, depth: number): ReactNode => {
    const secTasks = tasksBySection.get(sec.id) ?? [];
    const childSections = sectionTree.childrenByParent.get(sec.id) ?? [];
    const totalCount =
      subtreeTaskCountBySection.get(sec.id) ?? secTasks.length;
    const isOver = hoverSectionDrop === sec.id;
    const isFocusedSec = focusedSectionId === sec.id;
    const secCopyKey = `sec:${sec.id}`;
    const isSecCopied =
      copiedFeedback?.key === secCopyKey && copiedFeedback.ok;
    const isSecFailed =
      copiedFeedback?.key === secCopyKey && !copiedFeedback.ok;

    return (
      <section
        key={sec.id}
        ref={(el) => setSectionRef(sec.id, el)}
        aria-label={sec.name}
        onDragOver={(e) => {
          if (
            !draggedTaskId &&
            !getActiveDraggedTaskId() &&
            !e.dataTransfer.types.includes(TODO_TASK_DRAG_MIME)
          ) {
            return;
          }
          e.preventDefault();
          e.stopPropagation();
          setHoverSectionDrop(sec.id);
        }}
        onDragLeave={(e) => {
          const nextTarget = e.relatedTarget as Node | null;
          if (nextTarget && e.currentTarget.contains(nextTarget)) return;
          setHoverSectionDrop((curr) => (curr === sec.id ? null : curr));
        }}
        onDrop={(e) => {
          e.preventDefault();
          e.stopPropagation();
          const id =
            e.dataTransfer.getData(TODO_TASK_DRAG_MIME) ||
            e.dataTransfer.getData("text/plain") ||
            draggedTaskId ||
            getActiveDraggedTaskId();
          setDraggedTaskId(null);
          setHoverSectionDrop(null);
          if (id) {
            moveTask(id, { projectId, sectionId: sec.id, parentId: null });
          }
        }}
        className={`space-y-1 rounded-lg transition-colors ${
          isOver
            ? "bg-secondary/40 p-1"
            : isFocusedSec
              ? "bg-secondary/20 p-2 ring-1 ring-primary/50"
              : ""
        }`}
      >
        <div className="group flex items-center justify-between gap-2 border-b border-border pb-1.5">
          <div className="flex min-w-0 flex-1 items-center gap-1.5">
            <button
              type="button"
              aria-label={`Toggle section ${sec.name}`}
              aria-expanded={!sec.collapsed}
              onClick={() =>
                updateSection(sec.id, { collapsed: !sec.collapsed })
              }
              className="inline-flex size-6 shrink-0 items-center justify-center rounded text-muted hover:bg-secondary hover:text-foreground"
            >
              <Icon
                name="chevron-right"
                className={`size-3.5 transition-transform ${
                  !sec.collapsed ? "rotate-90" : ""
                }`}
              />
            </button>

            <input
              type="text"
              data-linkable="markdown"
              aria-label="Section name"
              value={sec.name}
              onChange={(e) => {
                const { text, tags: found } = extractTags(e.target.value, true);
                if (found.length > 0) {
                  const existing = sec.tags ?? [];
                  const merged = [
                    ...existing,
                    ...found.filter((t) => !existing.includes(t)),
                  ];
                  updateSection(sec.id, { name: text, tags: merged });
                } else {
                  updateSection(sec.id, { name: e.target.value });
                }
              }}
              onBlur={() => {
                const { text, tags: found } = extractTags(sec.name, false);
                if (found.length > 0) {
                  const existing = sec.tags ?? [];
                  const merged = [
                    ...existing,
                    ...found.filter((t) => !existing.includes(t)),
                  ];
                  updateSection(sec.id, { name: text, tags: merged });
                }
              }}
              className={`min-w-0 flex-1 rounded bg-transparent px-1 py-0.5 font-semibold text-foreground focus-visible:outline-2 focus-visible:outline-primary ${
                depth > 0 ? "text-xs" : "text-sm"
              }`}
            />
            <EntityTagsBar
              compact
              tags={sec.tags ?? []}
              onChange={(nextTags) => updateSection(sec.id, { tags: nextTags })}
              className="shrink-0"
            />
            <span className="shrink-0 text-xs text-muted tabular-nums">
              {totalCount}
            </span>
          </div>

          <div className="flex shrink-0 items-center gap-0.5">
            <button
              type="button"
              aria-label={`Add sub-section to ${sec.name}`}
              title="Add sub-section"
              onClick={() => openSubSectionComposer(sec)}
              className="inline-flex size-6 shrink-0 items-center justify-center rounded text-muted opacity-100 transition-opacity [@media(hover:hover)]:opacity-0 [@media(hover:hover)]:group-focus-within:opacity-100 [@media(hover:hover)]:group-hover:opacity-100 hover:bg-secondary hover:text-foreground focus-visible:opacity-100"
            >
              <Icon name="plus" className="size-3.5" />
            </button>

            <button
              type="button"
              aria-label={`Copy link to section ${sec.name}`}
              title="Copy section link"
              data-copied={isSecCopied ? "" : undefined}
              data-failed={isSecFailed ? "" : undefined}
              onClick={() => onCopyLink(secCopyKey, buildSectionCopyUrl(sec))}
              className={`inline-flex min-h-6 min-w-6 shrink-0 items-center justify-center rounded transition-opacity [@media(hover:hover)]:opacity-0 [@media(hover:hover)]:group-hover:opacity-100 [@media(hover:hover)]:group-focus-within:opacity-100 data-[copied]:opacity-100 data-[failed]:opacity-100 focus-visible:opacity-100 hover:bg-secondary focus-visible:outline-2 focus-visible:outline-primary ${
                isSecCopied
                  ? "text-success"
                  : isSecFailed
                    ? "text-danger"
                    : "text-muted hover:text-foreground"
              }`}
            >
              <Icon
                name={isSecCopied ? "check-circle" : "link"}
                className="size-3.5"
              />
            </button>

            <button
              type="button"
              aria-label={`Delete section ${sec.name}`}
              title="Delete section"
              onClick={() => deleteSection(sec.id)}
              className="inline-flex size-6 shrink-0 items-center justify-center rounded text-muted opacity-100 transition-opacity [@media(hover:hover)]:opacity-0 [@media(hover:hover)]:group-focus-within:opacity-100 [@media(hover:hover)]:group-hover:opacity-100 hover:bg-danger/15 hover:text-danger focus-visible:opacity-100"
            >
              <Icon name="trash" className="size-3.5" />
            </button>
          </div>
        </div>

        {!sec.collapsed && (
          <div className="ms-3 space-y-2.5 border-s border-border/60 ps-4 pt-1">
            <div className="space-y-1">
              {secTasks.length > 0 && renderTaskList(secTasks, sec.id)}
              <InlineAddTaskTrigger
                compact
                defaultProjectId={projectId}
                defaultSectionId={sec.id}
              />
            </div>

            {addingSubSectionParentId === sec.id && (
              <form
                onSubmit={(e) => handleAddSubSection(e, sec.id)}
                className="flex flex-wrap items-center gap-2 rounded-lg border border-border bg-surface p-2.5"
              >
                <input
                  type="text"
                  data-linkable="markdown"
                  autoFocus
                  value={newSubSectionName}
                  onChange={(e) => setNewSubSectionName(e.target.value)}
                  placeholder={`Sub-section inside ${sec.name || "section"}`}
                  className="h-8 min-w-44 flex-1 rounded-md border border-border bg-canvas px-2.5 text-xs text-foreground placeholder:text-muted focus-visible:outline-2 focus-visible:outline-primary"
                />
                <button
                  type="submit"
                  disabled={!newSubSectionName.trim()}
                  className="primary h-8 rounded-md px-3 text-xs font-medium disabled:opacity-45"
                >
                  Add sub-section
                </button>
                <button
                  type="button"
                  onClick={() => setAddingSubSectionParentId(null)}
                  className="h-8 rounded-md border border-border px-3 text-xs text-muted hover:bg-secondary"
                >
                  Cancel
                </button>
              </form>
            )}

            {childSections.length > 0 && (
              <div className="space-y-4 pt-1">
                {childSections.map((child) =>
                  renderSectionNode(child, depth + 1)
                )}
              </div>
            )}
          </div>
        )}
      </section>
    );
  };

  return (
    <div className="space-y-6">
      {/* Unsectioned tasks */}
      <section
        aria-label="Unsectioned tasks"
        onDragOver={(e) => {
          if (
            !draggedTaskId &&
            !getActiveDraggedTaskId() &&
            !e.dataTransfer.types.includes(TODO_TASK_DRAG_MIME)
          ) {
            return;
          }
          e.preventDefault();
          setHoverSectionDrop("__none__");
        }}
        onDragLeave={() => {
          setHoverSectionDrop((curr) => (curr === "__none__" ? null : curr));
        }}
        onDrop={(e) => {
          e.preventDefault();
          const id =
            e.dataTransfer.getData(TODO_TASK_DRAG_MIME) ||
            e.dataTransfer.getData("text/plain") ||
            draggedTaskId ||
            getActiveDraggedTaskId();
          setDraggedTaskId(null);
          setHoverSectionDrop(null);
          if (id) {
            moveTask(id, { projectId, sectionId: null, parentId: null });
          }
        }}
        className={`space-y-1 rounded-lg transition-colors ${
          hoverSectionDrop === "__none__" ? "bg-secondary/40 p-1" : ""
        }`}
      >
        {unsectionedTasks.length > 0 &&
          renderTaskList(unsectionedTasks, null)}
        <InlineAddTaskTrigger
          defaultProjectId={projectId}
          defaultSectionId={null}
        />
      </section>

      {emptyListFallback}

      {/* Sections tree */}
      {sectionTree.roots.map((sec) => renderSectionNode(sec, 0))}

      {/* Add top-level section inline trigger */}
      <div>
        {addingSection ? (
          <form
            onSubmit={handleAddTopLevelOrBoardSection}
            className="flex flex-wrap items-center gap-2 rounded-lg border border-border bg-surface p-3"
          >
            <label htmlFor={newSectionInputId} className="sr-only">
              Section name
            </label>
            <input
              id={newSectionInputId}
              type="text"
              autoFocus
              value={newSectionName}
              onChange={(e) => setNewSectionName(e.target.value)}
              placeholder="Name this section"
              className="h-8 min-w-48 flex-1 rounded-md border border-border bg-canvas px-2.5 text-xs text-foreground placeholder:text-muted focus-visible:outline-2 focus-visible:outline-primary"
            />
            <button
              type="submit"
              disabled={!newSectionName.trim()}
              className="primary h-8 rounded-md px-3 text-xs font-medium disabled:opacity-45"
            >
              Add section
            </button>
            <button
              type="button"
              onClick={() => setAddingSection(false)}
              className="h-8 rounded-md border border-border px-3 text-xs text-muted hover:bg-secondary"
            >
              Cancel
            </button>
          </form>
        ) : (
          <button
            type="button"
            onClick={() => setAddingSection(true)}
            className="flex w-full items-center justify-center gap-2 py-2 text-xs font-medium text-muted transition-colors hover:text-primary"
          >
            <span className="h-px flex-1 bg-border" />
            <span>+ Add section</span>
            <span className="h-px flex-1 bg-border" />
          </button>
        )}
      </div>
    </div>
  );
}
