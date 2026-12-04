"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import {
  type FormEvent,
  type KeyboardEvent,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { Icon } from "../../assets/icons";
import { ItemIcon } from "../ItemIcon";
import { useAgent } from "../../lib/agent-store";
import { NOTION_COLOR_PILL_CLASS, type NotionColor } from "../../lib/database-types";
import {
  buildTodoProjectSlugHref,
  buildTodoTaskHref,
  extractEntityId,
  extractTodoProjectIdFromPathname,
  formatSlugId,
} from "../../lib/entity-urls";
import { type TaskPatch, useTodos } from "../../lib/todos-store";
import {
  addDaysIso,
  adjustDismissedSpans,
  areRecurrencesEqual,
  type DismissedTokenSpan,
  flattenProjectTree,
  flattenSectionTree,
  formatRecurrenceLabel,
  formatSlotTimeRange,
  formatTodoDueLabel,
  getDefaultDueDateForRecurrence,
  normalizeLabelName,
  type ParsedQuickTodoToken,
  parseTodoQuickInput,
  PRIORITY_META,
  PROJECT_COLORS,
  projectDisplayName,
  type TodoPriority,
  type TodoProject,
  type TodoRecurrence,
  type TodoSlot,
  type TodoTask,
  type TodoViewLayout,
} from "../../lib/todos-utils";
import { useTodayIsoDate } from "../../lib/use-client-date";
import { useDismissible } from "../../lib/use-dismissible";
import { stripMarkdownLinks } from "../../lib/inline-links";
import { IconPickerPopover } from "../IconPickerPopover";
import { RichDescriptionEditor } from "../RichDescriptionEditor";
import { InlineLinkChips, RichLinkText } from "../RichLinkText";
import { SmartTaskTitleInput } from "./SmartTaskTitleInput";
import { TodoRecurrenceControl } from "./TodoRecurrenceControl";
import { TodoTaskComposer } from "./TodoTaskComposer";

function useDialogLightDismissFallback(
  dialogRef: React.RefObject<HTMLDialogElement | null>,
  active: boolean
) {
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog || !active) return;
    if ("closedBy" in HTMLDialogElement.prototype) return;

    const isOutside = (event: PointerEvent) => {
      if (
        (event.target as Element | null)?.closest(
          "[data-selection-link-toolbar]"
        )
      ) {
        return false;
      }
      const rect = dialog.getBoundingClientRect();
      return (
        event.clientX < rect.left ||
        event.clientX > rect.right ||
        event.clientY < rect.top ||
        event.clientY > rect.bottom
      );
    };

    let pressedOutside = false;
    const onDown = (event: PointerEvent) => {
      pressedOutside = isOutside(event);
    };
    const onUp = (event: PointerEvent) => {
      if (pressedOutside && isOutside(event)) {
        dialog.close();
      }
      pressedOutside = false;
    };

    dialog.addEventListener("pointerdown", onDown);
    dialog.addEventListener("pointerup", onUp);
    return () => {
      dialog.removeEventListener("pointerdown", onDown);
      dialog.removeEventListener("pointerup", onUp);
    };
  }, [active, dialogRef]);
}

function TodoQuickAddDialog() {
  const { quickAddRequest, closeQuickAdd } = useTodos();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const isOpen = quickAddRequest !== null;

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (isOpen && !dialog.open) {
      dialog.showModal();
    } else if (!isOpen && dialog.open) {
      dialog.close();
    }
  }, [isOpen]);

  useDialogLightDismissFallback(dialogRef, isOpen);

  if (!quickAddRequest) return null;

  return (
    <dialog
      ref={dialogRef}
      data-mention-context="todos"
      aria-labelledby={titleId}
      {...({ closedby: "any" } as Record<string, string>)}
      onClose={closeQuickAdd}
      className="settings-dialog m-auto w-[min(92vw,36rem)] overflow-visible rounded-xl border border-border bg-surface p-0 text-foreground shadow-2xl"
    >
      <div className="flex items-center justify-between border-b border-border px-4 py-3">
        <h2 id={titleId} className="text-sm font-semibold text-foreground">
          Add task
        </h2>
        <button
          type="button"
          aria-label="Close add task dialog"
          onClick={closeQuickAdd}
          className="inline-flex size-7 items-center justify-center rounded-md text-muted transition-colors hover:bg-secondary hover:text-foreground focus-visible:outline-2 focus-visible:outline-primary"
        >
          <Icon name="x" className="size-4" />
        </button>
      </div>

      <div className="p-4">
        <TodoTaskComposer
          mode="create"
          defaultProjectId={quickAddRequest.defaultProjectId ?? null}
          defaultSectionId={quickAddRequest.defaultSectionId ?? null}
          defaultDueDate={quickAddRequest.defaultDueDate ?? ""}
          defaultPriority={quickAddRequest.defaultPriority ?? 4}
          defaultLabels={quickAddRequest.defaultLabels ?? []}
          onCancel={closeQuickAdd}
          onSaved={closeQuickAdd}
        />
      </div>
    </dialog>
  );
}

function TodoSlotDialogInner({
  mode,
  slot,
  defaultDate,
  onClose,
}: {
  mode: "create" | "edit";
  slot?: TodoSlot;
  defaultDate?: string;
  onClose: () => void;
}) {
  const todayIso = useTodayIsoDate() ?? "";
  const { createSlot, updateSlot, deleteSlot } = useTodos();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const headingId = useId();
  const nameInputId = useId();
  const dateInputId = useId();
  const startTimeInputId = useId();
  const endTimeInputId = useId();

  const [nameInput, setNameInput] = useState(slot?.name ?? "");
  const [date, setDate] = useState(slot?.date ?? defaultDate ?? todayIso);
  const [startTime, setStartTime] = useState(slot?.startTime ?? "");
  const [endTime, setEndTime] = useState(slot?.endTime ?? "");
  const [recurrence, setRecurrence] = useState<TodoRecurrence | undefined>(
    slot?.recurrence
  );
  const [dismissedSpans, setDismissedSpans] = useState<DismissedTokenSpan[]>(
    () => {
      if (mode !== "edit" || !slot?.name.trim()) return [];
      return parseTodoQuickInput(slot.name, todayIso, [])
        .tokens.filter(
          (t) =>
            t.kind === "dueDate" ||
            t.kind === "dueTime" ||
            t.kind === "recurrence"
        )
        .map((t) => ({ start: t.start, end: t.end, text: t.text }));
    }
  );
  const [touched, setTouched] = useState<{
    date?: boolean;
    time?: boolean;
    recurrence?: boolean;
  }>({});

  useEffect(() => {
    const dialog = dialogRef.current;
    if (dialog && !dialog.open) {
      dialog.showModal();
    }
  }, []);

  useDialogLightDismissFallback(dialogRef, true);

  const parsed = useMemo(() => {
    if (!nameInput.trim()) return null;
    const rawParsed = parseTodoQuickInput(nameInput, todayIso, [], {
      ignoredSpans: dismissedSpans,
    });
    const relevantTokens = rawParsed.tokens.filter(
      (t) =>
        t.kind === "dueDate" ||
        t.kind === "dueTime" ||
        t.kind === "recurrence"
    );
    const parts: string[] = [];
    let cursor = 0;
    for (const tok of relevantTokens) {
      if (tok.start > cursor) parts.push(nameInput.slice(cursor, tok.start));
      cursor = Math.max(cursor, tok.end);
    }
    if (cursor < nameInput.length) parts.push(nameInput.slice(cursor));
    const cleanedName = parts.join(" ").replace(/\s+/g, " ").trim();
    return {
      cleanedName,
      tokens: relevantTokens,
      dueDate: rawParsed.dueDate,
      dueDateInferred: rawParsed.dueDateInferred,
      startTime: rawParsed.dueTime,
      endTime: rawParsed.endTime,
      recurrence: rawParsed.recurrence,
    };
  }, [dismissedSpans, nameInput, todayIso]);

  const effectiveDate =
    !touched.date && parsed?.dueDate
      ? !parsed.dueDateInferred
        ? parsed.dueDate
        : date || parsed.dueDate
      : date || todayIso;
  const effectiveStartTime =
    !touched.time && parsed?.startTime ? parsed.startTime : startTime;
  const effectiveEndTime =
    !touched.time && (parsed?.startTime || parsed?.endTime)
      ? (parsed.endTime ?? "")
      : endTime;
  const effectiveRecurrence =
    !touched.recurrence && parsed?.recurrence ? parsed.recurrence : recurrence;

  const handleNameChange = (nextValue: string) => {
    const nextDismissed = adjustDismissedSpans(
      nameInput,
      nextValue,
      dismissedSpans
    );
    const nextRaw = nextValue.trim()
      ? parseTodoQuickInput(nextValue, todayIso, [], {
          ignoredSpans: nextDismissed,
        })
      : null;

    setTouched((prev) => {
      if (!prev.date && !prev.time && !prev.recurrence) return prev;
      const updated = { ...prev };
      let changed = false;
      if (prev.date && nextRaw?.dueDate !== parsed?.dueDate) {
        delete updated.date;
        changed = true;
      }
      if (
        prev.time &&
        (nextRaw?.dueTime !== parsed?.startTime ||
          nextRaw?.endTime !== parsed?.endTime)
      ) {
        delete updated.time;
        changed = true;
      }
      if (
        prev.recurrence &&
        !areRecurrencesEqual(nextRaw?.recurrence, parsed?.recurrence)
      ) {
        delete updated.recurrence;
        changed = true;
      }
      return changed ? updated : prev;
    });

    setDismissedSpans(nextDismissed);
    setNameInput(nextValue);
  };

  const handleDismissToken = (token: ParsedQuickTodoToken) => {
    setDismissedSpans((prev) => [
      ...prev,
      { start: token.start, end: token.end, text: token.text },
    ]);
  };

  const handleSubmit = (event?: FormEvent) => {
    event?.preventDefault();
    const finalName = (parsed?.cleanedName || nameInput).trim();
    if (!finalName) return;

    const finalDate = effectiveDate || todayIso;
    if (mode === "edit" && slot) {
      updateSlot(slot.id, {
        name: finalName,
        date: finalDate,
        startTime: effectiveStartTime || undefined,
        endTime: effectiveEndTime || undefined,
        recurrence: effectiveRecurrence,
      });
    } else {
      createSlot({
        name: finalName,
        date: finalDate,
        startTime: effectiveStartTime || undefined,
        endTime: effectiveEndTime || undefined,
        recurrence: effectiveRecurrence,
      });
    }
    onClose();
  };

  const timeRangePreview = formatSlotTimeRange(
    effectiveStartTime || undefined,
    effectiveEndTime || undefined
  );

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={headingId}
      {...({ closedby: "any" } as Record<string, string>)}
      onClose={onClose}
      className="settings-dialog m-auto w-[min(92vw,34rem)] overflow-visible rounded-xl border border-border bg-surface p-0 text-foreground shadow-2xl"
    >
      <div className="flex items-center justify-between border-b border-border px-4 py-3">
        <div className="flex items-center gap-2">
          <Icon name="clock" className="size-4 text-primary" />
          <h2 id={headingId} className="text-sm font-semibold text-foreground">
            {mode === "edit" ? "Edit slot" : "Add slot"}
          </h2>
        </div>
        <button
          type="button"
          aria-label="Close slot dialog"
          onClick={onClose}
          className="inline-flex size-7 items-center justify-center rounded-md text-muted transition-colors hover:bg-secondary hover:text-foreground focus-visible:outline-2 focus-visible:outline-primary"
        >
          <Icon name="x" className="size-4" />
        </button>
      </div>

      <form onSubmit={handleSubmit} className="space-y-4 p-4">
        <div className="rounded-lg border border-border bg-canvas px-3 py-2.5">
          <label htmlFor={nameInputId} className="sr-only">
            Slot name
          </label>
          <SmartTaskTitleInput
            id={nameInputId}
            autoFocus
            value={nameInput}
            tokens={parsed?.tokens ?? []}
            onChange={handleNameChange}
            onDismissToken={handleDismissToken}
            onSubmit={handleSubmit}
            onEscape={onClose}
            placeholder="e.g., Deep Work 7am-9am every weekday"
            className="text-sm font-medium"
          />

          {(timeRangePreview || effectiveDate || effectiveRecurrence) && (
            <div className="mt-2 flex flex-wrap items-center gap-1.5 border-t border-border/60 pt-2">
              {timeRangePreview && (
                <span className="inline-flex items-center gap-1 rounded-md border border-border bg-surface px-2 py-0.5 text-[11px] font-medium text-foreground tabular-nums">
                  <Icon name="clock" className="size-3 text-primary" />
                  {timeRangePreview}
                </span>
              )}
              {effectiveDate && (
                <span className="inline-flex items-center gap-1 rounded-md border border-border bg-surface px-2 py-0.5 text-[11px] font-medium text-foreground">
                  <Icon name="calendar" className="size-3 text-primary" />
                  {formatTodoDueLabel(effectiveDate, undefined, todayIso).label}
                </span>
              )}
              {effectiveRecurrence && (
                <span className="inline-flex items-center gap-1 rounded-md border border-border bg-surface px-2 py-0.5 text-[11px] font-medium text-primary">
                  <Icon name="repeat" className="size-3" />
                  {formatRecurrenceLabel(effectiveRecurrence)}
                </span>
              )}
            </div>
          )}
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div className="space-y-1">
            <label
              htmlFor={dateInputId}
              className="block text-[11px] font-semibold tracking-wider text-muted uppercase"
            >
              Date
            </label>
            <input
              id={dateInputId}
              type="date"
              min={todayIso || undefined}
              value={effectiveDate}
              onChange={(e) => {
                setDate(e.target.value);
                setTouched((p) => ({ ...p, date: true }));
              }}
              className="h-8 w-full rounded-md border border-border bg-canvas px-2 text-xs text-foreground focus-visible:outline-2 focus-visible:outline-primary"
            />
          </div>

          <div className="space-y-1">
            <label
              htmlFor={startTimeInputId}
              className="block text-[11px] font-semibold tracking-wider text-muted uppercase"
            >
              Start time
            </label>
            <input
              id={startTimeInputId}
              type="time"
              value={effectiveStartTime}
              onChange={(e) => {
                setStartTime(e.target.value);
                setEndTime(effectiveEndTime);
                setTouched((p) => ({ ...p, time: true }));
              }}
              className="h-8 w-full rounded-md border border-border bg-canvas px-2 text-xs text-foreground focus-visible:outline-2 focus-visible:outline-primary"
            />
          </div>

          <div className="space-y-1">
            <label
              htmlFor={endTimeInputId}
              className="block text-[11px] font-semibold tracking-wider text-muted uppercase"
            >
              End time
            </label>
            <input
              id={endTimeInputId}
              type="time"
              value={effectiveEndTime}
              onChange={(e) => {
                setStartTime(effectiveStartTime);
                setEndTime(e.target.value);
                setTouched((p) => ({ ...p, time: true }));
              }}
              className="h-8 w-full rounded-md border border-border bg-canvas px-2 text-xs text-foreground focus-visible:outline-2 focus-visible:outline-primary"
            />
          </div>
        </div>

        <div className="space-y-1.5">
          <span className="block text-[11px] font-semibold tracking-wider text-muted uppercase">
            Repeat
          </span>
          <TodoRecurrenceControl
            value={effectiveRecurrence}
            onChange={(nextRec) => {
              setRecurrence(nextRec);
              setTouched((p) => ({ ...p, recurrence: true }));
              if (nextRec && !effectiveDate && todayIso) {
                setDate(getDefaultDueDateForRecurrence(nextRec, todayIso));
              }
            }}
          />
        </div>

        <div className="flex items-center justify-between gap-2 border-t border-border pt-3">
          {mode === "edit" && slot ? (
            <button
              type="button"
              onClick={() => {
                deleteSlot(slot.id);
                onClose();
              }}
              className="inline-flex h-8 items-center gap-1.5 rounded-md border border-danger/35 px-3 text-xs font-medium text-danger transition-colors hover:bg-danger/10 focus-visible:outline-2 focus-visible:outline-primary"
            >
              <Icon name="trash" className="size-3.5" />
              Delete slot
            </button>
          ) : (
            <span />
          )}

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="inline-flex h-8 items-center rounded-md border border-border px-3 text-xs font-medium text-muted transition-colors hover:bg-secondary hover:text-foreground focus-visible:outline-2 focus-visible:outline-primary"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={!(parsed?.cleanedName || nameInput).trim()}
              className="primary inline-flex h-8 items-center rounded-md px-3.5 text-xs font-medium disabled:opacity-45"
            >
              {mode === "edit" ? "Save slot" : "Add slot"}
            </button>
          </div>
        </div>
      </form>
    </dialog>
  );
}

function TodoSlotDialog() {
  const { slotDialogRequest, closeSlotDialog, slots } = useTodos();
  if (!slotDialogRequest) return null;
  if (slotDialogRequest.mode === "edit") {
    const slot = slots.find((s) => s.id === slotDialogRequest.slotId);
    if (!slot) return null;
    return (
      <TodoSlotDialogInner
        key={`edit-${slot.id}`}
        mode="edit"
        slot={slot}
        onClose={closeSlotDialog}
      />
    );
  }
  return (
    <TodoSlotDialogInner
      key={`create-${slotDialogRequest.defaultDate ?? "today"}`}
      mode="create"
      defaultDate={slotDialogRequest.defaultDate}
      onClose={closeSlotDialog}
    />
  );
}

function TodoTaskDetailInner({ task }: { task: TodoTask }) {
  const router = useRouter();
  const todayIso = useTodayIsoDate() ?? "";
  const {
    projects,
    sections,
    labels,
    tasks,
    getProject,
    getTask,
    upsertLabel,
    updateTask,
    duplicateTask,
    deleteTask,
    toggleTaskComplete,
    addComment,
    deleteComment,
    openTaskModal,
    closeTaskModal,
  } = useTodos();

  const dialogRef = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const descId = useId();
  const commentInputId = useId();
  const newLabelId = useId();

  const [draftTitle, setDraftTitle] = useState(task.title);
  const [dismissedTitleSpans, setDismissedTitleSpans] = useState<
    DismissedTokenSpan[]
  >(() => {
    if (!task.title.trim()) return [];
    return parseTodoQuickInput(task.title, todayIso, projects, {
      sections,
      currentProjectId: task.projectId,
    }).tokens.map((t) => ({ start: t.start, end: t.end, text: t.text }));
  });
  const [draftDescription, setDraftDescription] = useState(
    task.description ?? ""
  );
  const [addingSubtask, setAddingSubtask] = useState(false);
  const [commentText, setCommentText] = useState("");
  const [labelInput, setLabelInput] = useState("");
  const [taskLinkCopied, setTaskLinkCopied] = useState(false);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (dialog && !dialog.open) {
      dialog.showModal();
    }
  }, []);

  useDialogLightDismissFallback(dialogRef, true);

  const project = task.projectId ? getProject(task.projectId) : undefined;
  const parentTask = task.parentId ? getTask(task.parentId) : undefined;
  const flattenedProjects = useMemo(
    () => flattenProjectTree(projects),
    [projects]
  );

  const projectSections = useMemo(
    () =>
      flattenSectionTree(
        sections.filter((s) => s.projectId === task.projectId)
      ),
    [sections, task.projectId]
  );

  const subtasks = useMemo(
    () =>
      tasks
        .filter((t) => t.parentId === task.id)
        .sort(
          (a, b) =>
            Number(a.completed) - Number(b.completed) ||
            a.order - b.order ||
            a.createdAt.localeCompare(b.createdAt)
        ),
    [task.id, tasks]
  );

  const labelColorMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const lbl of labels) {
      map.set(lbl.name, NOTION_COLOR_PILL_CLASS[lbl.color]);
    }
    return map;
  }, [labels]);

  const parsedTitle = useMemo(() => {
    if (!draftTitle.trim()) return null;
    return parseTodoQuickInput(draftTitle, todayIso, projects, {
      ignoredSpans: dismissedTitleSpans,
      sections,
      currentProjectId: task.projectId,
    });
  }, [dismissedTitleSpans, draftTitle, projects, sections, task.projectId, todayIso]);

  const titleInputRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    const titleEl = titleInputRef.current;
    const onTitleLink = (event: Event) => {
      const next = (event as CustomEvent<{ value?: string }>).detail?.value;
      if (typeof next === "string" && next.trim()) {
        updateTask(task.id, { title: next.trim() });
      }
    };
    titleEl?.addEventListener("maa-link-applied", onTitleLink);
    return () => {
      titleEl?.removeEventListener("maa-link-applied", onTitleLink);
    };
  }, [task.id, updateTask]);

  const handleDraftTitleChange = (nextValue: string) => {
    setDismissedTitleSpans((prev) =>
      adjustDismissedSpans(draftTitle, nextValue, prev)
    );
    setDraftTitle(nextValue);
  };

  const handleDismissTitleToken = (token: ParsedQuickTodoToken) => {
    setDismissedTitleSpans((prev) => [
      ...prev,
      { start: token.start, end: token.end, text: token.text },
    ]);
  };

  const commitTitle = () => {
    const cleanRaw = draftTitle.trim();
    if (!cleanRaw) {
      setDraftTitle(task.title);
      setDismissedTitleSpans(
        task.title.trim()
          ? parseTodoQuickInput(task.title, todayIso, projects, {
              sections,
              currentProjectId: task.projectId,
            }).tokens.map((t) => ({ start: t.start, end: t.end, text: t.text }))
          : []
      );
      return;
    }

    const parsed = parseTodoQuickInput(draftTitle, todayIso, projects, {
      ignoredSpans: dismissedTitleSpans,
      sections,
      currentProjectId: task.projectId,
    });
    const finalTitle = (parsed.cleanedTitle || cleanRaw).trim();
    const patch: TaskPatch = {};

    if (finalTitle !== task.title) {
      patch.title = finalTitle;
    }
    if (parsed.priority && parsed.priority !== task.priority) {
      patch.priority = parsed.priority;
    }
    const resolvedDueDate =
      parsed.dueDate && (!parsed.dueDateInferred || !task.dueDate)
        ? parsed.dueDate
        : undefined;
    if (resolvedDueDate && resolvedDueDate !== task.dueDate) {
      patch.dueDate = resolvedDueDate;
    }
    if (parsed.dueTime && parsed.dueTime !== task.dueTime) {
      patch.dueTime = parsed.dueTime;
    }
    if (
      parsed.recurrence &&
      !areRecurrencesEqual(parsed.recurrence, task.recurrence)
    ) {
      patch.recurrence = parsed.recurrence;
    }
    if (
      parsed.projectId !== undefined &&
      !task.parentId &&
      parsed.projectId !== task.projectId
    ) {
      patch.projectId = parsed.projectId;
    }
    if (
      parsed.sectionId &&
      !task.parentId &&
      parsed.sectionId !== task.sectionId
    ) {
      patch.sectionId = parsed.sectionId;
    }
    if (parsed.labels.length > 0) {
      for (const lbl of parsed.labels) {
        upsertLabel(lbl, "blue");
      }
      const merged = Array.from(new Set([...task.labels, ...parsed.labels]));
      if (merged.length !== task.labels.length) {
        patch.labels = merged;
      }
    }

    if (Object.keys(patch).length > 0) {
      updateTask(task.id, patch);
    }

    setDraftTitle(finalTitle);
    const remainingTokens = finalTitle
      ? parseTodoQuickInput(finalTitle, todayIso, projects, {
          sections,
          currentProjectId:
            patch.projectId !== undefined ? patch.projectId : task.projectId,
        }).tokens
      : [];
    setDismissedTitleSpans(
      remainingTokens.map((t) => ({
        start: t.start,
        end: t.end,
        text: t.text,
      }))
    );
  };

  const commitDescription = (nextValue?: string) => {
    const clean = (nextValue ?? draftDescription).trim();
    if (clean !== (task.description ?? "").trim()) {
      updateTask(task.id, { description: clean || undefined });
    }
  };

  const handleAddComment = (event: FormEvent) => {
    event.preventDefault();
    if (!commentText.trim()) return;
    addComment(task.id, commentText);
    setCommentText("");
  };

  const handleAddLabel = () => {
    const norm = normalizeLabelName(labelInput);
    if (!norm) return;
    upsertLabel(norm, "blue");
    if (!task.labels.includes(norm)) {
      updateTask(task.id, { labels: [...task.labels, norm] });
    }
    setLabelInput("");
  };

  const toggleLabel = (name: string) => {
    const exists = task.labels.includes(name);
    updateTask(task.id, {
      labels: exists
        ? task.labels.filter((l) => l !== name)
        : [...task.labels, name],
    });
  };

  const dueInfo = task.dueDate
    ? formatTodoDueLabel(task.dueDate, task.dueTime, todayIso)
    : null;

  return (
    <dialog
      ref={dialogRef}
      data-mention-context="todos"
      aria-labelledby={titleId}
      {...({ closedby: "any" } as Record<string, string>)}
      onClose={closeTaskModal}
      className="settings-dialog m-auto w-[min(94vw,52rem)] max-h-[min(88dvh,44rem)] overflow-hidden rounded-xl border border-border bg-surface p-0 text-foreground shadow-2xl"
    >
      <div className="flex h-[min(84dvh,42rem)] flex-col">
        {/* Top bar */}
        <div className="flex shrink-0 items-center justify-between gap-2 border-b border-border bg-canvas/50 px-5 py-3">
          <div className="flex min-w-0 items-center gap-2 text-xs text-muted">
            <button
              type="button"
              onClick={() => {
                closeTaskModal();
                router.push(
                  project
                    ? buildTodoProjectSlugHref(project)
                    : "/todos/inbox"
                );
              }}
              className="inline-flex min-w-0 items-center gap-1.5 rounded px-1.5 py-1 font-medium text-foreground transition-colors hover:bg-secondary focus-visible:outline-2 focus-visible:outline-primary"
            >
              {project ? (
                project.icon ? (
                  <ItemIcon
                    icon={project.icon}
                    imageClassName="size-3.5 rounded-sm"
                    textClassName="leading-none"
                    compactTextClassName="text-[10px] font-semibold leading-none"
                  />
                ) : (
                  <span
                    aria-hidden="true"
                    className="inline-flex items-center"
                    style={{ color: `var(--notion-${project.color})` }}
                  >
                    <Icon name="hash" className="size-3.5" />
                  </span>
                )
              ) : (
                <Icon name="inbox" className="size-3.5 text-primary" />
              )}
              <span className="truncate">
                {project ? projectDisplayName(project) : "Inbox"}
              </span>
            </button>

            {parentTask && (
              <>
                <span aria-hidden="true">/</span>
                <button
                  type="button"
                  onClick={() => openTaskModal(parentTask.id)}
                  className="max-w-44 truncate rounded px-1.5 py-1 hover:bg-secondary hover:text-foreground"
                >
                  {parentTask.title}
                </button>
              </>
            )}
          </div>

          <div className="flex shrink-0 items-center gap-1">
            <button
              type="button"
              aria-label="Copy task link"
              title={taskLinkCopied ? "Copied task link" : "Copy task link"}
              onClick={async () => {
                const taskSection = task.sectionId
                  ? projectSections.find(
                      ({ section: s }) => s.id === task.sectionId
                    )?.section
                  : undefined;
                const href = buildTodoTaskHref(task, project, taskSection);
                const url = `${window.location.origin}${href}`;
                try {
                  await navigator.clipboard.writeText(url);
                  setTaskLinkCopied(true);
                  window.setTimeout(() => setTaskLinkCopied(false), 1800);
                } catch {
                  // Ignore clipboard permission errors
                }
              }}
              className={`inline-flex size-8 items-center justify-center rounded-md transition-colors hover:bg-secondary focus-visible:outline-2 focus-visible:outline-primary ${
                taskLinkCopied
                  ? "text-success"
                  : "text-muted hover:text-foreground"
              }`}
            >
              <Icon
                name={taskLinkCopied ? "check-circle" : "link"}
                className="size-4"
              />
            </button>
            <button
              type="button"
              aria-label="Close task details"
              onClick={closeTaskModal}
              className="inline-flex size-8 items-center justify-center rounded-md text-muted transition-colors hover:bg-secondary hover:text-foreground focus-visible:outline-2 focus-visible:outline-primary"
            >
              <Icon name="x" className="size-4" />
            </button>
          </div>
        </div>

        {/* Two-column body */}
        <div className="flex min-h-0 flex-1 flex-col overflow-hidden md:flex-row">
          {/* Left main column */}
          <div className="scroll-region min-w-0 flex-1 space-y-5 p-5">
            <div className="flex items-start gap-3">
              <label className="relative mt-2 inline-flex size-4 shrink-0 cursor-pointer items-center justify-center before:absolute before:-inset-2">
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
                  className="todo-checkbox text-base"
                />
              </label>

              <div className="min-w-0 flex-1 space-y-1.5">
                <label htmlFor={titleId} className="sr-only">
                  Task title
                </label>
                <SmartTaskTitleInput
                  inputRef={titleInputRef}
                  id={titleId}
                  value={draftTitle}
                  tokens={parsedTitle?.tokens ?? []}
                  taskProjectId={task.projectId}
                  canMoveProject={!task.parentId}
                  onMentionMove={(move) => {
                    if ("sectionId" in move && !task.parentId) {
                      updateTask(task.id, { sectionId: move.sectionId ?? null });
                    } else if ("projectId" in move && !task.parentId) {
                      updateTask(task.id, {
                        projectId: move.projectId ?? null,
                        sectionId: null,
                      });
                    }
                  }}
                  onChange={handleDraftTitleChange}
                  onDismissToken={handleDismissTitleToken}
                  onSubmit={() => {
                    commitTitle();
                    titleInputRef.current?.blur();
                  }}
                  onBlur={commitTitle}
                  className="rounded-md px-1.5 py-0.5 text-lg leading-8 font-semibold focus-visible:outline-2 focus-visible:outline-primary"
                  textareaClassName={
                    task.completed ? "text-muted line-through" : "text-foreground"
                  }
                />
                <InlineLinkChips
                  text={draftTitle}
                  onBeforeNavigate={closeTaskModal}
                />

                <label htmlFor={descId} className="sr-only">
                  Task description
                </label>
                <RichDescriptionEditor
                  id={descId}
                  ariaLabel="Task description"
                  value={draftDescription}
                  onChange={setDraftDescription}
                  onCommit={(next) => commitDescription(next)}
                  onBeforeNavigate={closeTaskModal}
                  placeholder="Description"
                  className="min-h-12 w-full rounded-md bg-transparent px-1 py-0.5 text-sm text-muted focus-within:outline-2 focus-within:outline-primary"
                />
              </div>
            </div>

            {/* Sub-tasks */}
            <section aria-label="Sub-tasks" className="space-y-2.5 border-t border-border pt-4">
              <div className="flex items-center justify-between">
                <h3 className="flex items-center gap-1.5 text-xs font-semibold tracking-wider text-muted uppercase">
                  <Icon name="subtasks" className="size-3.5" />
                  <span>
                    Sub-tasks{" "}
                    {subtasks.length > 0 &&
                      `(${subtasks.filter((s) => s.completed).length}/${subtasks.length})`}
                  </span>
                </h3>
                {!addingSubtask && (
                  <button
                    type="button"
                    onClick={() => setAddingSubtask(true)}
                    className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium text-primary hover:bg-secondary"
                  >
                    <Icon name="plus" className="size-3.5" />
                    Add sub-task
                  </button>
                )}
              </div>

              {subtasks.length > 0 && (
                <ul className="divide-y divide-border/70 rounded-lg border border-border bg-canvas/60">
                  {subtasks.map((sub) => {
                    const subDue = sub.dueDate
                      ? formatTodoDueLabel(sub.dueDate, sub.dueTime, todayIso)
                      : null;
                    return (
                      <li
                        key={sub.id}
                        className="flex items-center justify-between gap-2 px-3 py-2"
                      >
                        <div className="flex min-w-0 flex-1 items-center gap-2.5">
                          <label className="relative inline-flex size-3.5 shrink-0 cursor-pointer items-center justify-center before:absolute before:-inset-2">
                            <input
                              type="checkbox"
                              checked={sub.completed}
                              data-priority={sub.priority}
                              aria-label={`Complete sub-task "${sub.title}"`}
                              onChange={() => toggleTaskComplete(sub.id)}
                              className="todo-checkbox text-xs"
                            />
                          </label>
                          <div className="relative min-w-0 flex-1">
                            <button
                              type="button"
                              aria-label={`Open sub-task "${stripMarkdownLinks(sub.title)}"`}
                              onClick={() => openTaskModal(sub.id)}
                              className="absolute inset-0 rounded focus-visible:outline-2 focus-visible:outline-primary"
                            />
                            <span
                              className={`pointer-events-none relative block truncate text-start text-xs hover:text-primary ${
                                sub.completed
                                  ? "text-muted line-through"
                                  : "text-foreground"
                              }`}
                            >
                              <RichLinkText
                                text={sub.title}
                                onBeforeNavigate={closeTaskModal}
                              />
                            </span>
                          </div>
                        </div>
                        <div className="flex shrink-0 items-center gap-2">
                          {subDue && (
                            <span className="text-[11px] text-muted">
                              {subDue.label}
                            </span>
                          )}
                          <button
                            type="button"
                            aria-label={`Delete sub-task "${sub.title}"`}
                            onClick={() => deleteTask(sub.id)}
                            className="inline-flex size-6 items-center justify-center rounded text-muted hover:bg-secondary hover:text-danger"
                          >
                            <Icon name="trash" className="size-3" />
                          </button>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}

              {addingSubtask && (
                <TodoTaskComposer
                  mode="create"
                  defaultParentId={task.id}
                  defaultProjectId={task.projectId}
                  compact
                  onCancel={() => setAddingSubtask(false)}
                  onSaved={() => setAddingSubtask(false)}
                />
              )}
            </section>

            {/* Comments */}
            <section aria-label="Comments" className="space-y-3 border-t border-border pt-4">
              <h3 className="text-xs font-semibold tracking-wider text-muted uppercase">
                Comments{" "}
                {task.comments && task.comments.length > 0
                  ? `(${task.comments.length})`
                  : ""}
              </h3>

              {task.comments && task.comments.length > 0 && (
                <ul className="space-y-2">
                  {task.comments.map((c) => (
                    <li
                      key={c.id}
                      className="flex items-start justify-between gap-2 rounded-lg border border-border bg-canvas/60 px-3 py-2 text-xs"
                    >
                      <div className="min-w-0 flex-1">
                        <p className="whitespace-pre-wrap text-foreground">
                          <RichLinkText
                            text={c.text}
                            onBeforeNavigate={closeTaskModal}
                          />
                        </p>
                        <p className="mt-1 text-[10px] text-muted">
                          {c.createdAt.slice(0, 10)}
                        </p>
                      </div>
                      <button
                        type="button"
                        aria-label="Delete comment"
                        onClick={() => deleteComment(task.id, c.id)}
                        className="inline-flex size-6 shrink-0 items-center justify-center rounded text-muted hover:bg-secondary hover:text-danger"
                      >
                        <Icon name="trash" className="size-3" />
                      </button>
                    </li>
                  ))}
                </ul>
              )}

              <form onSubmit={handleAddComment} className="flex gap-2">
                <label htmlFor={commentInputId} className="sr-only">
                  Add a comment
                </label>
                <input
                  id={commentInputId}
                  type="text"
                  data-linkable="markdown"
                  value={commentText}
                  onChange={(e) => setCommentText(e.target.value)}
                  placeholder="Write a comment…"
                  className="h-9 min-w-0 flex-1 rounded-md border border-border bg-canvas px-3 text-xs text-foreground placeholder:text-muted focus-visible:outline-2 focus-visible:outline-primary"
                />
                <button
                  type="submit"
                  disabled={!commentText.trim()}
                  className="primary inline-flex h-9 items-center rounded-md px-3 text-xs font-medium disabled:opacity-45"
                >
                  Comment
                </button>
              </form>
            </section>
          </div>

          {/* Right metadata sidebar */}
          <aside className="scroll-region w-full shrink-0 space-y-4 border-t border-border bg-canvas/40 p-4 md:w-64 md:border-s md:border-t-0">
            {/* Project */}
            {!task.parentId && (
              <div className="space-y-1">
                <label className="block text-[11px] font-semibold tracking-wider text-muted uppercase">
                  Project
                </label>
                <select
                  aria-label="Task project"
                  value={task.projectId ?? "__inbox__"}
                  onChange={(e) => {
                    const val = e.target.value;
                    updateTask(task.id, {
                      projectId: val === "__inbox__" ? null : val,
                      sectionId: null,
                    });
                  }}
                  className="h-8 w-full rounded-md border border-border bg-canvas px-2 text-xs text-foreground focus-visible:outline-2 focus-visible:outline-primary"
                >
                  <option value="__inbox__">Inbox</option>
                  {flattenedProjects.map(({ project: p, depth }) => (
                    <option key={p.id} value={p.id}>
                      {"\u00A0".repeat(depth * 2)}
                      {projectDisplayName(p)}
                    </option>
                  ))}
                </select>
              </div>
            )}

            {/* Section */}
            {!task.parentId && projectSections.length > 0 && (
              <div className="space-y-1">
                <label className="block text-[11px] font-semibold tracking-wider text-muted uppercase">
                  Section
                </label>
                <select
                  aria-label="Task section"
                  value={task.sectionId ?? ""}
                  onChange={(e) =>
                    updateTask(task.id, {
                      sectionId: e.target.value || null,
                    })
                  }
                  className="h-8 w-full rounded-md border border-border bg-canvas px-2 text-xs text-foreground focus-visible:outline-2 focus-visible:outline-primary"
                >
                  <option value="">No section</option>
                  {projectSections.map(({ section: sec, depth }) => (
                    <option key={sec.id} value={sec.id}>
                      {"\u00A0".repeat(depth * 2)}
                      {sec.name}
                    </option>
                  ))}
                </select>
              </div>
            )}

            {/* Due date & repeat */}
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-semibold tracking-wider text-muted uppercase">
                  Due date
                </span>
                <div className="flex items-center gap-1.5 text-[11px]">
                  {dueInfo && (
                    <span className="font-medium text-foreground">
                      {dueInfo.label}
                    </span>
                  )}
                  {task.recurrence && (
                    <span className="inline-flex items-center gap-0.5 font-medium text-primary">
                      <Icon name="repeat" className="size-3" />
                      {formatRecurrenceLabel(task.recurrence)}
                    </span>
                  )}
                </div>
              </div>

              {todayIso && (
                <div className="flex flex-wrap gap-1">
                  <button
                    type="button"
                    onClick={() => updateTask(task.id, { dueDate: todayIso })}
                    className="rounded border border-border bg-canvas px-2 py-1 text-[11px] text-foreground hover:bg-secondary"
                  >
                    Today
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      updateTask(task.id, { dueDate: addDaysIso(todayIso, 1) })
                    }
                    className="rounded border border-border bg-canvas px-2 py-1 text-[11px] text-foreground hover:bg-secondary"
                  >
                    Tomorrow
                  </button>
                  {task.dueDate && (
                    <button
                      type="button"
                      onClick={() =>
                        updateTask(task.id, {
                          dueDate: undefined,
                          dueTime: undefined,
                          recurrence: undefined,
                        })
                      }
                      className="rounded border border-border bg-canvas px-2 py-1 text-[11px] text-muted hover:bg-secondary hover:text-danger"
                    >
                      Clear
                    </button>
                  )}
                </div>
              )}

              <div className="flex gap-1.5">
                <input
                  type="date"
                  aria-label="Due date"
                  value={task.dueDate ?? ""}
                  onChange={(e) =>
                    updateTask(task.id, {
                      dueDate: e.target.value || undefined,
                    })
                  }
                  className="h-8 min-w-0 flex-1 rounded-md border border-border bg-canvas px-2 text-xs text-foreground focus-visible:outline-2 focus-visible:outline-primary"
                />
                <input
                  type="time"
                  aria-label="Due time"
                  value={task.dueTime ?? ""}
                  onChange={(e) => {
                    const val = e.target.value;
                    if (val && !task.dueDate && todayIso) {
                      updateTask(task.id, { dueDate: todayIso, dueTime: val });
                    } else {
                      updateTask(task.id, { dueTime: val || undefined });
                    }
                  }}
                  className="h-8 w-24 rounded-md border border-border bg-canvas px-1.5 text-xs text-foreground focus-visible:outline-2 focus-visible:outline-primary"
                />
              </div>

              <TodoRecurrenceControl
                value={task.recurrence}
                surfaceClassName="bg-canvas"
                onChange={(nextRec) => {
                  if (nextRec && !task.dueDate && todayIso) {
                    updateTask(task.id, {
                      dueDate: getDefaultDueDateForRecurrence(
                        nextRec,
                        todayIso
                      ),
                      recurrence: nextRec,
                    });
                  } else {
                    updateTask(task.id, { recurrence: nextRec });
                  }
                }}
              />
            </div>

            {/* Priority */}
            <div className="space-y-1.5">
              <span className="block text-[11px] font-semibold tracking-wider text-muted uppercase">
                Priority
              </span>
              <div className="grid grid-cols-4 gap-1">
                {([1, 2, 3, 4] as const).map((lvl: TodoPriority) => (
                  <button
                    key={lvl}
                    type="button"
                    aria-pressed={task.priority === lvl}
                    onClick={() => updateTask(task.id, { priority: lvl })}
                    className={`inline-flex h-8 items-center justify-center gap-1 rounded-md border text-xs transition-colors ${
                      task.priority === lvl
                        ? "border-primary bg-secondary font-medium text-foreground"
                        : "border-border bg-canvas text-muted hover:bg-secondary"
                    }`}
                  >
                    <span style={{ color: PRIORITY_META[lvl].colorVar }}>
                      <Icon name="flag" className="size-3" />
                    </span>
                    <span>{PRIORITY_META[lvl].short}</span>
                  </button>
                ))}
              </div>
            </div>

            {/* Labels */}
            <div className="space-y-2">
              <span className="block text-[11px] font-semibold tracking-wider text-muted uppercase">
                Labels
              </span>
              <div className="flex flex-wrap gap-1">
                {labels.map((lbl) => {
                  const active = task.labels.includes(lbl.name);
                  return (
                    <button
                      key={lbl.name}
                      type="button"
                      aria-pressed={active}
                      onClick={() => toggleLabel(lbl.name)}
                      className={`rounded-full border px-2 py-0.5 text-[11px] font-medium transition-colors ${
                        active
                          ? `border-primary ${labelColorMap.get(lbl.name) ?? "notion-pill-blue"}`
                          : "border-border bg-canvas text-muted hover:text-foreground"
                      }`}
                    >
                      @{lbl.name}
                    </button>
                  );
                })}
              </div>
              <div className="flex gap-1">
                <label htmlFor={newLabelId} className="sr-only">
                  Add label
                </label>
                <input
                  id={newLabelId}
                  type="text"
                  value={labelInput}
                  onChange={(e) => setLabelInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      handleAddLabel();
                    }
                  }}
                  placeholder="Add @label…"
                  className="h-7 min-w-0 flex-1 rounded-md border border-border bg-canvas px-2 text-xs text-foreground placeholder:text-muted focus-visible:outline-2 focus-visible:outline-primary"
                />
                <button
                  type="button"
                  onClick={handleAddLabel}
                  disabled={!normalizeLabelName(labelInput)}
                  className="h-7 rounded-md border border-border bg-canvas px-2 text-xs font-medium text-foreground hover:bg-secondary disabled:opacity-40"
                >
                  Add
                </button>
              </div>
            </div>

            {/* Footer meta & actions */}
            <div className="space-y-2 border-t border-border pt-3 text-xs">
              <p className="text-[11px] text-muted">
                Created {task.createdAt.slice(0, 10)}
              </p>
              <div className="flex gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    const copy = duplicateTask(task.id);
                    if (copy) openTaskModal(copy.id);
                  }}
                  className="inline-flex h-8 flex-1 items-center justify-center gap-1 rounded-md border border-border bg-canvas px-2 text-xs font-medium text-foreground hover:bg-secondary"
                >
                  <Icon name="copy" className="size-3.5 text-muted" />
                  Duplicate
                </button>
                <button
                  type="button"
                  onClick={() => deleteTask(task.id)}
                  className="inline-flex h-8 flex-1 items-center justify-center gap-1 rounded-md border border-danger/30 bg-danger/10 px-2 text-xs font-medium text-danger hover:bg-danger/20"
                >
                  <Icon name="trash" className="size-3.5" />
                  Delete
                </button>
              </div>
            </div>
          </aside>
        </div>
      </div>
    </dialog>
  );
}

function TodoTaskDetailDialog() {
  const { activeTaskModalId, getTask } = useTodos();
  const task = activeTaskModalId ? getTask(activeTaskModalId) : undefined;
  if (!task) return null;
  return <TodoTaskDetailInner key={task.id} task={task} />;
}

function TodoProjectDialogInner({
  mode,
  initialProject,
  defaultParentId,
}: {
  mode: "create" | "edit";
  initialProject?: TodoProject;
  defaultParentId?: string;
}) {
  const router = useRouter();
  const { projects, createProject, updateProject, closeProjectDialog } =
    useTodos();

  const dialogRef = useRef<HTMLDialogElement>(null);
  const iconWrapRef = useRef<HTMLDivElement>(null);
  const titleId = useId();
  const nameInputId = useId();

  const [name, setName] = useState(initialProject?.name ?? "");
  const [color, setColor] = useState<NotionColor>(
    initialProject?.color ?? "blue"
  );
  const [icon, setIcon] = useState<string | undefined>(initialProject?.icon);
  const [parentId, setParentId] = useState<string>(
    initialProject?.parentId ?? defaultParentId ?? ""
  );
  const [favorite, setFavorite] = useState<boolean>(
    Boolean(initialProject?.favorite)
  );
  const [viewLayout, setViewLayout] = useState<TodoViewLayout>(
    initialProject?.viewLayout ?? "list"
  );
  const [iconPickerOpen, setIconPickerOpen] = useState(false);

  useDismissible(iconPickerOpen, [iconWrapRef], () => setIconPickerOpen(false));

  useEffect(() => {
    const dialog = dialogRef.current;
    if (dialog && !dialog.open) {
      dialog.showModal();
    }
  }, []);

  useDialogLightDismissFallback(dialogRef, true);

  const parentOptions = useMemo(() => {
    const flattened = flattenProjectTree(projects);
    if (!initialProject) return flattened;
    const forbidden = new Set<string>([initialProject.id]);
    let changed = true;
    while (changed) {
      changed = false;
      for (const p of projects) {
        if (p.parentId && forbidden.has(p.parentId) && !forbidden.has(p.id)) {
          forbidden.add(p.id);
          changed = true;
        }
      }
    }
    return flattened.filter(({ project }) => !forbidden.has(project.id));
  }, [initialProject, projects]);

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    const cleanName = name.trim();
    if (!cleanName) return;

    if (mode === "edit" && initialProject) {
      updateProject(initialProject.id, {
        name: cleanName,
        color,
        icon,
        parentId: parentId || undefined,
        favorite,
        viewLayout,
      });
      closeProjectDialog();
      return;
    }

    const created = createProject({
      name: cleanName,
      color,
      icon,
      parentId: parentId || undefined,
      favorite,
      viewLayout,
    });
    closeProjectDialog();
    router.push(buildTodoProjectSlugHref(created));
  };

  const handleKeyDownCapture = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === "Escape" && iconPickerOpen) {
      event.preventDefault();
      event.stopPropagation();
      setIconPickerOpen(false);
    }
  };

  return (
    <dialog
      ref={dialogRef}
      data-mention-context="todos"
      aria-labelledby={titleId}
      {...({ closedby: "any" } as Record<string, string>)}
      onClose={closeProjectDialog}
      className="settings-dialog m-auto w-[min(92vw,30rem)] overflow-visible rounded-xl border border-border bg-surface p-0 text-foreground shadow-2xl"
    >
      <div onKeyDownCapture={handleKeyDownCapture}>
        <div className="flex items-center justify-between border-b border-border px-5 py-3.5">
          <h2 id={titleId} className="text-base font-semibold text-foreground">
            {mode === "edit" ? "Edit project" : "Add project"}
          </h2>
          <button
            type="button"
            aria-label="Close project dialog"
            onClick={closeProjectDialog}
            className="inline-flex size-8 items-center justify-center rounded-md text-muted transition-colors hover:bg-secondary hover:text-foreground focus-visible:outline-2 focus-visible:outline-primary"
          >
            <Icon name="x" className="size-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4 p-5">
          {/* Name + Icon */}
          <div className="space-y-1.5">
            <label
              htmlFor={nameInputId}
              className="block text-xs font-medium text-muted"
            >
              Name
            </label>
            <div className="flex items-center gap-2">
              <div ref={iconWrapRef} className="relative">
                <button
                  type="button"
                  aria-label="Choose project icon"
                  aria-expanded={iconPickerOpen}
                  onClick={() => setIconPickerOpen((prev) => !prev)}
                  className="inline-flex size-9 items-center justify-center rounded-md border border-border bg-canvas text-base hover:bg-secondary focus-visible:outline-2 focus-visible:outline-primary"
                >
                  {icon ? (
                    <ItemIcon
                      icon={icon}
                      imageClassName="size-5 rounded"
                      textClassName="leading-none"
                      compactTextClassName="text-xs font-bold leading-none"
                    />
                  ) : (
                    <span
                      className="inline-flex items-center"
                      style={{ color: `var(--notion-${color})` }}
                    >
                      <Icon name="hash" className="size-4" />
                    </span>
                  )}
                </button>
                {iconPickerOpen && (
                  <IconPickerPopover
                    selectedIcon={icon}
                    label="Choose project icon"
                    onSelect={(emoji) => {
                      setIcon(emoji);
                      setIconPickerOpen(false);
                    }}
                  />
                )}
              </div>
              <input
                id={nameInputId}
                type="text"
                autoFocus
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. Work, Personal, Fitness"
                className="h-9 min-w-0 flex-1 rounded-md border border-border bg-canvas px-3 text-sm text-foreground placeholder:text-muted focus-visible:outline-2 focus-visible:outline-primary"
              />
            </div>
          </div>

          {/* Color */}
          <div className="space-y-1.5">
            <span className="block text-xs font-medium text-muted">Color</span>
            <div className="flex flex-wrap gap-2">
              {PROJECT_COLORS.map((c) => {
                const selected = color === c.id;
                return (
                  <button
                    key={c.id}
                    type="button"
                    aria-label={c.label}
                    aria-pressed={selected}
                    title={c.label}
                    onClick={() => setColor(c.id)}
                    className={`inline-flex size-7 items-center justify-center rounded-full border transition-transform ${
                      selected
                        ? "scale-110 border-foreground ring-2 ring-primary ring-offset-2 ring-offset-surface"
                        : "border-border hover:scale-105"
                    }`}
                    style={{ backgroundColor: c.dotVar }}
                  >
                    {selected && (
                      <span
                        aria-hidden="true"
                        className="size-2 rounded-full bg-canvas"
                      />
                    )}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Parent project */}
          <div className="space-y-1.5">
            <label className="block text-xs font-medium text-muted">
              Parent project
            </label>
            <select
              aria-label="Parent project"
              value={parentId}
              onChange={(e) => setParentId(e.target.value)}
              className="h-9 w-full rounded-md border border-border bg-canvas px-3 text-sm text-foreground focus-visible:outline-2 focus-visible:outline-primary"
            >
              <option value="">No parent (top-level)</option>
              {parentOptions.map(({ project: p, depth }) => (
                <option key={p.id} value={p.id}>
                  {"\u00A0".repeat(depth * 2)}
                  {projectDisplayName(p)}
                </option>
              ))}
            </select>
          </div>

          {/* Default view + Favorite */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <span className="text-xs font-medium text-muted">View:</span>
              <div className="inline-flex rounded-md border border-border bg-canvas p-0.5">
                <button
                  type="button"
                  aria-pressed={viewLayout === "list"}
                  onClick={() => setViewLayout("list")}
                  className={`inline-flex h-7 items-center gap-1 rounded px-2.5 text-xs font-medium ${
                    viewLayout === "list"
                      ? "bg-secondary text-foreground"
                      : "text-muted hover:text-foreground"
                  }`}
                >
                  <Icon name="list" className="size-3.5" />
                  List
                </button>
                <button
                  type="button"
                  aria-pressed={viewLayout === "board"}
                  onClick={() => setViewLayout("board")}
                  className={`inline-flex h-7 items-center gap-1 rounded px-2.5 text-xs font-medium ${
                    viewLayout === "board"
                      ? "bg-secondary text-foreground"
                      : "text-muted hover:text-foreground"
                  }`}
                >
                  <Icon name="board" className="size-3.5" />
                  Board
                </button>
              </div>
            </div>

            <label className="flex cursor-pointer items-center gap-2 text-xs font-medium text-foreground">
              <input
                type="checkbox"
                checked={favorite}
                onChange={(e) => setFavorite(e.currentTarget.checked)}
                className="size-4 rounded border-border accent-primary"
              />
              <span>Add to favorites</span>
            </label>
          </div>

          <div className="flex justify-end gap-2 border-t border-border pt-3">
            <button
              type="button"
              onClick={closeProjectDialog}
              className="inline-flex h-9 items-center rounded-md border border-border px-3.5 text-xs font-medium text-muted hover:bg-secondary hover:text-foreground focus-visible:outline-2 focus-visible:outline-primary"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={!name.trim()}
              className="primary inline-flex h-9 items-center rounded-md px-4 text-xs font-medium transition-opacity hover:opacity-90 disabled:opacity-45 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
            >
              {mode === "edit" ? "Save" : "Add"}
            </button>
          </div>
        </form>
      </div>
    </dialog>
  );
}

function TodoProjectDialog() {
  const { projectDialogRequest } = useTodos();
  if (!projectDialogRequest) return null;

  const key =
    projectDialogRequest.mode === "edit"
      ? `edit-${projectDialogRequest.project.id}`
      : `create-${projectDialogRequest.parentId ?? "root"}`;

  return (
    <TodoProjectDialogInner
      key={key}
      mode={projectDialogRequest.mode}
      initialProject={
        projectDialogRequest.mode === "edit"
          ? projectDialogRequest.project
          : undefined
      }
      defaultParentId={
        projectDialogRequest.mode === "create"
          ? projectDialogRequest.parentId
          : undefined
      }
    />
  );
}

const emptySubscribe = () => () => {};

function useSupportsPopover(): boolean {
  return useSyncExternalStore(
    emptySubscribe,
    () => Object.hasOwn(HTMLElement.prototype, "popover"),
    () => true
  );
}

function TodoToastHost({ suppressed }: { suppressed: boolean }) {
  const { toast, dismissToast } = useTodos();
  const popoverRef = useRef<HTMLDivElement>(null);
  const toastId = useId();
  const [paused, setPaused] = useState(false);
  const [liveAnnouncement, setLiveAnnouncement] = useState("");
  const priorFocusRef = useRef<HTMLElement | null>(null);
  const supportsPopover = useSupportsPopover();

  useEffect(() => {
    const el = popoverRef.current;
    if (!el) return;

    const shouldShow = Boolean(toast) && !suppressed;
    if (supportsPopover) {
      const isOpen = el.matches(":popover-open");
      if (shouldShow && !isOpen) {
        try {
          el.showPopover();
        } catch {
          // Ignore if already open or disconnected
        }
      } else if (!shouldShow && isOpen) {
        try {
          el.hidePopover();
        } catch {
          // Ignore
        }
      }
    }
  }, [supportsPopover, suppressed, toast]);

  useEffect(() => {
    if (!toast || suppressed) return;

    const announcement = toast.onUndo
      ? `${toast.message}. Actions available`
      : toast.message;

    const doc = document as Document & { ariaNotify?: (text: string) => void };
    if (typeof doc.ariaNotify === "function") {
      doc.ariaNotify(announcement);
      return;
    }

    const frame = requestAnimationFrame(() => {
      setLiveAnnouncement(announcement);
    });
    return () => cancelAnimationFrame(frame);
  }, [suppressed, toast]);

  useEffect(() => {
    if (!toast || suppressed || paused) return;
    const timer = window.setTimeout(() => {
      dismissToast();
    }, 5200);
    return () => window.clearTimeout(timer);
  }, [dismissToast, paused, suppressed, toast]);

  const handleClose = () => {
    const wasFocusedInside = popoverRef.current?.contains(
      document.activeElement
    );
    dismissToast();
    if (wasFocusedInside && priorFocusRef.current?.isConnected) {
      priorFocusRef.current.focus();
    }
  };

  const fallbackVisible = Boolean(toast) && !suppressed && !supportsPopover;

  return (
    <div role="region" aria-label="Notifications">
      <p className="sr-only">Screen reader announcements</p>
      <div aria-live="polite" className="sr-only">
        {toast && !suppressed ? liveAnnouncement : ""}
      </div>

      <div
        ref={popoverRef}
        id={toastId}
        {...(supportsPopover ? ({ popover: "manual" } as Record<string, string>) : {})}
        onPointerEnter={() => setPaused(true)}
        onPointerLeave={() => setPaused(false)}
        onFocusCapture={(event) => {
          if (
            event.relatedTarget instanceof HTMLElement &&
            !popoverRef.current?.contains(event.relatedTarget)
          ) {
            priorFocusRef.current = event.relatedTarget;
          }
          setPaused(true);
        }}
        onBlurCapture={(event) => {
          if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
            setPaused(false);
          }
        }}
        className={`todo-toast-popover z-50 items-center justify-between gap-3 rounded-xl border border-border bg-surface px-3.5 py-2.5 text-xs text-foreground shadow-xl ${
          fallbackVisible ? "flex" : supportsPopover ? "" : "hidden"
        }`}
      >
        <span className="min-w-0 flex-1 truncate font-medium">
          {toast?.message}
        </span>

        <div className="flex shrink-0 items-center gap-1.5">
          {toast?.onUndo && (
            <button
              type="button"
              onClick={() => {
                const undo = toast.onUndo;
                dismissToast();
                undo?.();
              }}
              className="rounded-md bg-primary/10 px-2.5 py-1 text-xs font-semibold text-primary transition-colors hover:bg-primary/20 focus-visible:outline-2 focus-visible:outline-primary"
            >
              {toast.undoLabel ?? "Undo"}
            </button>
          )}
          <button
            type="button"
            aria-label="Close notification"
            popoverTarget={supportsPopover ? toastId : undefined}
            popoverTargetAction={supportsPopover ? "hide" : undefined}
            onClick={handleClose}
            className="inline-flex size-6 items-center justify-center rounded-md text-muted transition-colors hover:bg-secondary hover:text-foreground focus-visible:outline-2 focus-visible:outline-primary"
          >
            <Icon name="x" className="size-3.5" />
          </button>
        </div>
      </div>
    </div>
  );
}

/** Hosts global Todos keyboard shortcuts ('Q' Quick Add), task/project dialogs, and Undo toast notifications. */
export function TodoDialogsHost() {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const { settingsOpen } = useAgent();
  const {
    hydrated,
    getTask,
    quickAddRequest,
    slotDialogRequest,
    activeTaskModalId,
    projectDialogRequest,
    openQuickAdd,
    openTaskModal,
    closeTaskModal,
  } = useTodos();

  const isTodosRoute =
    pathname === "/todos" || pathname.startsWith("/todos/");
  const activeProjectId = extractTodoProjectIdFromPathname(pathname);

  const rawTaskParam = searchParams.get("task");
  const urlTaskId = rawTaskParam ? extractEntityId(rawTaskParam) || null : null;
  const activeModalTask = activeTaskModalId ? getTask(activeTaskModalId) : undefined;
  const prevUrlTaskIdRef = useRef<string | null | undefined>(undefined);
  const prevModalTaskIdRef = useRef<string | null>(null);

  // Sync URL `?task=<slug>-<id>` -> open/close Task Detail Modal on load, deep-link, or Back/Forward.
  useEffect(() => {
    if (!hydrated) return;
    if (prevUrlTaskIdRef.current === urlTaskId) return;
    prevUrlTaskIdRef.current = urlTaskId;

    if (urlTaskId) {
      if (activeTaskModalId !== urlTaskId && getTask(urlTaskId)) {
        openTaskModal(urlTaskId);
      }
    } else if (activeTaskModalId !== null && isTodosRoute) {
      closeTaskModal();
    }
  }, [
    activeTaskModalId,
    closeTaskModal,
    getTask,
    hydrated,
    isTodosRoute,
    openTaskModal,
    urlTaskId,
  ]);

  // Sync open Task Detail Modal -> URL `?task=<task-slug>-<taskId>` on Todos routes.
  useEffect(() => {
    if (!hydrated) return;

    const applyUrlSync = () => {
      const nextParams = new URLSearchParams(window.location.search);
      if (activeModalTask && isTodosRoute) {
        const nextTaskSeg = formatSlugId(
          activeModalTask.title,
          activeModalTask.id,
          "untitled-task"
        );
        if (nextParams.get("task") === nextTaskSeg) return;
        nextParams.set("task", nextTaskSeg);
        prevUrlTaskIdRef.current = activeModalTask.id;
      } else if (!activeModalTask) {
        if (!nextParams.has("task")) return;
        nextParams.delete("task");
        prevUrlTaskIdRef.current = null;
      } else {
        return;
      }

      const qs = nextParams.toString();
      const nextRelative = `${window.location.pathname}${qs ? `?${qs}` : ""}${window.location.hash}`;
      window.history.replaceState(null, "", nextRelative);
    };

    const currentModalId = activeModalTask?.id ?? null;
    const modalSwitched = prevModalTaskIdRef.current !== currentModalId;
    prevModalTaskIdRef.current = currentModalId;

    if (modalSwitched) {
      applyUrlSync();
      return;
    }

    const timer = window.setTimeout(applyUrlSync, 250);
    return () => window.clearTimeout(timer);
  }, [activeModalTask, hydrated, isTodosRoute]);

  const anyModalOpen =
    quickAddRequest !== null ||
    slotDialogRequest !== null ||
    activeTaskModalId !== null ||
    projectDialogRequest !== null ||
    settingsOpen;

  useEffect(() => {
    if (!isTodosRoute) return;
    const onKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) {
        return;
      }
      if (event.key.toLowerCase() !== "q") return;
      if (anyModalOpen || document.querySelector("dialog[open]")) return;

      const target = event.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable)
      ) {
        return;
      }

      event.preventDefault();
      openQuickAdd(
        activeProjectId
          ? { defaultProjectId: activeProjectId }
          : pathname === "/todos/inbox"
            ? { defaultProjectId: null }
            : {}
      );
    };

    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [activeProjectId, anyModalOpen, isTodosRoute, openQuickAdd, pathname]);

  return (
    <>
      <TodoQuickAddDialog />
      <TodoSlotDialog />
      <TodoTaskDetailDialog />
      <TodoProjectDialog />
      <TodoToastHost suppressed={anyModalOpen} />
    </>
  );
}
