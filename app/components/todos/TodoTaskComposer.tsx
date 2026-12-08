"use client";

import {
  type FormEvent,
  type KeyboardEvent,
  useId,
  useMemo,
  useRef,
  useState,
} from "react";
import { Icon } from "../../assets/icons";
import { ItemIcon } from "../ItemIcon";
import { useTodos } from "../../lib/todos-store";
import {
  addDaysIso,
  adjustDismissedSpans,
  areRecurrencesEqual,
  type DismissedTokenSpan,
  flattenProjectTree,
  flattenSectionTree,
  formatRecurrenceLabel,
  formatTodoDueLabel,
  getDefaultDueDateForRecurrence,
  getNextWeekendIso,
  getNextWeekMondayIso,
  normalizeLabelName,
  type ParsedQuickTodoToken,
  parseTodoQuickInput,
  PRIORITY_META,
  projectDisplayName,
  type TodoPriority,
  type TodoRecurrence,
  type TodoTask,
} from "../../lib/todos-utils";
import { useNowTimeHm, useTodayIsoDate } from "../../lib/use-client-date";
import { useDismissible } from "../../lib/use-dismissible";
import { useWorkspaceTags } from "../../lib/use-workspace-tags";
import { RichDescriptionEditor } from "../RichDescriptionEditor";
import { InlineLinkChips } from "../RichLinkText";
import { SmartTaskTitleInput } from "./SmartTaskTitleInput";
import { TodoRecurrenceControl } from "./TodoRecurrenceControl";

type PickerKind = "date" | "priority" | "labels" | "project" | null;

export interface TodoTaskComposerProps {
  mode?: "create" | "edit";
  task?: TodoTask;
  defaultProjectId?: string | null;
  defaultSectionId?: string | null;
  defaultParentId?: string | null;
  defaultDueDate?: string;
  defaultPriority?: TodoPriority;
  defaultLabels?: string[];
  autoFocus?: boolean;
  compact?: boolean;
  onCancel: () => void;
  onSaved?: (task: TodoTask) => void;
}

/** Todoist-style inline & modal task composer with smart natural-language token parsing and metadata pickers. */
export function TodoTaskComposer({
  mode = "create",
  task,
  defaultProjectId = null,
  defaultSectionId = null,
  defaultParentId = null,
  defaultDueDate = "",
  defaultPriority = 4,
  defaultLabels = [],
  autoFocus = true,
  compact = false,
  onCancel,
  onSaved,
}: TodoTaskComposerProps) {
  const todayIso = useTodayIsoDate() ?? "";
  const nowTimeHm = useNowTimeHm();
  const { projects, sections, labels: allLabels, upsertLabel, createTask, updateTask } =
    useTodos();
  const { tags: globalTags } = useWorkspaceTags();

  const availableTagNames = useMemo(() => {
    const merged = new Set<string>();
    for (const lbl of allLabels) merged.add(lbl.name);
    for (const tag of globalTags) merged.add(tag);
    return Array.from(merged);
  }, [allLabels, globalTags]);

  const titleInputId = useId();
  const descInputId = useId();
  const newLabelInputId = useId();
  const pickerContainerRef = useRef<HTMLDivElement>(null);

  const [title, setTitle] = useState(task?.title ?? "");
  const [description, setDescription] = useState(task?.description ?? "");
  const [projectId, setProjectId] = useState<string | null>(
    task ? task.projectId : defaultProjectId
  );
  const [sectionId, setSectionId] = useState<string | null>(
    task ? (task.sectionId ?? null) : defaultSectionId
  );
  const [priority, setPriority] = useState<TodoPriority>(
    task ? task.priority : defaultPriority
  );
  const [dueDate, setDueDate] = useState<string>(
    task ? (task.dueDate ?? "") : defaultDueDate
  );
  const [dueTime, setDueTime] = useState<string>(task?.dueTime ?? "");
  const [dueEndTime, setDueEndTime] = useState<string>(task?.dueEndTime ?? "");
  const [recurrence, setRecurrence] = useState<TodoRecurrence | undefined>(
    task?.recurrence
  );
  const [selectedLabels, setSelectedLabels] = useState<string[]>(
    task ? task.labels : defaultLabels
  );

  const [dismissedSpans, setDismissedSpans] = useState<DismissedTokenSpan[]>(
    () => {
      if (mode !== "edit" || !task?.title.trim()) return [];
      return parseTodoQuickInput(task.title, todayIso, projects, {
        sections,
        currentProjectId: task.projectId,
      }).tokens.map((t) => ({ start: t.start, end: t.end, text: t.text }));
    }
  );
  const [touchedFields, setTouchedFields] = useState<{
    priority?: boolean;
    dueDate?: boolean;
    dueTime?: boolean;
    recurrence?: boolean;
    project?: boolean;
    section?: boolean;
  }>({});
  const [openPicker, setOpenPicker] = useState<PickerKind>(null);
  const [newLabelText, setNewLabelText] = useState("");

  useDismissible(openPicker !== null, [pickerContainerRef], () =>
    setOpenPicker(null)
  );

  const parsedPreview = useMemo(() => {
    if (!title.trim()) return null;
    return parseTodoQuickInput(title, todayIso, projects, {
      ignoredSpans: dismissedSpans,
      sections,
      currentProjectId: projectId,
    });
  }, [dismissedSpans, projectId, projects, sections, title, todayIso]);

  const effectivePriority: TodoPriority =
    !touchedFields.priority && parsedPreview?.priority
      ? parsedPreview.priority
      : priority;
  const effectiveDueDate: string =
    !touchedFields.dueDate && parsedPreview?.dueDate
      ? !parsedPreview.dueDateInferred
        ? parsedPreview.dueDate
        : dueDate || parsedPreview.dueDate
      : dueDate;
  const effectiveDueTime: string =
    !touchedFields.dueTime && parsedPreview?.dueTime
      ? parsedPreview.dueTime
      : dueTime;
  const effectiveDueEndTime: string =
    !touchedFields.dueTime && (parsedPreview?.dueTime || parsedPreview?.endTime)
      ? (parsedPreview.endTime ?? "")
      : dueEndTime;
  const effectiveRecurrence: TodoRecurrence | undefined =
    !touchedFields.recurrence && parsedPreview?.recurrence
      ? parsedPreview.recurrence
      : recurrence;
  const effectiveProjectId: string | null =
    defaultParentId
      ? projectId
      : !touchedFields.project && parsedPreview?.projectId !== undefined
        ? parsedPreview.projectId
        : projectId;
  const effectiveSectionId: string | null =
    !touchedFields.section && parsedPreview?.sectionId
      ? parsedPreview.sectionId
      : effectiveProjectId === projectId
        ? sectionId
        : null;
  const effectiveLabels = useMemo(() => {
    const merged = new Set(selectedLabels);
    if (parsedPreview) {
      for (const l of parsedPreview.labels) merged.add(l);
    }
    return [...merged];
  }, [parsedPreview, selectedLabels]);

  const flattenedProjects = useMemo(
    () => flattenProjectTree(projects),
    [projects]
  );

  const sectionsForSelectedProject = useMemo(
    () =>
      flattenSectionTree(
        sections.filter((s) => s.projectId === effectiveProjectId)
      ),
    [effectiveProjectId, sections]
  );

  const selectedProjectObj = useMemo(
    () =>
      effectiveProjectId
        ? projects.find((p) => p.id === effectiveProjectId) ?? null
        : null,
    [effectiveProjectId, projects]
  );

  const dueSummary = useMemo(() => {
    if (!effectiveDueDate) return null;
    return formatTodoDueLabel(
      effectiveDueDate,
      effectiveDueTime || undefined,
      todayIso,
      effectiveDueEndTime || undefined,
      nowTimeHm
    );
  }, [effectiveDueDate, effectiveDueEndTime, effectiveDueTime, nowTimeHm, todayIso]);

  const handleToggleLabel = (rawName: string) => {
    const norm = normalizeLabelName(rawName);
    if (!norm) return;
    setSelectedLabels((prev) =>
      prev.includes(norm) ? prev.filter((l) => l !== norm) : [...prev, norm]
    );
  };

  const handleCreateInlineLabel = () => {
    const norm = normalizeLabelName(newLabelText);
    if (!norm) return;
    upsertLabel(norm, "blue");
    setSelectedLabels((prev) => (prev.includes(norm) ? prev : [...prev, norm]));
    setNewLabelText("");
  };

  const handleSubmit = (event?: FormEvent) => {
    event?.preventDefault();
    const finalTitle = (parsedPreview?.cleanedTitle || title).trim();
    if (!finalTitle) return;

    if (mode === "edit" && task) {
      updateTask(task.id, {
        title: finalTitle,
        description: description.trim() || undefined,
        projectId: effectiveProjectId,
        sectionId: effectiveSectionId,
        priority: effectivePriority,
        dueDate: effectiveDueDate || undefined,
        dueTime: effectiveDueDate && effectiveDueTime ? effectiveDueTime : undefined,
        dueEndTime:
          effectiveDueDate && effectiveDueTime && effectiveDueEndTime
            ? effectiveDueEndTime
            : undefined,
        recurrence: effectiveRecurrence,
        labels: effectiveLabels,
      });
      onSaved?.(task);
      return;
    }

    const created = createTask({
      title: finalTitle,
      description: description.trim() || undefined,
      projectId: defaultParentId ? undefined : effectiveProjectId,
      sectionId: !defaultParentId ? effectiveSectionId : null,
      parentId: defaultParentId,
      priority: effectivePriority,
      dueDate: effectiveDueDate || undefined,
      dueTime: effectiveDueDate && effectiveDueTime ? effectiveDueTime : undefined,
      dueEndTime:
        effectiveDueDate && effectiveDueTime && effectiveDueEndTime
          ? effectiveDueEndTime
          : undefined,
      recurrence: effectiveRecurrence,
      labels: effectiveLabels,
    });
    onSaved?.(created);
  };

  const handleTitleChange = (nextValue: string) => {
    const nextDismissed = adjustDismissedSpans(title, nextValue, dismissedSpans);
    const nextParsed = nextValue.trim()
      ? parseTodoQuickInput(nextValue, todayIso, projects, {
          ignoredSpans: nextDismissed,
          sections,
          currentProjectId: projectId,
        })
      : null;

    setTouchedFields((prev) => {
      const prevExplicitDate =
        parsedPreview?.dueDate && !parsedPreview.dueDateInferred
          ? parsedPreview.dueDate
          : undefined;
      const nextExplicitDate =
        nextParsed?.dueDate && !nextParsed.dueDateInferred
          ? nextParsed.dueDate
          : undefined;

      let changed = false;
      const updated = { ...prev };
      if (prev.priority && nextParsed?.priority !== parsedPreview?.priority) {
        delete updated.priority;
        changed = true;
      }
      if (prev.dueDate && nextExplicitDate !== prevExplicitDate) {
        delete updated.dueDate;
        changed = true;
      }
      if (
        prev.dueTime &&
        (nextParsed?.dueTime !== parsedPreview?.dueTime ||
          nextParsed?.endTime !== parsedPreview?.endTime)
      ) {
        delete updated.dueTime;
        changed = true;
      }
      if (
        prev.recurrence &&
        !areRecurrencesEqual(nextParsed?.recurrence, parsedPreview?.recurrence)
      ) {
        delete updated.recurrence;
        changed = true;
      }
      if (prev.project && nextParsed?.projectId !== parsedPreview?.projectId) {
        delete updated.project;
        changed = true;
      }
      if (prev.section && nextParsed?.sectionId !== parsedPreview?.sectionId) {
        delete updated.section;
        changed = true;
      }
      return changed ? updated : prev;
    });

    setDismissedSpans(nextDismissed);
    setTitle(nextValue);
  };

  const handleDismissToken = (token: ParsedQuickTodoToken) => {
    setDismissedSpans((prev) => [
      ...prev,
      { start: token.start, end: token.end, text: token.text },
    ]);
  };

  const handleTitleEscape = () => {
    if (openPicker) {
      setOpenPicker(null);
    } else {
      onCancel();
    }
  };

  const handleContainerKeyDownCapture = (
    event: KeyboardEvent<HTMLDivElement>
  ) => {
    if (event.key === "Escape" && openPicker !== null) {
      event.preventDefault();
      event.stopPropagation();
      setOpenPicker(null);
    }
  };

  return (
    <div
      ref={pickerContainerRef}
      data-mention-context="todos"
      onKeyDownCapture={handleContainerKeyDownCapture}
      className={`rounded-xl border border-border bg-canvas ${
        compact ? "p-3" : "p-3.5"
      }`}
    >
      <form onSubmit={handleSubmit} className="space-y-2.5">
        <div className="space-y-1">
          <label htmlFor={titleInputId} className="sr-only">
            Task name
          </label>
          <div className="-mx-1">
            <SmartTaskTitleInput
              id={titleInputId}
              autoFocus={autoFocus}
              value={title}
              tokens={parsedPreview?.tokens ?? []}
              taskProjectId={effectiveProjectId}
              canMoveProject={!defaultParentId}
              onMentionMove={(move) => {
                if ("sectionId" in move) {
                  if ("projectId" in move && move.projectId !== undefined) {
                    setProjectId(move.projectId);
                  }
                  setSectionId(move.sectionId ?? null);
                  setTouchedFields((p) => ({
                    ...p,
                    project: true,
                    section: true,
                  }));
                } else if ("projectId" in move) {
                  setProjectId(move.projectId ?? null);
                  setSectionId(null);
                  setTouchedFields((p) => ({
                    ...p,
                    project: true,
                    section: true,
                  }));
                }
              }}
              onChange={handleTitleChange}
              onDismissToken={handleDismissToken}
              onSubmit={handleSubmit}
              onEscape={handleTitleEscape}
              placeholder={
                mode === "create"
                  ? "Task name (try: Pay rent tomorrow 9am p1 #finance #Home)"
                  : "Task name (supports tomorrow, p1, #tag, #project, every 2 months)"
              }
              className="px-1 py-0.5 text-sm leading-7 font-medium"
              textareaClassName="text-foreground placeholder:text-muted/70"
            />
          </div>

          <label htmlFor={descInputId} className="sr-only">
            Description
          </label>
          <RichDescriptionEditor
            id={descInputId}
            ariaLabel="Description"
            value={description}
            onChange={setDescription}
            onSubmitShortcut={handleSubmit}
            onEscape={onCancel}
            compact
            placeholder="Description"
            className="min-h-7 w-full bg-transparent text-xs text-muted"
          />
          <InlineLinkChips text={title} />
        </div>

        {/* Metadata action pills */}
        <div className="relative flex flex-wrap items-center gap-1.5">
          {/* Due date button */}
          <div className="relative">
            <button
              type="button"
              aria-expanded={openPicker === "date"}
              onClick={() =>
                setOpenPicker((curr) => (curr === "date" ? null : "date"))
              }
              className={`inline-flex h-7 items-center gap-1.5 rounded-md border px-2 text-xs transition-colors focus-visible:outline-2 focus-visible:outline-primary ${
                dueSummary
                  ? "border-border bg-secondary/70 font-medium text-foreground"
                  : "border-border text-muted hover:bg-secondary hover:text-foreground"
              }`}
            >
              <Icon
                name="calendar"
                className={`size-3.5 ${
                  dueSummary?.tone === "overdue"
                    ? "text-danger"
                    : dueSummary?.tone === "today"
                      ? "text-success"
                      : "text-muted"
                }`}
              />
              <span>{dueSummary ? dueSummary.label : "Due date"}</span>
              {effectiveRecurrence && (
                <span
                  title={formatRecurrenceLabel(effectiveRecurrence)}
                  className="inline-flex items-center gap-1 text-primary"
                >
                  <Icon name="repeat" className="size-3" />
                  <span>{formatRecurrenceLabel(effectiveRecurrence)}</span>
                </span>
              )}
            </button>

            {openPicker === "date" && (
              <div
                role="dialog"
                aria-label="Choose due date"
                className="absolute start-0 top-full z-40 mt-1 w-72 rounded-lg border border-border bg-canvas p-2.5 shadow-xl"
              >
                <div className="space-y-1">
                  {todayIso && (
                    <>
                      <button
                        type="button"
                        onClick={() => {
                          setDueDate(todayIso);
                          setTouchedFields((p) => ({ ...p, dueDate: true }));
                          setOpenPicker(null);
                        }}
                        className="flex w-full items-center justify-between rounded-md px-2 py-1.5 text-xs text-foreground hover:bg-secondary"
                      >
                        <span className="flex items-center gap-2">
                          <Icon name="calendar" className="size-3.5 text-success" />
                          Today
                        </span>
                        <span className="text-muted">
                          {formatTodoDueLabel(todayIso, undefined, todayIso).label}
                        </span>
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          setDueDate(addDaysIso(todayIso, 1));
                          setTouchedFields((p) => ({ ...p, dueDate: true }));
                          setOpenPicker(null);
                        }}
                        className="flex w-full items-center justify-between rounded-md px-2 py-1.5 text-xs text-foreground hover:bg-secondary"
                      >
                        <span className="flex items-center gap-2">
                          <Icon
                            name="sun"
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
                          setDueDate(getNextWeekendIso(todayIso));
                          setTouchedFields((p) => ({ ...p, dueDate: true }));
                          setOpenPicker(null);
                        }}
                        className="flex w-full items-center justify-between rounded-md px-2 py-1.5 text-xs text-foreground hover:bg-secondary"
                      >
                        <span className="flex items-center gap-2">
                          <Icon
                            name="calendar"
                            className="size-3.5 text-primary"
                          />
                          This weekend
                        </span>
                        <span className="text-muted">
                          {getNextWeekendIso(todayIso)}
                        </span>
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          setDueDate(getNextWeekMondayIso(todayIso));
                          setTouchedFields((p) => ({ ...p, dueDate: true }));
                          setOpenPicker(null);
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
                    </>
                  )}

                  {effectiveDueDate && (
                    <button
                      type="button"
                      onClick={() => {
                        setDueDate("");
                        setDueTime("");
                        setDueEndTime("");
                        setRecurrence(undefined);
                        setTouchedFields((p) => ({
                          ...p,
                          dueDate: true,
                          dueTime: true,
                          recurrence: true,
                        }));
                        setOpenPicker(null);
                      }}
                      className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-xs text-muted hover:bg-secondary hover:text-danger"
                    >
                      <Icon name="x" className="size-3.5" />
                      No date
                    </button>
                  )}
                </div>

                <hr className="my-2 border-border" />

                <div className="space-y-2">
                  <div className="flex items-center gap-1.5">
                    <input
                      type="date"
                      aria-label="Custom due date"
                      value={effectiveDueDate}
                      onChange={(e) => {
                        const val = e.target.value;
                        setDueDate(val);
                        if (!val) {
                          setDueTime("");
                          setDueEndTime("");
                          setRecurrence(undefined);
                          setTouchedFields((p) => ({
                            ...p,
                            dueDate: true,
                            dueTime: true,
                            recurrence: true,
                          }));
                        } else {
                          setTouchedFields((p) => ({ ...p, dueDate: true }));
                        }
                      }}
                      className="h-8 min-w-0 flex-1 rounded-md border border-border bg-surface px-2 text-xs text-foreground focus-visible:outline-2 focus-visible:outline-primary"
                    />
                    <input
                      type="time"
                      aria-label="Due time"
                      value={effectiveDueTime}
                      onChange={(e) => {
                        const val = e.target.value;
                        setDueTime(val);
                        if (!val) setDueEndTime("");
                        if (val && !effectiveDueDate && todayIso) {
                          setDueDate(todayIso);
                          setTouchedFields((p) => ({
                            ...p,
                            dueDate: true,
                            dueTime: true,
                          }));
                        } else {
                          setTouchedFields((p) => ({ ...p, dueTime: true }));
                        }
                      }}
                      className="h-8 w-24 rounded-md border border-border bg-surface px-1.5 text-xs text-foreground focus-visible:outline-2 focus-visible:outline-primary"
                    />
                  </div>
                  {effectiveDueTime && (
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] text-muted">End time</span>
                      <input
                        type="time"
                        aria-label="Due end time"
                        value={effectiveDueEndTime}
                        onChange={(e) => {
                          setDueTime(effectiveDueTime);
                          setDueEndTime(e.target.value);
                          setTouchedFields((p) => ({ ...p, dueTime: true }));
                        }}
                        className="h-7 w-24 rounded-md border border-border bg-surface px-1.5 text-xs text-foreground focus-visible:outline-2 focus-visible:outline-primary"
                      />
                    </div>
                  )}

                  <TodoRecurrenceControl
                    value={effectiveRecurrence}
                    showIcon
                    onChange={(nextRec) => {
                      setRecurrence(nextRec);
                      if (nextRec && !effectiveDueDate && todayIso) {
                        setDueDate(
                          getDefaultDueDateForRecurrence(nextRec, todayIso)
                        );
                        setTouchedFields((p) => ({
                          ...p,
                          dueDate: true,
                          recurrence: true,
                        }));
                      } else {
                        setTouchedFields((p) => ({ ...p, recurrence: true }));
                      }
                    }}
                  />
                </div>
              </div>
            )}
          </div>

          {/* Priority button */}
          <div className="relative">
            <button
              type="button"
              aria-expanded={openPicker === "priority"}
              onClick={() =>
                setOpenPicker((curr) =>
                  curr === "priority" ? null : "priority"
                )
              }
              className={`inline-flex h-7 items-center gap-1.5 rounded-md border px-2 text-xs transition-colors focus-visible:outline-2 focus-visible:outline-primary ${
                effectivePriority < 4
                  ? "border-border bg-secondary/70 font-medium text-foreground"
                  : "border-border text-muted hover:bg-secondary hover:text-foreground"
              }`}
            >
              <span
                aria-hidden="true"
                className="inline-flex items-center"
                style={{ color: PRIORITY_META[effectivePriority].colorVar }}
              >
                <Icon name="flag" className="size-3.5" />
              </span>
              <span>
                {effectivePriority < 4
                  ? PRIORITY_META[effectivePriority].short
                  : "Priority"}
              </span>
            </button>

            {openPicker === "priority" && (
              <div
                role="dialog"
                aria-label="Choose priority"
                className="absolute start-0 top-full z-40 mt-1 w-44 rounded-lg border border-border bg-canvas p-1.5 shadow-xl"
              >
                {([1, 2, 3, 4] as const).map((lvl) => (
                  <button
                    key={lvl}
                    type="button"
                    onClick={() => {
                      setPriority(lvl);
                      setTouchedFields((p) => ({ ...p, priority: true }));
                      setOpenPicker(null);
                    }}
                    className={`flex w-full items-center justify-between rounded-md px-2 py-1.5 text-xs transition-colors hover:bg-secondary ${
                      effectivePriority === lvl
                        ? "bg-secondary font-medium text-foreground"
                        : "text-foreground"
                    }`}
                  >
                    <span className="flex items-center gap-2">
                      <span
                        aria-hidden="true"
                        style={{ color: PRIORITY_META[lvl].colorVar }}
                      >
                        <Icon name="flag" className="size-3.5" />
                      </span>
                      {PRIORITY_META[lvl].label}
                    </span>
                    {effectivePriority === lvl && (
                      <span aria-hidden="true" className="text-primary">
                        ✓
                      </span>
                    )}
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Labels button */}
          <div className="relative">
            <button
              type="button"
              aria-expanded={openPicker === "labels"}
              onClick={() =>
                setOpenPicker((curr) => (curr === "labels" ? null : "labels"))
              }
              className={`inline-flex h-7 items-center gap-1.5 rounded-md border px-2 text-xs transition-colors focus-visible:outline-2 focus-visible:outline-primary ${
                effectiveLabels.length > 0
                  ? "border-border bg-secondary/70 font-medium text-foreground"
                  : "border-border text-muted hover:bg-secondary hover:text-foreground"
              }`}
            >
              <Icon name="tag" className="size-3.5" />
              <span>
                {effectiveLabels.length > 0
                  ? `${effectiveLabels.length} ${effectiveLabels.length === 1 ? "tag" : "tags"}`
                  : "Tags"}
              </span>
            </button>

            {openPicker === "labels" && (
              <div
                role="dialog"
                aria-label="Manage task tags"
                className="absolute start-0 top-full z-40 mt-1 w-60 rounded-lg border border-border bg-canvas p-2.5 shadow-xl"
              >
                <div className="flex items-center gap-1.5">
                  <label htmlFor={newLabelInputId} className="sr-only">
                    New tag
                  </label>
                  <input
                    id={newLabelInputId}
                    type="text"
                    value={newLabelText}
                    onChange={(e) => setNewLabelText(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        handleCreateInlineLabel();
                      }
                    }}
                    placeholder="Add #tag…"
                    className="h-7 min-w-0 flex-1 rounded-md border border-border bg-surface px-2 text-xs text-foreground placeholder:text-muted focus-visible:outline-2 focus-visible:outline-primary"
                  />
                  <button
                    type="button"
                    onClick={handleCreateInlineLabel}
                    disabled={!normalizeLabelName(newLabelText)}
                    className="h-7 rounded-md bg-secondary px-2 text-xs font-medium text-foreground hover:opacity-90 disabled:opacity-40"
                  >
                    Add
                  </button>
                </div>

                <div className="mt-2 max-h-40 space-y-0.5 overflow-y-auto">
                  {availableTagNames.length === 0 ? (
                    <p className="px-1 py-2 text-center text-xs text-muted">
                      No tags yet
                    </p>
                  ) : (
                    availableTagNames.map((tagName) => {
                      const checked = effectiveLabels.includes(tagName);
                      return (
                        <label
                          key={tagName}
                          className="flex cursor-pointer items-center justify-between gap-2 rounded-md px-2 py-1 text-xs hover:bg-secondary"
                        >
                          <span className="flex min-w-0 items-center gap-2">
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() => handleToggleLabel(tagName)}
                              className="size-3.5 rounded border-border accent-primary"
                            />
                            <span className="truncate text-foreground">
                              #{tagName}
                            </span>
                          </span>
                        </label>
                      );
                    })
                  )}
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Footer: Project/section selector + Cancel / Save */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-2.5">
          {!defaultParentId ? (
            <div className="flex flex-wrap items-center gap-1.5">
              <div className="inline-flex items-center gap-1 rounded-md border border-border bg-surface px-2 py-1 text-xs">
                {selectedProjectObj ? (
                  selectedProjectObj.icon ? (
                    <ItemIcon
                      icon={selectedProjectObj.icon}
                      imageClassName="size-3.5 rounded-sm"
                      textClassName="leading-none"
                      compactTextClassName="text-[10px] font-semibold leading-none"
                    />
                  ) : (
                    <span
                      aria-hidden="true"
                      className="inline-flex items-center"
                      style={{
                        color: `var(--notion-${selectedProjectObj.color})`,
                      }}
                    >
                      <Icon name="hash" className="size-3.5" />
                    </span>
                  )
                ) : (
                  <Icon name="inbox" className="size-3.5 text-primary" />
                )}
                <select
                  aria-label="Project"
                  value={effectiveProjectId ?? "__inbox__"}
                  onChange={(e) => {
                    const val = e.target.value;
                    setProjectId(val === "__inbox__" ? null : val);
                    setSectionId(null);
                    setTouchedFields((p) => ({ ...p, project: true }));
                  }}
                  className="max-w-40 bg-transparent text-xs font-medium text-foreground focus:outline-none"
                >
                  <option value="__inbox__">Inbox</option>
                  {flattenedProjects.map(({ project, depth }) => (
                    <option key={project.id} value={project.id}>
                      {"\u00A0".repeat(depth * 2)}
                      {projectDisplayName(project)}
                    </option>
                  ))}
                </select>
              </div>

              {sectionsForSelectedProject.length > 0 && (
                <select
                  aria-label="Section"
                  value={effectiveSectionId ?? ""}
                  onChange={(e) => {
                    setSectionId(e.target.value || null);
                    setTouchedFields((p) => ({ ...p, section: true }));
                  }}
                  className="h-7 max-w-36 rounded-md border border-border bg-surface px-2 text-xs text-foreground focus-visible:outline-2 focus-visible:outline-primary"
                >
                  <option value="">No section</option>
                  {sectionsForSelectedProject.map(({ section: sec, depth }) => (
                    <option key={sec.id} value={sec.id}>
                      {"\u00A0".repeat(depth * 2)}
                      {sec.name}
                    </option>
                  ))}
                </select>
              )}
            </div>
          ) : (
            <span className="text-xs text-muted">Sub-task</span>
          )}

          <div className="ms-auto flex items-center gap-1.5">
            <button
              type="button"
              onClick={onCancel}
              className="inline-flex h-8 items-center rounded-md border border-border px-3 text-xs font-medium text-muted transition-colors hover:bg-secondary hover:text-foreground focus-visible:outline-2 focus-visible:outline-primary"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={!title.trim()}
              className="primary inline-flex h-8 items-center rounded-md px-3 text-xs font-medium transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-45 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
            >
              {mode === "edit" ? "Save" : "Add task"}
            </button>
          </div>
        </div>
      </form>
    </div>
  );
}
