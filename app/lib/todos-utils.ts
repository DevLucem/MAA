import {
  addMonthsPlainDate,
  dayOfWeek,
  daysInMonth,
  epochDayToPlainDate,
  formatPlainDate,
  type NotionColor,
  parsePlainDate,
  plainDateToEpochDay,
} from "./database-types";
import { createId, resolveCoverBackground } from "./docs-utils";
import { extractEntityId, formatSlugId } from "./entity-urls";
import { sanitizeIconValue } from "./icon-utils";

export const TODOS_STORAGE_KEY = "maa-todos-v1";

export type TodoPriority = 1 | 2 | 3 | 4;
export type TodoViewLayout = "list" | "board";
export type TodoSortBy = "manual" | "due" | "priority" | "title" | "created";
export type TodoRecurrenceFrequency =
  | "daily"
  | "weekdays"
  | "weekly"
  | "monthly"
  | "yearly";

export interface TodoRecurrence {
  frequency: TodoRecurrenceFrequency;
  interval: number;
  /** 0 (Sun) - 6 (Sat), optionally used for weekly recurrence. */
  weekday?: number;
}

export interface TodoProject {
  id: string;
  name: string;
  color: NotionColor;
  icon?: string;
  description?: string;
  cover?: string;
  parentId?: string;
  favorite?: boolean;
  viewLayout?: TodoViewLayout;
  tags?: string[];
  order: number;
  createdAt: string;
  trashedAt?: string;
}

export interface TodoSection {
  id: string;
  /** Owning Todo project ID, or `null` for Inbox sections. */
  projectId: string | null;
  /** Optional parent section ID within the same project (or Inbox). */
  parentId?: string;
  name: string;
  tags?: string[];
  order: number;
  collapsed?: boolean;
  createdAt: string;
}

export interface TodoLabel {
  id: string;
  name: string;
  color: NotionColor;
  favorite?: boolean;
}

export interface TodoSlot {
  id: string;
  name: string;
  /** Anchor occurrence date in YYYY-MM-DD format. */
  date: string;
  /** Optional start time in 24-hour HH:MM format. */
  startTime?: string;
  /** Optional end time in 24-hour HH:MM format. */
  endTime?: string;
  /** Optional recurrence rule (daily, weekdays, weekly, monthly, yearly). */
  recurrence?: TodoRecurrence;
  /** Ordered task IDs assigned to this slot. */
  taskIds?: string[];
  order: number;
  createdAt: string;
  updatedAt: string;
}

export interface TodoComment {
  id: string;
  text: string;
  createdAt: string;
}

export interface TodoTask {
  id: string;
  title: string;
  description?: string;
  /** null means Inbox. */
  projectId: string | null;
  sectionId?: string | null;
  parentId?: string | null;
  priority: TodoPriority;
  /** Location-agnostic calendar date YYYY-MM-DD. */
  dueDate?: string;
  /** Wall-clock time HH:mm (24h). */
  dueTime?: string;
  /** Optional wall-clock end time HH:mm (24h) for time-range tasks. */
  dueEndTime?: string;
  recurrence?: TodoRecurrence;
  labels: string[];
  completed: boolean;
  completedAt?: string;
  /** YYYY-MM-DD when a recurring task was most recently completed and rolled forward. */
  lastCompletedDate?: string;
  order: number;
  comments?: TodoComment[];
  createdAt: string;
  updatedAt: string;
}

export interface TodoCompletionLog {
  id: string;
  taskId: string;
  title: string;
  projectId: string | null;
  completedAt: string;
  previousDueDate?: string;
}

export const PRIORITY_META: Record<
  TodoPriority,
  {
    label: string;
    short: string;
    colorVar: string;
    textClass: string;
    pillClass: string;
  }
> = {
  1: {
    label: "Priority 1",
    short: "P1",
    colorVar: "var(--danger)",
    textClass: "text-danger",
    pillClass: "notion-pill-red",
  },
  2: {
    label: "Priority 2",
    short: "P2",
    colorVar: "var(--notion-orange)",
    textClass: "notion-text-orange",
    pillClass: "notion-pill-orange",
  },
  3: {
    label: "Priority 3",
    short: "P3",
    colorVar: "var(--primary)",
    textClass: "text-primary",
    pillClass: "notion-pill-blue",
  },
  4: {
    label: "Priority 4",
    short: "P4",
    colorVar: "var(--muted)",
    textClass: "text-muted",
    pillClass: "notion-pill-default",
  },
};

export const PROJECT_COLORS: ReadonlyArray<{
  id: NotionColor;
  label: string;
  dotVar: string;
}> = [
  { id: "blue", label: "Blue", dotVar: "var(--notion-blue)" },
  { id: "red", label: "Red", dotVar: "var(--notion-red)" },
  { id: "orange", label: "Orange", dotVar: "var(--notion-orange)" },
  { id: "yellow", label: "Yellow", dotVar: "var(--notion-yellow)" },
  { id: "green", label: "Green", dotVar: "var(--notion-green)" },
  { id: "purple", label: "Purple", dotVar: "var(--notion-purple)" },
  { id: "pink", label: "Pink", dotVar: "var(--notion-pink)" },
  { id: "brown", label: "Brown", dotVar: "var(--notion-brown)" },
  { id: "gray", label: "Gray", dotVar: "var(--notion-gray)" },
  { id: "default", label: "Default", dotVar: "var(--muted)" },
];

const VALID_NOTION_COLORS = new Set<NotionColor>(
  PROJECT_COLORS.map((c) => c.id)
);

const SHORT_MONTHS = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
] as const;

const FULL_WEEKDAYS = [
  "Sunday",
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
] as const;

const SHORT_WEEKDAYS = [
  "Sun",
  "Mon",
  "Tue",
  "Wed",
  "Thu",
  "Fri",
  "Sat",
] as const;

interface TemporalPlainDateInstance {
  toString(): string;
  add(
    duration: { days?: number; months?: number; years?: number },
    options?: { overflow?: "constrain" | "reject" }
  ): TemporalPlainDateInstance;
}

interface TemporalPlainDateNamespace {
  from(value: string): TemporalPlainDateInstance;
}

function getTemporalPlainDate(): TemporalPlainDateNamespace | undefined {
  return (
    globalThis as { Temporal?: { PlainDate?: TemporalPlainDateNamespace } }
  ).Temporal?.PlainDate;
}

/** Normalizes a label name into a lowercase single-token slug without leading @. */
export function normalizeLabelName(name: string): string {
  return name
    .trim()
    .replace(/^[@#]+/, "")
    .replace(/\s+/g, "-")
    .toLowerCase();
}

export function projectDisplayName(project: Pick<TodoProject, "name">): string {
  return project.name.trim() || "Untitled project";
}

export interface ParsedTodoEmbedLink {
  projectId: string;
  sectionId?: string;
}

const TODO_PROJECT_PATH_PREFIX = "/todos/project/";

/** Builds an internal href for a Todo project or specific section deep link. */
export function buildTodoProjectHref(
  projectOrId: string | { id: string; name?: string | null },
  sectionOrId?: string | { id: string; name?: string | null } | null
): string {
  const projectSeg =
    typeof projectOrId === "string"
      ? projectOrId
      : formatSlugId(projectOrId.name, projectOrId.id, "untitled-project");
  const base = `${TODO_PROJECT_PATH_PREFIX}${encodeURIComponent(projectSeg)}`;
  if (!sectionOrId) return base;
  const cleanSection =
    typeof sectionOrId === "string"
      ? sectionOrId.trim()
      : formatSlugId(sectionOrId.name, sectionOrId.id, "section");
  return cleanSection ? `${base}?section=${encodeURIComponent(cleanSection)}` : base;
}

/** Builds a shareable URL for a Todo project or section using `origin` when available. */
export function buildTodoProjectUrl(
  projectOrId: string | { id: string; name?: string | null },
  sectionOrId?: string | { id: string; name?: string | null } | null,
  origin?: string
): string {
  const href = buildTodoProjectHref(projectOrId, sectionOrId);
  const cleanOrigin = origin?.trim().replace(/\/+$/, "");
  return cleanOrigin ? `${cleanOrigin}${href}` : href;
}

/** Builds an internal href for Todo Inbox or a specific Inbox section deep link. */
export function buildTodoInboxHref(
  sectionOrId?: string | { id: string; name?: string | null } | null
): string {
  const base = "/todos/inbox";
  if (!sectionOrId) return base;
  const cleanSection =
    typeof sectionOrId === "string"
      ? sectionOrId.trim()
      : formatSlugId(sectionOrId.name, sectionOrId.id, "section");
  return cleanSection ? `${base}?section=${encodeURIComponent(cleanSection)}` : base;
}

/** Builds a shareable URL for Todo Inbox or an Inbox section using `origin` when available. */
export function buildTodoInboxUrl(
  sectionOrId?: string | { id: string; name?: string | null } | null,
  origin?: string
): string {
  const href = buildTodoInboxHref(sectionOrId);
  const cleanOrigin = origin?.trim().replace(/\/+$/, "");
  return cleanOrigin ? `${cleanOrigin}${href}` : href;
}

/** Parses an internal path or full origin URL pointing to a Todo project or section. */
export function parseTodoEmbedLink(
  raw: string,
  currentOrigin?: string
): ParsedTodoEmbedLink | null {
  const trimmed = raw.trim();
  if (!trimmed || /\s/.test(trimmed)) return null;

  let url: URL;
  if (trimmed.startsWith(TODO_PROJECT_PATH_PREFIX)) {
    try {
      url = new URL(trimmed, "http://localhost");
    } catch {
      return null;
    }
  } else if (/^https?:\/\//i.test(trimmed)) {
    try {
      url = new URL(trimmed);
    } catch {
      return null;
    }
    if (currentOrigin) {
      const normalizedOrigin = currentOrigin.trim().replace(/\/+$/, "");
      if (url.origin !== normalizedOrigin) return null;
    }
  } else {
    return null;
  }

  if (!url.pathname.startsWith(TODO_PROJECT_PATH_PREFIX)) return null;
  const rest = url.pathname.slice(TODO_PROJECT_PATH_PREFIX.length);
  const segments = rest.split("/");
  if (segments.length > 2 || (segments.length === 2 && segments[1] !== "")) {
    return null;
  }
  const rawProjectId = segments[0];
  if (!rawProjectId) return null;

  const projectId = extractEntityId(rawProjectId);
  if (!projectId) return null;

  let rawSection = url.searchParams.get("section")?.trim() || undefined;
  if (!rawSection && url.hash.length > 1) {
    try {
      rawSection =
        new URLSearchParams(url.hash.slice(1)).get("section")?.trim() ||
        undefined;
    } catch {
      rawSection = undefined;
    }
  }
  const sectionId = rawSection ? extractEntityId(rawSection) || undefined : undefined;

  return {
    projectId,
    ...(sectionId ? { sectionId } : {}),
  };
}

/** Validates and normalizes YYYY-MM-DD using strict civil calendar checks. */
export function normalizePlainDateIso(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const parsed = parsePlainDate(value);
  return parsed ? formatPlainDate(parsed) : undefined;
}

/** Validates wall-clock HH:mm (24h). */
export function normalizeDueTime(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const match = /^(\d{1,2}):(\d{2})$/.exec(value.trim());
  if (!match) return undefined;
  const hour = Number(match[1]);
  const minute = Number(match[2]);
  if (hour < 0 || hour > 23 || minute < 0 || minute > 59) return undefined;
  return `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`;
}

/** Adds delta calendar days to YYYY-MM-DD without timezone drift. */
export function addDaysIso(iso: string, delta: number): string {
  const TemporalPlainDate = getTemporalPlainDate();
  if (TemporalPlainDate) {
    try {
      return TemporalPlainDate.from(iso).add({ days: delta }).toString();
    } catch {
      // Fall back to civil calendar math if invalid
    }
  }
  const parts = parsePlainDate(iso);
  if (!parts) return iso;
  return formatPlainDate(epochDayToPlainDate(plainDateToEpochDay(parts) + delta));
}

/** Adds deltaMonths calendar months with overflow: 'constrain' month-end clamping. */
export function addMonthsIso(iso: string, deltaMonths: number): string {
  const TemporalPlainDate = getTemporalPlainDate();
  if (TemporalPlainDate) {
    try {
      return TemporalPlainDate.from(iso)
        .add({ months: deltaMonths }, { overflow: "constrain" })
        .toString();
    } catch {
      // Fall back to civil calendar math
    }
  }
  const parts = parsePlainDate(iso);
  if (!parts) return iso;
  const nextYm = addMonthsPlainDate(parts.year, parts.month, deltaMonths);
  const clampedDay = Math.min(parts.day, daysInMonth(nextYm.year, nextYm.month));
  return formatPlainDate({
    year: nextYm.year,
    month: nextYm.month,
    day: clampedDay,
  });
}

/** Returns 0 (Sun) through 6 (Sat) for a YYYY-MM-DD calendar date. */
export function getWeekdayFromIso(iso: string): number {
  const parts = parsePlainDate(iso);
  return parts ? dayOfWeek(parts) : 0;
}

/** Returns the upcoming Saturday (or next Saturday if today is Saturday). */
export function getNextWeekendIso(todayIso: string): string {
  const dow = getWeekdayFromIso(todayIso);
  const offset = dow === 6 ? 7 : 6 - dow;
  return addDaysIso(todayIso, offset);
}

/** Returns the upcoming Monday (next week start). */
export function getNextWeekMondayIso(todayIso: string): string {
  const dow = getWeekdayFromIso(todayIso);
  const offset = dow === 0 ? 1 : 8 - dow;
  return addDaysIso(todayIso, offset);
}

export function isOverdue(
  dueDate: string | undefined,
  todayIso: string
): boolean {
  return Boolean(dueDate && todayIso && dueDate < todayIso);
}

/**
 * Returns true when a task's due date/time is late relative to `todayIso` and `nowTimeHm` (HH:MM).
 * - Any date before `todayIso` is late.
 * - On `todayIso`, if a due time (or time range) is set and `nowTimeHm` has passed it
 *   (excluding overnight ranges where `dueEndTime < dueTime`), the task is late.
 */
export function isDueDateTimeLate(
  dueDate: string | undefined,
  dueTime: string | undefined,
  todayIso: string,
  nowTimeHm?: string | null,
  dueEndTime?: string
): boolean {
  if (!dueDate || !todayIso) return false;
  if (dueDate < todayIso) return true;
  if (dueDate !== todayIso || !nowTimeHm) return false;
  const startHm = dueTime ? normalizeDueTime(dueTime) : undefined;
  const endHm = dueEndTime ? normalizeDueTime(dueEndTime) : undefined;
  if (!startHm) return false;
  if (endHm && endHm < startHm) return false;
  if (endHm) return nowTimeHm >= endHm;
  return nowTimeHm > startHm;
}

/** Formats HH:mm wall-clock time as 12-hour display (e.g. "3:00 PM"). */
export function formatDueTime(dueTime: string): string {
  const norm = normalizeDueTime(dueTime);
  if (!norm) return dueTime;
  const [hStr, mStr] = norm.split(":");
  const h24 = Number(hStr);
  const period = h24 >= 12 ? "PM" : "AM";
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  return `${h12}:${mStr} ${period}`;
}

export type DueTone = "overdue" | "today" | "tomorrow" | "upcoming" | "future";

/** Formats a task's due date + time (or time range) into Todoist-style relative text and semantic tone. */
export function formatTodoDueLabel(
  dueDate: string,
  dueTime: string | undefined,
  todayIso: string,
  dueEndTime?: string,
  nowTimeHm?: string | null
): { label: string; tone: DueTone } {
  const dParts = parsePlainDate(dueDate);
  const tParts = parsePlainDate(todayIso);
  if (!dParts) {
    return { label: dueDate, tone: "future" };
  }

  let label: string;
  let tone: DueTone = "future";

  if (tParts) {
    const diff = plainDateToEpochDay(dParts) - plainDateToEpochDay(tParts);
    if (diff < 0) {
      tone = "overdue";
      if (diff === -1) {
        label = "Yesterday";
      } else {
        label =
          dParts.year === tParts.year
            ? `${SHORT_MONTHS[dParts.month - 1]} ${dParts.day}`
            : `${SHORT_MONTHS[dParts.month - 1]} ${dParts.day}, ${dParts.year}`;
      }
    } else if (diff === 0) {
      tone = isDueDateTimeLate(dueDate, dueTime, todayIso, nowTimeHm, dueEndTime)
        ? "overdue"
        : "today";
      label = "Today";
    } else if (diff === 1) {
      tone = "tomorrow";
      label = "Tomorrow";
    } else if (diff <= 6) {
      tone = "upcoming";
      label = FULL_WEEKDAYS[dayOfWeek(dParts)];
    } else {
      tone = "future";
      label =
        dParts.year === tParts.year
          ? `${SHORT_MONTHS[dParts.month - 1]} ${dParts.day}`
          : `${SHORT_MONTHS[dParts.month - 1]} ${dParts.day}, ${dParts.year}`;
    }
  } else {
    label = `${SHORT_MONTHS[dParts.month - 1]} ${dParts.day}`;
  }

  if (dueTime) {
    const timeText = dueEndTime
      ? `${formatDueTime(dueTime)} – ${formatDueTime(dueEndTime)}`
      : formatDueTime(dueTime);
    label = `${label} ${timeText}`;
  }

  return { label, tone };
}

/** Formats day section headers in Upcoming & Today views. */
export function formatDayHeader(
  iso: string,
  todayIso: string
): { primary: string; secondary: string } {
  const dParts = parsePlainDate(iso);
  const tParts = parsePlainDate(todayIso);
  if (!dParts) return { primary: iso, secondary: "" };

  const primary =
    tParts && dParts.year !== tParts.year
      ? `${SHORT_MONTHS[dParts.month - 1]} ${dParts.day}, ${dParts.year}`
      : `${SHORT_MONTHS[dParts.month - 1]} ${dParts.day}`;

  const weekdayName = FULL_WEEKDAYS[dayOfWeek(dParts)];
  if (!tParts) return { primary, secondary: weekdayName };

  const diff = plainDateToEpochDay(dParts) - plainDateToEpochDay(tParts);
  if (diff === 0) return { primary, secondary: `Today · ${weekdayName}` };
  if (diff === 1) return { primary, secondary: `Tomorrow · ${weekdayName}` };
  if (diff === -1) return { primary, secondary: `Yesterday · ${weekdayName}` };
  return { primary, secondary: weekdayName };
}

/** Formats short header subtitle date (e.g. "Sun, Nov 22"). */
export function formatHeaderToday(iso: string): string {
  const parts = parsePlainDate(iso);
  if (!parts) return "";
  return `${SHORT_WEEKDAYS[dayOfWeek(parts)]}, ${SHORT_MONTHS[parts.month - 1]} ${parts.day}`;
}

export function formatShortMonthDay(iso: string): {
  month: string;
  weekdayShort: string;
  day: number;
} {
  const parts = parsePlainDate(iso);
  if (!parts) return { month: "", weekdayShort: "", day: 1 };
  return {
    month: SHORT_MONTHS[parts.month - 1],
    weekdayShort: SHORT_WEEKDAYS[dayOfWeek(parts)],
    day: parts.day,
  };
}

export function formatRecurrenceLabel(rec: TodoRecurrence): string {
  const interval = Math.max(1, Math.floor(rec.interval) || 1);
  if (rec.frequency === "weekdays") return "Every weekday";
  if (rec.frequency === "daily") {
    return interval === 1 ? "Every day" : `Every ${interval} days`;
  }
  if (rec.frequency === "weekly") {
    if (rec.weekday !== undefined) {
      const weekdayLabel = FULL_WEEKDAYS[rec.weekday] ?? "week";
      return interval === 1
        ? `Every ${weekdayLabel}`
        : `Every ${interval} weeks on ${weekdayLabel}`;
    }
    return interval === 1 ? "Every week" : `Every ${interval} weeks`;
  }
  if (rec.frequency === "monthly") {
    return interval === 1 ? "Every month" : `Every ${interval} months`;
  }
  return interval === 1 ? "Every year" : `Every ${interval} years`;
}

export function getDefaultDueDateForRecurrence(
  rec: TodoRecurrence,
  todayIso: string
): string {
  if (!todayIso) return "";
  if (rec.frequency === "weekly" && rec.weekday !== undefined) {
    const currentDow = getWeekdayFromIso(todayIso);
    return currentDow === rec.weekday
      ? todayIso
      : nextOccurrenceOfWeekday(todayIso, rec.weekday);
  }
  if (rec.frequency === "weekdays") {
    return nextWeekdayOnOrAfter(todayIso);
  }
  return todayIso;
}

function stepWeekdayOnce(iso: string): string {
  let next = addDaysIso(iso, 1);
  for (let i = 0; i < 7; i += 1) {
    const dow = getWeekdayFromIso(next);
    if (dow !== 0 && dow !== 6) return next;
    next = addDaysIso(next, 1);
  }
  return next;
}

function stepRecurrenceByCount(
  base: string,
  rec: TodoRecurrence,
  stepCount: number
): string {
  const interval = Math.max(1, Math.floor(rec.interval) || 1);
  switch (rec.frequency) {
    case "daily":
      return addDaysIso(base, interval * stepCount);
    case "weekly": {
      if (rec.weekday !== undefined) {
        const anchor =
          getWeekdayFromIso(base) === rec.weekday
            ? base
            : addDaysIso(nextOccurrenceOfWeekday(base, rec.weekday), -7);
        return addDaysIso(anchor, 7 * interval * stepCount);
      }
      return addDaysIso(base, 7 * interval * stepCount);
    }
    case "monthly":
      return addMonthsIso(base, interval * stepCount);
    case "yearly":
      return addMonthsIso(base, 12 * interval * stepCount);
    case "weekdays": {
      let next = base;
      for (let i = 0; i < stepCount; i += 1) {
        next = stepWeekdayOnce(next);
      }
      return next;
    }
  }
}

/** Advances a recurring task's due date strictly past todayIso so overdue recurrences land in the future without month-end drift. */
export function computeNextRecurrenceDate(
  fromIso: string,
  rec: TodoRecurrence,
  todayIso: string
): string {
  const base = normalizePlainDateIso(fromIso) ?? todayIso;
  if (rec.frequency === "weekdays") {
    let next = stepWeekdayOnce(base);
    if (!todayIso) return next;
    let guard = 0;
    while (next <= todayIso && guard < 1000) {
      next = stepWeekdayOnce(next);
      guard += 1;
    }
    return next;
  }

  let stepCount = 1;
  let next = stepRecurrenceByCount(base, rec, stepCount);
  if (!todayIso) return next;
  while (next <= todayIso && stepCount < 1000) {
    stepCount += 1;
    next = stepRecurrenceByCount(base, rec, stepCount);
  }
  return next;
}

const WEEKDAY_MAP: Record<string, number> = {
  sun: 0,
  sunday: 0,
  mon: 1,
  monday: 1,
  tue: 2,
  tues: 2,
  tuesday: 2,
  wed: 3,
  wednesday: 3,
  thu: 4,
  thur: 4,
  thurs: 4,
  thursday: 4,
  fri: 5,
  friday: 5,
  sat: 6,
  saturday: 6,
};

const MONTH_MAP: Record<string, number> = {
  jan: 1,
  january: 1,
  feb: 2,
  february: 2,
  mar: 3,
  march: 3,
  apr: 4,
  april: 4,
  may: 5,
  jun: 6,
  june: 6,
  jul: 7,
  july: 7,
  aug: 8,
  august: 8,
  sep: 9,
  sept: 9,
  september: 9,
  oct: 10,
  october: 10,
  nov: 11,
  november: 11,
  dec: 12,
  december: 12,
};

const RECURRENCE_WORD_NUMBERS: Record<string, number> = {
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
  eleven: 11,
  twelve: 12,
};

function parseIntervalToken(raw: string): number | null {
  const cleaned = raw.trim().toLowerCase();
  const digitMatch = /^(\d+)(?:st|nd|rd|th)?$/.exec(cleaned);
  if (digitMatch) {
    const parsed = Number(digitMatch[1]);
    if (!Number.isFinite(parsed) || parsed < 1) return null;
    return Math.max(1, Math.min(365, Math.floor(parsed)));
  }
  return RECURRENCE_WORD_NUMBERS[cleaned] ?? null;
}

function nextOccurrenceOfWeekday(todayIso: string, targetDow: number): string {
  const currentDow = getWeekdayFromIso(todayIso);
  let delta = (targetDow - currentDow + 7) % 7;
  if (delta === 0) delta = 7;
  return addDaysIso(todayIso, delta);
}

function nextWeekdayOnOrAfter(iso: string): string {
  let cur = iso;
  for (let i = 0; i < 7; i += 1) {
    const dow = getWeekdayFromIso(cur);
    if (dow !== 0 && dow !== 6) return cur;
    cur = addDaysIso(cur, 1);
  }
  return iso;
}

export type ParsedQuickTodoTokenKind =
  | "priority"
  | "label"
  | "project"
  | "section"
  | "recurrence"
  | "dueDate"
  | "dueTime";

export interface ParsedQuickTodoToken {
  kind: ParsedQuickTodoTokenKind;
  start: number;
  end: number;
  text: string;
}

export interface DismissedTokenSpan {
  start: number;
  end: number;
  text: string;
}

export interface ParseTodoQuickInputOptions {
  ignoredSpans?: ReadonlyArray<{ start: number; end: number }>;
  sections?: TodoSection[];
  currentProjectId?: string | null;
}

/** Returns true when two recurrence schedules are functionally identical. */
export function areRecurrencesEqual(
  a?: TodoRecurrence,
  b?: TodoRecurrence
): boolean {
  if (!a && !b) return true;
  if (!a || !b) return false;
  return (
    a.frequency === b.frequency &&
    (Math.max(1, Math.floor(a.interval) || 1) ===
      Math.max(1, Math.floor(b.interval) || 1)) &&
    a.weekday === b.weekday
  );
}

export interface ParsedQuickTodo {
  cleanedTitle: string;
  tokens: ParsedQuickTodoToken[];
  priority?: TodoPriority;
  dueDate?: string;
  dueDateInferred?: boolean;
  dueTime?: string;
  endTime?: string;
  recurrence?: TodoRecurrence;
  labels: string[];
  projectId?: string | null;
  matchedProjectName?: string;
  sectionId?: string | null;
  matchedSectionName?: string;
}

/** Shifts or drops dismissed smart-parse spans after an inline text edit. */
export function adjustDismissedSpans(
  prevValue: string,
  nextValue: string,
  prevSpans: ReadonlyArray<DismissedTokenSpan>
): DismissedTokenSpan[] {
  if (prevSpans.length === 0 || !nextValue) return [];
  if (prevValue === nextValue) return [...prevSpans];

  const minLen = Math.min(prevValue.length, nextValue.length);
  let prefixLen = 0;
  while (prefixLen < minLen && prevValue[prefixLen] === nextValue[prefixLen]) {
    prefixLen += 1;
  }

  let suffixLen = 0;
  const maxSuffix = minLen - prefixLen;
  while (
    suffixLen < maxSuffix &&
    prevValue[prevValue.length - 1 - suffixLen] ===
      nextValue[nextValue.length - 1 - suffixLen]
  ) {
    suffixLen += 1;
  }

  const oldEditEnd = prevValue.length - suffixLen;
  const delta = nextValue.length - prevValue.length;
  const nextSpans: DismissedTokenSpan[] = [];

  for (const span of prevSpans) {
    let nextStart: number;
    let nextEnd: number;
    if (prefixLen >= span.end) {
      nextStart = span.start;
      nextEnd = span.end;
    } else if (oldEditEnd <= span.start) {
      nextStart = span.start + delta;
      nextEnd = span.end + delta;
    } else {
      continue;
    }

    if (
      nextStart < 0 ||
      nextEnd > nextValue.length ||
      nextValue.slice(nextStart, nextEnd) !== span.text
    ) {
      continue;
    }

    // Drop dismissal if typing directly extended the right edge into a longer word (e.g. "tom" -> "tomorrow").
    if (
      prefixLen === span.end &&
      nextEnd < nextValue.length &&
      /[a-zA-Z0-9_-]/.test(nextValue[nextEnd])
    ) {
      continue;
    }

    nextSpans.push({ start: nextStart, end: nextEnd, text: span.text });
  }

  return nextSpans;
}

/** Parses Todoist-style inline tokens (p1-p4, @label, #project, dates, times, and "every ...") with source span tracking. */
export function parseTodoQuickInput(
  raw: string,
  todayIso: string,
  projects: TodoProject[],
  options?: ParseTodoQuickInputOptions
): ParsedQuickTodo {
  let masked = raw.replace(/\[([^\]\n]+)\]\(([^)\s]+)\)/g, (match) =>
    "\uE000".repeat(match.length)
  );
  if (options?.ignoredSpans) {
    for (const span of options.ignoredSpans) {
      const start = Math.max(0, Math.min(masked.length, span.start));
      const end = Math.max(start, Math.min(masked.length, span.end));
      if (end > start) {
        masked =
          masked.slice(0, start) +
          "\uE002".repeat(end - start) +
          masked.slice(end);
      }
    }
  }

  const tokens: ParsedQuickTodoToken[] = [];
  let priority: TodoPriority | undefined;
  let dueDate: string | undefined;
  let dueDateInferred = false;
  let dueTime: string | undefined;
  let recurrence: TodoRecurrence | undefined;
  const labels: string[] = [];
  let projectId: string | null | undefined;
  let matchedProjectName: string | undefined;
  let sectionId: string | null | undefined;
  let matchedSectionName: string | undefined;

  const consume = (
    kind: ParsedQuickTodoTokenKind,
    pattern: RegExp,
    handler: (match: RegExpExecArray) => boolean
  ) => {
    const re = new RegExp(pattern.source, pattern.flags);
    let m: RegExpExecArray | null;
    while ((m = re.exec(masked)) !== null) {
      if (handler(m)) {
        const leadingWs = m[0].length - m[0].trimStart().length;
        const start = m.index + leadingWs;
        let end = m.index + m[0].length;
        while (end > start && /\s/.test(raw[end - 1])) {
          end -= 1;
        }
        if (end > start) {
          tokens.push({
            kind,
            start,
            end,
            text: raw.slice(start, end),
          });
          masked =
            masked.slice(0, start) +
            " ".repeat(end - start) +
            masked.slice(end);
        }
        re.lastIndex = 0;
      } else {
        if (!re.global) break;
      }
    }
  };

  // 1. Priority p1..p4
  consume("priority", /(?:^|\s)p([1-4])(?=$|[\s,.;!?])/i, (m) => {
    priority = Number(m[1]) as TodoPriority;
    return true;
  });

  // 2. @labels
  consume("label", /(?:^|\s)@([a-zA-Z0-9_-]+)(?=$|[\s,.;!?])/g, (m) => {
    const norm = normalizeLabelName(m[1]);
    if (norm && !labels.includes(norm)) labels.push(norm);
    return true;
  });

  // 3. #project (supports quoted #"Project Name" or #ProjectName)
  consume(
    "project",
    /(?:^|\s)#(?:"([^"]+)"|([^\s#,;!?]+))(?=$|[\s,;!?])/g,
    (m) => {
      const token = (m[1] ?? m[2] ?? "").trim();
      if (!token) return false;
      const lowered = token.toLowerCase();
      if (lowered === "inbox") {
        projectId = null;
        matchedProjectName = "Inbox";
        return true;
      }
      const slugged = lowered.replace(/[-_]+/g, " ");
      const match = projects.find((p) => {
        const pName = projectDisplayName(p).toLowerCase();
        return (
          pName === lowered ||
          pName === slugged ||
          pName.replace(/\s+/g, "") === lowered.replace(/\s+/g, "")
        );
      });
      if (match) {
        projectId = match.id;
        matchedProjectName = projectDisplayName(match);
        return true;
      }
      return false;
    }
  );

  // 3a. #tag (any #token that didn't match a project becomes a global tag/label)
  consume("label", /(?:^|\s)#([a-zA-Z0-9][a-zA-Z0-9_-]{0,48})(?=$|[\s,.;!?])/g, (m) => {
    const norm = normalizeLabelName(m[1]);
    if (norm && !labels.includes(norm)) labels.push(norm);
    return true;
  });

  // 3b. /section (matches sections belonging to target project or Inbox when null, never at start of sentence)
  const targetSectionProjectId =
    projectId !== undefined ? projectId : (options?.currentProjectId ?? null);
  if (options?.sections?.length) {
    const projectSections = options.sections.filter(
      (s) => s.projectId === targetSectionProjectId
    );
    if (projectSections.length > 0) {
      consume(
        "section",
        /(?:^|\s)\/(?:"([^"]+)"|([^\s,;!?]+))(?=$|[\s,;!?])/g,
        (m) => {
          const leadingWs = m[0].length - m[0].trimStart().length;
          const slashIdx = m.index + leadingWs;
          const before = raw.slice(0, slashIdx);
          const lineBefore = before.slice(before.lastIndexOf("\n") + 1);
          if (
            lineBefore.trim().length === 0 ||
            /[.!?]["')\]]*\s+$/.test(lineBefore)
          ) {
            return false;
          }

          const token = (m[1] ?? m[2] ?? "").trim();
          if (!token) return false;
          const lowered = token.toLowerCase();
          const slugged = lowered.replace(/[-_]+/g, " ");
          const matchByName = (candidate: string) => {
            const cLower = candidate.toLowerCase();
            return (
              cLower === lowered ||
              cLower === slugged ||
              cLower.replace(/\s+/g, "") === lowered.replace(/\s+/g, "")
            );
          };
          const match =
            projectSections.find((s) => matchByName(s.name)) ??
            projectSections.find((s) =>
              matchByName(getSectionPathLabel(projectSections, s.id).replace(/\s*\/\s*/g, "/"))
            ) ??
            projectSections.find((s) =>
              matchByName(getSectionPathLabel(projectSections, s.id).replace(/\s*\/\s*/g, " "))
            );
          if (match) {
            sectionId = match.id;
            matchedSectionName = match.name;
            return true;
          }
          return false;
        }
      );
    }
  }

  // 4. Recurrence ("every ...", "ev ...", "everyday", "daily", etc.)
  const EVERY_PAT = "(?:every|ev)";
  const NUM_PAT = "(?:\\d+(?:st|nd|rd|th)?|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)";
  const DOW_PAT = "mon(?:day)?|tue(?:s|sday)?|wed(?:nesday)?|thu(?:r|rs|rsday)?|fri(?:day)?|sat(?:urday)?|sun(?:day)?";
  const UNIT_PAT = "days?|daily|weeks?|wks?|weekly|months?|mos?|monthly|years?|yrs?|yearly";
  let inferredPartOfDayTime: string | undefined;

  consume(
    "recurrence",
    new RegExp(
      `(?:^|\\s)${EVERY_PAT}\\s+other\\s+(day|week|month|year|${DOW_PAT})(?=$|[\\s,.;!?])`,
      "i"
    ),
    (m) => {
      const target = m[1].toLowerCase();
      if (target === "day") recurrence = { frequency: "daily", interval: 2 };
      else if (target === "week") recurrence = { frequency: "weekly", interval: 2 };
      else if (target === "month") recurrence = { frequency: "monthly", interval: 2 };
      else if (target === "year") recurrence = { frequency: "yearly", interval: 2 };
      else {
        const dow = WEEKDAY_MAP[target];
        if (dow !== undefined) {
          recurrence = { frequency: "weekly", interval: 2, weekday: dow };
        }
      }
      return Boolean(recurrence);
    }
  );

  if (!recurrence) {
    consume(
      "recurrence",
      new RegExp(
        `(?:^|\\s)${EVERY_PAT}\\s+(?:weekday|week\\s+day|workday|work\\s+day|business\\s+day)s?(?=$|[\\s,.;!?])`,
        "i"
      ),
      () => {
        recurrence = { frequency: "weekdays", interval: 1 };
        return true;
      }
    );
  }

  if (!recurrence) {
    consume(
      "recurrence",
      new RegExp(
        `(?:^|\\s)${EVERY_PAT}\\s+(?:single\\s+)?(morning|afternoon|evening|night)s?(?=$|[\\s,.;!?])`,
        "i"
      ),
      (m) => {
        recurrence = { frequency: "daily", interval: 1 };
        const part = m[1].toLowerCase();
        if (part === "morning") inferredPartOfDayTime = "09:00";
        else if (part === "afternoon") inferredPartOfDayTime = "14:00";
        else if (part === "evening") inferredPartOfDayTime = "18:00";
        else if (part === "night") inferredPartOfDayTime = "21:00";
        return true;
      }
    );
  }

  if (!recurrence) {
    consume(
      "recurrence",
      new RegExp(
        `(?:^|\\s)${EVERY_PAT}\\s+(${NUM_PAT})\\s+(?:weeks?|wks?)\\s+(?:on\\s+)?(${DOW_PAT})s?(?=$|[\\s,.;!?])`,
        "i"
      ),
      (m) => {
        const n = parseIntervalToken(m[1]);
        const dow = WEEKDAY_MAP[m[2].toLowerCase()];
        if (!n || dow === undefined) return false;
        recurrence = { frequency: "weekly", interval: n, weekday: dow };
        return true;
      }
    );
  }

  if (!recurrence) {
    consume(
      "recurrence",
      new RegExp(
        `(?:^|\\s)${EVERY_PAT}\\s+week\\s+on\\s+(${DOW_PAT})s?(?=$|[\\s,.;!?])`,
        "i"
      ),
      (m) => {
        const dow = WEEKDAY_MAP[m[1].toLowerCase()];
        if (dow === undefined) return false;
        recurrence = { frequency: "weekly", interval: 1, weekday: dow };
        return true;
      }
    );
  }

  if (!recurrence) {
    consume(
      "recurrence",
      new RegExp(
        `(?:^|\\s)${EVERY_PAT}\\s+(${NUM_PAT})\\s+(${DOW_PAT})s?(?=$|[\\s,.;!?])`,
        "i"
      ),
      (m) => {
        const n = parseIntervalToken(m[1]);
        const dow = WEEKDAY_MAP[m[2].toLowerCase()];
        if (!n || dow === undefined) return false;
        recurrence = { frequency: "weekly", interval: n, weekday: dow };
        return true;
      }
    );
  }

  if (!recurrence) {
    consume(
      "recurrence",
      new RegExp(
        `(?:^|\\s)${EVERY_PAT}\\s+(${NUM_PAT})\\s+(${UNIT_PAT})(?=$|[\\s,.;!?])`,
        "i"
      ),
      (m) => {
        const n = parseIntervalToken(m[1]);
        if (!n) return false;
        const unit = m[2].toLowerCase();
        if (unit.startsWith("day") || unit === "daily") {
          recurrence = { frequency: "daily", interval: n };
        } else if (unit.startsWith("wk") || unit.startsWith("week")) {
          recurrence = { frequency: "weekly", interval: n };
        } else if (unit.startsWith("mo")) {
          recurrence = { frequency: "monthly", interval: n };
        } else if (unit.startsWith("y")) {
          recurrence = { frequency: "yearly", interval: n };
        }
        return Boolean(recurrence);
      }
    );
  }

  if (!recurrence) {
    consume(
      "recurrence",
      new RegExp(
        `(?:^|\\s)${EVERY_PAT}\\s+(?:(?:single\\s+)?(day|daily|week|weekly|month|monthly|year|yearly)|(${DOW_PAT})s?)(?=$|[\\s,.;!?])`,
        "i"
      ),
      (m) => {
        if (m[1]) {
          const unit = m[1].toLowerCase();
          if (unit === "day" || unit === "daily") recurrence = { frequency: "daily", interval: 1 };
          else if (unit === "week" || unit === "weekly") recurrence = { frequency: "weekly", interval: 1 };
          else if (unit === "month" || unit === "monthly") recurrence = { frequency: "monthly", interval: 1 };
          else if (unit === "year" || unit === "yearly") recurrence = { frequency: "yearly", interval: 1 };
          return Boolean(recurrence);
        }
        if (m[2]) {
          const dow = WEEKDAY_MAP[m[2].toLowerCase()];
          if (dow !== undefined) {
            recurrence = { frequency: "weekly", interval: 1, weekday: dow };
            return true;
          }
        }
        return false;
      }
    );
  }

  if (!recurrence) {
    consume(
      "recurrence",
      new RegExp(`(?:^|\\s)on\\s+(${DOW_PAT})s(?=$|[\\s,.;!?])`, "i"),
      (m) => {
        const dow = WEEKDAY_MAP[m[1].toLowerCase()];
        if (dow === undefined) return false;
        recurrence = { frequency: "weekly", interval: 1, weekday: dow };
        return true;
      }
    );
  }

  if (!recurrence) {
    consume(
      "recurrence",
      /(?:^|\s)(everyday|evday|daily|weekdays|weekly|biweekly|fortnightly|monthly|bimonthly|quarterly|yearly|annually)(?=$|[\s,.;!?])/i,
      (m) => {
        const word = m[1].toLowerCase();
        if (word === "everyday" || word === "evday" || word === "daily") {
          recurrence = { frequency: "daily", interval: 1 };
        } else if (word === "weekdays") recurrence = { frequency: "weekdays", interval: 1 };
        else if (word === "weekly") recurrence = { frequency: "weekly", interval: 1 };
        else if (word === "biweekly" || word === "fortnightly") {
          recurrence = { frequency: "weekly", interval: 2 };
        } else if (word === "monthly") recurrence = { frequency: "monthly", interval: 1 };
        else if (word === "bimonthly") recurrence = { frequency: "monthly", interval: 2 };
        else if (word === "quarterly") recurrence = { frequency: "monthly", interval: 3 };
        else recurrence = { frequency: "yearly", interval: 1 };
        return true;
      }
    );
  }

  // 5. Explicit YYYY-MM-DD
  consume("dueDate", /(?:^|\s)(\d{4}-\d{2}-\d{2})(?=$|[\s,.;!?])/, (m) => {
    const iso = normalizePlainDateIso(m[1]);
    if (!iso) return false;
    dueDate = iso;
    return true;
  });

  // 6. Relative date keywords
  if (!dueDate && todayIso) {
    consume("dueDate", /(?:^|\s)(today|tod)(?=$|[\s,.;!?])/i, () => {
      dueDate = todayIso;
      return true;
    });
  }
  if (!dueDate && todayIso) {
    consume("dueDate", /(?:^|\s)tonight(?=$|[\s,.;!?])/i, () => {
      dueDate = todayIso;
      if (!inferredPartOfDayTime) inferredPartOfDayTime = "20:00";
      return true;
    });
  }
  if (!dueDate && todayIso) {
    consume(
      "dueDate",
      /(?:^|\s)(?:day\s+after\s+tomorrow|overmorrow)(?=$|[\s,.;!?])/i,
      () => {
        dueDate = addDaysIso(todayIso, 2);
        return true;
      }
    );
  }
  if (!dueDate && todayIso) {
    consume("dueDate", /(?:^|\s)(tomorrow|tmrw|tmr|tom)(?=$|[\s,.;!?])/i, () => {
      dueDate = addDaysIso(todayIso, 1);
      return true;
    });
  }
  if (!dueDate && todayIso) {
    consume(
      "dueDate",
      /(?:^|\s)(?:this\s+weekend|weekend)(?=$|[\s,.;!?])/i,
      () => {
        dueDate = getNextWeekendIso(todayIso);
        return true;
      }
    );
  }
  if (!dueDate && todayIso) {
    consume("dueDate", /(?:^|\s)next\s+week(?=$|[\s,.;!?])/i, () => {
      dueDate = getNextWeekMondayIso(todayIso);
      return true;
    });
  }
  if (!dueDate && todayIso) {
    consume("dueDate", /(?:^|\s)next\s+month(?=$|[\s,.;!?])/i, () => {
      dueDate = addMonthsIso(todayIso, 1);
      return true;
    });
  }
  if (!dueDate && todayIso) {
    consume(
      "dueDate",
      /(?:^|\s)in\s+(\d+)\s+(days?|weeks?|wks?|months?|mos?)(?=$|[\s,.;!?])/i,
      (m) => {
        const n = Math.max(0, Math.min(3650, Number(m[1]) || 0));
        const unit = m[2].toLowerCase();
        if (unit.startsWith("w")) {
          dueDate = addDaysIso(todayIso, n * 7);
        } else if (unit.startsWith("m")) {
          dueDate = addMonthsIso(todayIso, Math.min(120, n));
        } else {
          dueDate = addDaysIso(todayIso, n);
        }
        return true;
      }
    );
  }
  if (!dueDate && todayIso) {
    consume(
      "dueDate",
      /(?:^|\s)(?:(?:next|this)\s+)?(mon(?:day)?|tue(?:s|sday)?|wed(?:nesday)?|thu(?:r|rs|rsday)?|fri(?:day)?|sat(?:urday)?|sun(?:day)?)(?=$|[\s,.;!?])/i,
      (m) => {
        const dow = WEEKDAY_MAP[m[1].toLowerCase()];
        if (dow === undefined) return false;
        dueDate = nextOccurrenceOfWeekday(todayIso, dow);
        return true;
      }
    );
  }
  if (!dueDate && todayIso) {
    const todayParts = parsePlainDate(todayIso);
    if (todayParts) {
      consume(
        "dueDate",
        /(?:^|\s)(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t|tember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\s+(\d{1,2})(?:st|nd|rd|th)?(?=$|[\s,.;!?])/i,
        (m) => {
          const month = MONTH_MAP[m[1].toLowerCase()];
          const day = Number(m[2]);
          if (!month || day < 1 || day > 31) return false;
          let year = todayParts.year;
          if (day > daysInMonth(year, month)) return false;
          let candidate = formatPlainDate({ year, month, day });
          if (candidate < todayIso) {
            year += 1;
            if (day <= daysInMonth(year, month)) {
              candidate = formatPlainDate({ year, month, day });
            }
          }
          dueDate = candidate;
          return true;
        }
      );
    }
  }
  if (!dueDate && todayIso) {
    const todayParts = parsePlainDate(todayIso);
    if (todayParts) {
      consume(
        "dueDate",
        /(?:^|\s)(\d{1,2})(?:st|nd|rd|th)?\s+(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t|tember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)(?=$|[\s,.;!?])/i,
        (m) => {
          const day = Number(m[1]);
          const month = MONTH_MAP[m[2].toLowerCase()];
          if (!month || day < 1 || day > 31) return false;
          let year = todayParts.year;
          if (day > daysInMonth(year, month)) return false;
          let candidate = formatPlainDate({ year, month, day });
          if (candidate < todayIso) {
            year += 1;
            if (day <= daysInMonth(year, month)) {
              candidate = formatPlainDate({ year, month, day });
            }
          }
          dueDate = candidate;
          return true;
        }
      );
    }
  }

  // 7. Wall-clock time ranges ("9-10a", "9a-10a", "9a-10", "11-1p", "09:00-10:30", "from 8a to 10p")
  //    and single times ("9a", "9:30p", "at 3pm", "at 9", "14:30", "noon", "midnight")
  let endTime: string | undefined;
  const AMPM_PAT = "(?:a\\.?m\\.?|p\\.?m\\.?|a|p)";

  const normalizeAmpm = (rawAmpm: string | undefined): "am" | "pm" | undefined => {
    if (!rawAmpm) return undefined;
    const lower = rawAmpm.toLowerCase();
    if (lower.startsWith("a")) return "am";
    if (lower.startsWith("p")) return "pm";
    return undefined;
  };

  const to24h = (
    hourRaw: string,
    minRaw: string | undefined,
    ampmRaw: string | undefined
  ): string | null => {
    let hour = Number(hourRaw);
    const minute = minRaw ? Number(minRaw) : 0;
    if (!Number.isInteger(hour) || !Number.isInteger(minute)) return null;
    if (minute < 0 || minute > 59) return null;
    const ampm = normalizeAmpm(ampmRaw);
    if (ampm) {
      if (hour < 1 || hour > 12) return null;
      if (ampm === "pm" && hour < 12) hour += 12;
      if (ampm === "am" && hour === 12) hour = 0;
      return `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`;
    }
    return normalizeDueTime(`${hour}:${String(minute).padStart(2, "0")}`) ?? null;
  };

  // 7a. Time range with AM/PM/a/p on end or both ends (e.g. "9-10a", "9-10am", "11-1p", "7:30a-9:15a", "from 8a to 10p")
  consume(
    "dueTime",
    new RegExp(
      `(?:^|\\s)(?:from\\s+|at\\s+)?(\\d{1,2})(?::(\\d{2}))?\\s*(${AMPM_PAT})?\\s*(?:-|–|—|\\bto\\b)\\s*(\\d{1,2})(?::(\\d{2}))?\\s*(${AMPM_PAT})(?=$|[\\s,.;!?])`,
      "i"
    ),
    (m) => {
      const endAmpm = normalizeAmpm(m[6]);
      let startAmpm = normalizeAmpm(m[3]);
      const startHour = Number(m[1]);
      const endHour = Number(m[4]);
      if (!startAmpm && endAmpm) {
        // Smart cross-meridiem inference: e.g. "11-1p" -> 11am to 1pm
        if (endAmpm === "pm" && startHour < 12 && startHour > endHour) {
          startAmpm = "am";
        } else {
          startAmpm = endAmpm;
        }
      }
      const start = to24h(m[1], m[2], startAmpm);
      const end = to24h(m[4], m[5], endAmpm);
      if (!start || !end) return false;
      dueTime = start;
      endTime = end;
      return true;
    }
  );

  // 7b. Time range with AM/PM/a/p on start only (e.g. "9a-10", "9:30am-11", "11a-1")
  if (!dueTime) {
    consume(
      "dueTime",
      new RegExp(
        `(?:^|\\s)(?:from\\s+|at\\s+)?(\\d{1,2})(?::(\\d{2}))?\\s*(${AMPM_PAT})\\s*(?:-|–|—|\\bto\\b)\\s*(\\d{1,2})(?::(\\d{2}))?(?=$|[\\s,.;!?])`,
        "i"
      ),
      (m) => {
        const startAmpm = normalizeAmpm(m[3]);
        const startHour = Number(m[1]);
        const endHour = Number(m[4]);
        let endAmpm = startAmpm;
        // Smart cross-meridiem inference: e.g. "11a-1" -> 11am to 1pm
        if (startAmpm === "am" && startHour < 12 && endHour < startHour) {
          endAmpm = "pm";
        }
        const start = to24h(m[1], m[2], startAmpm);
        const end = to24h(m[4], m[5], endHour > 12 ? undefined : endAmpm);
        if (!start || !end) return false;
        dueTime = start;
        endTime = end;
        return true;
      }
    );
  }

  // 7c. 24-hour time range with explicit minutes on at least one side (e.g. "09:00-10:00", "14:30-16", "from 14:00 to 16:30")
  if (!dueTime) {
    consume(
      "dueTime",
      /(?:^|\s)(?:from\s+|at\s+)?(\d{1,2}):(\d{2})\s*(?:-|–|—|\bto\b)\s*(\d{1,2})(?::(\d{2}))?(?=$|[\s,.;!?])/i,
      (m) => {
        const start = to24h(m[1], m[2], undefined);
        const end = to24h(m[3], m[4], undefined);
        if (!start || !end) return false;
        dueTime = start;
        endTime = end;
        return true;
      }
    );
  }

  // 7d. Single wall-clock time with AM/PM/a/p: "9a", "9p", "9:30a", "at 3pm", "9 a.m."
  if (!dueTime) {
    consume(
      "dueTime",
      new RegExp(
        `(?:^|\\s)(?:at\\s+)?(\\d{1,2})(?::(\\d{2}))?\\s*(${AMPM_PAT})(?=$|[\\s,.;!?])`,
        "i"
      ),
      (m) => {
        const parsed = to24h(m[1], m[2], m[3]);
        if (!parsed) return false;
        dueTime = parsed;
        return true;
      }
    );
  }

  // 7e. Single 24-hour time with minutes ("at 14:30", "14:30", "09:00")
  if (!dueTime) {
    consume(
      "dueTime",
      /(?:^|\s)(?:at\s+)?([01]?\d|2[0-3]):([0-5]\d)(?=$|[\s,.;!?])/i,
      (m) => {
        const norm = normalizeDueTime(`${m[1]}:${m[2]}`);
        if (!norm) return false;
        dueTime = norm;
        return true;
      }
    );
  }

  // 7f. Single hour with explicit "at" ("at 9", "at 14")
  if (!dueTime) {
    consume(
      "dueTime",
      /(?:^|\s)at\s+([01]?\d|2[0-3])(?=$|[\s,.;!?])/i,
      (m) => {
        const norm = normalizeDueTime(`${m[1]}:00`);
        if (!norm) return false;
        dueTime = norm;
        return true;
      }
    );
  }

  // 7g. Named times ("noon", "at noon", "midnight", "at midnight")
  if (!dueTime) {
    consume(
      "dueTime",
      /(?:^|\s)(?:at\s+)?(noon|midnight)(?=$|[\s,.;!?])/i,
      (m) => {
        dueTime = m[1].toLowerCase() === "noon" ? "12:00" : "00:00";
        return true;
      }
    );
  }

  // Apply inferred time from "every morning" / "tonight" if no explicit wall-clock time was specified
  if (!dueTime && inferredPartOfDayTime) {
    dueTime = inferredPartOfDayTime;
  }

  // Default date when recurrence or time is given without an explicit date
  if (!dueDate && recurrence && todayIso) {
    dueDate = getDefaultDueDateForRecurrence(recurrence, todayIso) || todayIso;
    dueDateInferred = true;
  } else if (!dueDate && dueTime && todayIso) {
    dueDate = todayIso;
    dueDateInferred = true;
  }

  tokens.sort((a, b) => a.start - b.start);

  const titleParts: string[] = [];
  let cursor = 0;
  for (const token of tokens) {
    if (token.start > cursor) {
      titleParts.push(raw.slice(cursor, token.start));
    }
    cursor = Math.max(cursor, token.end);
  }
  if (cursor < raw.length) {
    titleParts.push(raw.slice(cursor));
  }
  const cleanedTitle = titleParts.join(" ").replace(/\s+/g, " ").trim();

  return {
    cleanedTitle,
    tokens,
    ...(priority ? { priority } : {}),
    ...(dueDate ? { dueDate } : {}),
    ...(dueDateInferred ? { dueDateInferred: true } : {}),
    ...(dueTime ? { dueTime } : {}),
    ...(endTime ? { endTime } : {}),
    ...(recurrence ? { recurrence } : {}),
    labels,
    ...(projectId !== undefined ? { projectId } : {}),
    ...(matchedProjectName ? { matchedProjectName } : {}),
    ...(sectionId !== undefined ? { sectionId } : {}),
    ...(matchedSectionName ? { matchedSectionName } : {}),
  };
}

/** Builds root projects and a parentId -> children map in order. */
export function buildProjectTree(projects: TodoProject[]): {
  roots: TodoProject[];
  childrenByParent: Map<string, TodoProject[]>;
} {
  const sorted = [...projects].sort(
    (a, b) => a.order - b.order || a.createdAt.localeCompare(b.createdAt)
  );
  const idSet = new Set(sorted.map((p) => p.id));
  const roots: TodoProject[] = [];
  const childrenByParent = new Map<string, TodoProject[]>();

  for (const project of sorted) {
    if (
      project.parentId &&
      idSet.has(project.parentId) &&
      project.parentId !== project.id
    ) {
      const list = childrenByParent.get(project.parentId) ?? [];
      list.push(project);
      childrenByParent.set(project.parentId, list);
    } else {
      roots.push(project);
    }
  }

  return { roots, childrenByParent };
}

/** Flattens projects in depth-first tree order for dropdowns. */
export function flattenProjectTree(
  projects: TodoProject[]
): Array<{ project: TodoProject; depth: number }> {
  const { roots, childrenByParent } = buildProjectTree(projects);
  const out: Array<{ project: TodoProject; depth: number }> = [];
  const visited = new Set<string>();

  const walk = (node: TodoProject, depth: number) => {
    if (visited.has(node.id)) return;
    visited.add(node.id);
    out.push({ project: node, depth });
    for (const child of childrenByParent.get(node.id) ?? []) {
      walk(child, depth + 1);
    }
  };

  for (const root of roots) walk(root, 0);
  return out;
}

/** Returns ancestors from root down to the given project (inclusive). */
export function getProjectAncestors(
  projects: TodoProject[],
  projectId: string
): TodoProject[] {
  const byId = new Map(projects.map((p) => [p.id, p]));
  const chain: TodoProject[] = [];
  const seen = new Set<string>();
  let curr = byId.get(projectId);
  while (curr && !seen.has(curr.id)) {
    chain.unshift(curr);
    seen.add(curr.id);
    curr = curr.parentId ? byId.get(curr.parentId) : undefined;
  }
  return chain;
}

/** Collects a project id and all its descendant project ids. */
export function collectProjectSubtree(
  projects: TodoProject[],
  rootId: string
): Set<string> {
  const result = new Set<string>();
  const childrenMap = new Map<string, string[]>();
  for (const p of projects) {
    if (p.parentId) {
      const list = childrenMap.get(p.parentId) ?? [];
      list.push(p.id);
      childrenMap.set(p.parentId, list);
    }
  }
  const stack = [rootId];
  while (stack.length > 0) {
    const id = stack.pop()!;
    if (result.has(id)) continue;
    result.add(id);
    for (const child of childrenMap.get(id) ?? []) {
      stack.push(child);
    }
  }
  return result;
}

/** Breaks missing or cyclic parentId links in a project list. */
export function repairProjectHierarchy(projects: TodoProject[]): TodoProject[] {
  const cloned = projects.map((p) => ({ ...p }));
  const byId = new Map(cloned.map((p) => [p.id, p]));

  for (const p of cloned) {
    if (!p.parentId) continue;
    if (!byId.has(p.parentId) || p.parentId === p.id) {
      delete p.parentId;
      continue;
    }
    const seen = new Set<string>([p.id]);
    let curr = byId.get(p.parentId);
    while (curr) {
      if (seen.has(curr.id)) {
        delete p.parentId;
        break;
      }
      seen.add(curr.id);
      curr = curr.parentId ? byId.get(curr.parentId) : undefined;
    }
  }

  return cloned;
}

/** Builds root sections and a parentId -> children map in sort order (same container only). */
export function buildSectionTree(sections: TodoSection[]): {
  roots: TodoSection[];
  childrenByParent: Map<string, TodoSection[]>;
} {
  const sorted = [...sections].sort(
    (a, b) => a.order - b.order || a.createdAt.localeCompare(b.createdAt)
  );
  const byId = new Map(sorted.map((s) => [s.id, s]));
  const roots: TodoSection[] = [];
  const childrenByParent = new Map<string, TodoSection[]>();

  for (const section of sorted) {
    const parent =
      section.parentId && section.parentId !== section.id
        ? byId.get(section.parentId)
        : undefined;
    if (parent && parent.projectId === section.projectId) {
      const list = childrenByParent.get(parent.id) ?? [];
      list.push(section);
      childrenByParent.set(parent.id, list);
    } else {
      roots.push(section);
    }
  }

  return { roots, childrenByParent };
}

/** Flattens sections in depth-first tree order for dropdowns and board columns. */
export function flattenSectionTree(
  sections: TodoSection[]
): Array<{ section: TodoSection; depth: number }> {
  const { roots, childrenByParent } = buildSectionTree(sections);
  const out: Array<{ section: TodoSection; depth: number }> = [];
  const visited = new Set<string>();

  const walk = (node: TodoSection, depth: number) => {
    if (visited.has(node.id)) return;
    visited.add(node.id);
    out.push({ section: node, depth });
    for (const child of childrenByParent.get(node.id) ?? []) {
      walk(child, depth + 1);
    }
  };

  for (const root of roots) walk(root, 0);
  return out;
}

/** Returns ancestors from root section down to `sectionId` (inclusive, same container only). */
export function getSectionAncestors(
  sections: TodoSection[],
  sectionId: string
): TodoSection[] {
  const byId = new Map(sections.map((s) => [s.id, s]));
  const chain: TodoSection[] = [];
  const seen = new Set<string>();
  let curr = byId.get(sectionId);
  const containerId = curr?.projectId;
  while (curr && !seen.has(curr.id)) {
    chain.unshift(curr);
    seen.add(curr.id);
    const parent = curr.parentId ? byId.get(curr.parentId) : undefined;
    curr = parent && parent.projectId === containerId ? parent : undefined;
  }
  return chain;
}

/** Returns a human-readable section path such as `Parent / Child`. */
export function getSectionPathLabel(
  sections: TodoSection[],
  sectionId: string
): string {
  const chain = getSectionAncestors(sections, sectionId);
  return chain.map((s) => s.name.trim() || "Untitled section").join(" / ");
}

/** Collects a section id and all its descendant section ids in the same container. */
export function collectSectionSubtree(
  sections: TodoSection[],
  rootId: string
): Set<string> {
  const byId = new Map(sections.map((s) => [s.id, s]));
  const root = byId.get(rootId);
  const containerId = root?.projectId;
  const result = new Set<string>();
  const childrenMap = new Map<string, string[]>();
  for (const s of sections) {
    if (!s.parentId) continue;
    const parent = byId.get(s.parentId);
    if (!parent || parent.projectId !== s.projectId) continue;
    if (root && s.projectId !== containerId) continue;
    const list = childrenMap.get(s.parentId) ?? [];
    list.push(s.id);
    childrenMap.set(s.parentId, list);
  }
  const stack = [rootId];
  while (stack.length > 0) {
    const id = stack.pop()!;
    if (result.has(id)) continue;
    result.add(id);
    for (const child of childrenMap.get(id) ?? []) {
      stack.push(child);
    }
  }
  return result;
}

/** Breaks missing, cross-project, or cyclic parentId links in a section list. */
export function repairSectionHierarchy(sections: TodoSection[]): TodoSection[] {
  const cloned = sections.map((s) => ({ ...s }));
  const byId = new Map(cloned.map((s) => [s.id, s]));

  for (const s of cloned) {
    if (!s.parentId) continue;
    const directParent = byId.get(s.parentId);
    if (
      !directParent ||
      s.parentId === s.id ||
      directParent.projectId !== s.projectId
    ) {
      delete s.parentId;
      continue;
    }
    const seen = new Set<string>([s.id]);
    let curr: TodoSection | undefined = directParent;
    while (curr) {
      if (seen.has(curr.id) || curr.projectId !== s.projectId) {
        delete s.parentId;
        break;
      }
      seen.add(curr.id);
      curr = curr.parentId ? byId.get(curr.parentId) : undefined;
    }
  }

  return cloned;
}

export function normalizeProject(raw: unknown): TodoProject | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const obj = raw as Record<string, unknown>;
  const id = typeof obj.id === "string" && obj.id.trim() ? obj.id.trim() : "";
  if (!id) return null;

  const color: NotionColor =
    typeof obj.color === "string" &&
    VALID_NOTION_COLORS.has(obj.color as NotionColor)
      ? (obj.color as NotionColor)
      : "blue";

  const project: TodoProject = {
    id,
    name: typeof obj.name === "string" ? obj.name : "",
    color,
    order:
      typeof obj.order === "number" && Number.isFinite(obj.order)
        ? obj.order
        : 0,
    createdAt:
      typeof obj.createdAt === "string" && obj.createdAt
        ? obj.createdAt
        : new Date(0).toISOString(),
  };

  const sanitizedIcon = sanitizeIconValue(obj.icon);
  if (sanitizedIcon) {
    project.icon = sanitizedIcon;
  }
  if (typeof obj.description === "string" && obj.description.trim()) {
    project.description = obj.description;
  }
  if (typeof obj.cover === "string" && resolveCoverBackground(obj.cover)) {
    project.cover = obj.cover.trim();
  }
  if (typeof obj.parentId === "string" && obj.parentId.trim()) {
    project.parentId = obj.parentId.trim();
  }
  if (obj.favorite === true) project.favorite = true;
  if (obj.viewLayout === "board" || obj.viewLayout === "list") {
    project.viewLayout = obj.viewLayout;
  }
  if (typeof obj.trashedAt === "string" && obj.trashedAt) {
    project.trashedAt = obj.trashedAt;
  }
  if (Array.isArray(obj.tags)) {
    const normalizedTags = Array.from(
      new Set(
        obj.tags
          .filter((t): t is string => typeof t === "string")
          .map((t) => normalizeLabelName(t))
          .filter(Boolean)
      )
    );
    if (normalizedTags.length > 0) project.tags = normalizedTags;
  }

  return project;
}

export function normalizeSection(raw: unknown): TodoSection | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const obj = raw as Record<string, unknown>;
  const id = typeof obj.id === "string" && obj.id.trim() ? obj.id.trim() : "";
  if (!id) return null;

  let projectId: string | null;
  if (obj.projectId === null) {
    projectId = null;
  } else if (typeof obj.projectId === "string" && obj.projectId.trim()) {
    projectId = obj.projectId.trim();
  } else {
    return null;
  }

  const section: TodoSection = {
    id,
    projectId,
    name: typeof obj.name === "string" ? obj.name : "",
    order:
      typeof obj.order === "number" && Number.isFinite(obj.order)
        ? obj.order
        : 0,
    createdAt:
      typeof obj.createdAt === "string" && obj.createdAt
        ? obj.createdAt
        : new Date(0).toISOString(),
  };

  if (
    typeof obj.parentId === "string" &&
    obj.parentId.trim() &&
    obj.parentId.trim() !== id
  ) {
    section.parentId = obj.parentId.trim();
  }
  if (obj.collapsed === true) section.collapsed = true;
  if (Array.isArray(obj.tags)) {
    const normalizedTags = Array.from(
      new Set(
        obj.tags
          .filter((t): t is string => typeof t === "string")
          .map((t) => normalizeLabelName(t))
          .filter(Boolean)
      )
    );
    if (normalizedTags.length > 0) section.tags = normalizedTags;
  }
  return section;
}

export function normalizeLabel(raw: unknown): TodoLabel | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const obj = raw as Record<string, unknown>;
  const name =
    typeof obj.name === "string" ? normalizeLabelName(obj.name) : "";
  if (!name) return null;

  const color: NotionColor =
    typeof obj.color === "string" &&
    VALID_NOTION_COLORS.has(obj.color as NotionColor)
      ? (obj.color as NotionColor)
      : "gray";

  const label: TodoLabel = {
    id: typeof obj.id === "string" && obj.id.trim() ? obj.id.trim() : createId(),
    name,
    color,
  };
  if (obj.favorite === true) label.favorite = true;
  return label;
}

export function normalizeRecurrence(raw: unknown): TodoRecurrence | undefined {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return undefined;
  const obj = raw as Record<string, unknown>;
  const freq = obj.frequency;
  if (
    freq !== "daily" &&
    freq !== "weekdays" &&
    freq !== "weekly" &&
    freq !== "monthly" &&
    freq !== "yearly"
  ) {
    return undefined;
  }
  const interval =
    typeof obj.interval === "number" && Number.isFinite(obj.interval)
      ? Math.max(1, Math.min(365, Math.floor(obj.interval)))
      : 1;
  const rec: TodoRecurrence = { frequency: freq, interval };
  if (
    typeof obj.weekday === "number" &&
    Number.isInteger(obj.weekday) &&
    obj.weekday >= 0 &&
    obj.weekday <= 6
  ) {
    rec.weekday = obj.weekday;
  }
  return rec;
}

function normalizeComment(raw: unknown): TodoComment | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const obj = raw as Record<string, unknown>;
  const text = typeof obj.text === "string" ? obj.text.trim() : "";
  if (!text) return null;
  return {
    id: typeof obj.id === "string" && obj.id.trim() ? obj.id.trim() : createId(),
    text,
    createdAt:
      typeof obj.createdAt === "string" && obj.createdAt
        ? obj.createdAt
        : new Date(0).toISOString(),
  };
}

export function normalizeTask(raw: unknown): TodoTask | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const obj = raw as Record<string, unknown>;
  const id = typeof obj.id === "string" && obj.id.trim() ? obj.id.trim() : "";
  if (!id) return null;

  const priority: TodoPriority =
    obj.priority === 1 ||
    obj.priority === 2 ||
    obj.priority === 3 ||
    obj.priority === 4
      ? obj.priority
      : 4;

  const projectId =
    typeof obj.projectId === "string" && obj.projectId.trim()
      ? obj.projectId.trim()
      : null;

  const labels = Array.isArray(obj.labels)
    ? Array.from(
        new Set(
          obj.labels
            .filter((l): l is string => typeof l === "string")
            .map(normalizeLabelName)
            .filter(Boolean)
        )
      )
    : [];

  const comments = Array.isArray(obj.comments)
    ? obj.comments
        .map(normalizeComment)
        .filter((c): c is TodoComment => c !== null)
    : undefined;

  const dueDate = normalizePlainDateIso(obj.dueDate);
  const dueTime = dueDate ? normalizeDueTime(obj.dueTime) : undefined;
  const dueEndTime = dueTime ? normalizeDueTime(obj.dueEndTime) : undefined;
  const recurrence = normalizeRecurrence(obj.recurrence);

  const createdAt =
    typeof obj.createdAt === "string" && obj.createdAt
      ? obj.createdAt
      : new Date(0).toISOString();

  const task: TodoTask = {
    id,
    title: typeof obj.title === "string" ? obj.title : "",
    projectId,
    priority,
    labels,
    completed: Boolean(obj.completed),
    order:
      typeof obj.order === "number" && Number.isFinite(obj.order)
        ? obj.order
        : 0,
    createdAt,
    updatedAt:
      typeof obj.updatedAt === "string" && obj.updatedAt
        ? obj.updatedAt
        : createdAt,
  };

  if (typeof obj.description === "string" && obj.description.trim()) {
    task.description = obj.description;
  }
  if (typeof obj.sectionId === "string" && obj.sectionId.trim()) {
    task.sectionId = obj.sectionId.trim();
  }
  if (typeof obj.parentId === "string" && obj.parentId.trim() && obj.parentId !== id) {
    task.parentId = obj.parentId.trim();
  }
  if (dueDate) task.dueDate = dueDate;
  if (dueTime) task.dueTime = dueTime;
  if (dueEndTime) task.dueEndTime = dueEndTime;
  if (recurrence) task.recurrence = recurrence;
  if (task.completed && typeof obj.completedAt === "string" && obj.completedAt) {
    task.completedAt = obj.completedAt;
  }
  const lastCompletedDate = normalizePlainDateIso(obj.lastCompletedDate);
  if (lastCompletedDate) {
    task.lastCompletedDate = lastCompletedDate;
  }
  if (comments && comments.length > 0) task.comments = comments;

  return task;
}

export function normalizeCompletionLog(raw: unknown): TodoCompletionLog | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const obj = raw as Record<string, unknown>;
  const id = typeof obj.id === "string" && obj.id.trim() ? obj.id.trim() : "";
  const taskId =
    typeof obj.taskId === "string" && obj.taskId.trim()
      ? obj.taskId.trim()
      : "";
  const title = typeof obj.title === "string" ? obj.title : "";
  const completedAt =
    typeof obj.completedAt === "string" && obj.completedAt
      ? obj.completedAt
      : "";
  if (!id || !taskId || !completedAt) return null;

  const entry: TodoCompletionLog = {
    id,
    taskId,
    title,
    projectId:
      typeof obj.projectId === "string" && obj.projectId.trim()
        ? obj.projectId.trim()
        : null,
    completedAt,
  };

  const prevDue = normalizePlainDateIso(obj.previousDueDate);
  if (prevDue) entry.previousDueDate = prevDue;

  return entry;
}

export function normalizeSlot(raw: unknown): TodoSlot | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const obj = raw as Record<string, unknown>;
  const id = typeof obj.id === "string" && obj.id.trim() ? obj.id.trim() : "";
  const date = normalizePlainDateIso(obj.date);
  if (!id || !date) return null;

  const createdAt =
    typeof obj.createdAt === "string" && obj.createdAt
      ? obj.createdAt
      : new Date(0).toISOString();

  const slot: TodoSlot = {
    id,
    name: typeof obj.name === "string" ? obj.name : "",
    date,
    order:
      typeof obj.order === "number" && Number.isFinite(obj.order)
        ? obj.order
        : 0,
    createdAt,
    updatedAt:
      typeof obj.updatedAt === "string" && obj.updatedAt
        ? obj.updatedAt
        : createdAt,
  };

  const startTime = normalizeDueTime(obj.startTime);
  const endTime = normalizeDueTime(obj.endTime);
  if (startTime) slot.startTime = startTime;
  if (endTime) slot.endTime = endTime;

  const recurrence = normalizeRecurrence(obj.recurrence);
  if (recurrence) slot.recurrence = recurrence;

  const collectedIds = new Set<string>();
  if (Array.isArray(obj.taskIds)) {
    for (const rawId of obj.taskIds) {
      if (typeof rawId === "string" && rawId.trim()) {
        collectedIds.add(rawId.trim());
      }
    }
  }
  // Backward-compatible migration from earlier `tasksByDate` map
  if (
    obj.tasksByDate &&
    typeof obj.tasksByDate === "object" &&
    !Array.isArray(obj.tasksByDate)
  ) {
    for (const rawIds of Object.values(
      obj.tasksByDate as Record<string, unknown>
    )) {
      if (!Array.isArray(rawIds)) continue;
      for (const rawId of rawIds) {
        if (typeof rawId === "string" && rawId.trim()) {
          collectedIds.add(rawId.trim());
        }
      }
    }
  }
  if (collectedIds.size > 0) {
    slot.taskIds = Array.from(collectedIds);
  }

  return slot;
}

/** Returns true if a one-off or recurring TodoSlot occurs on the given YYYY-MM-DD date. */
export function doesSlotOccurOnDate(slot: TodoSlot, iso: string): boolean {
  if (!iso) return false;
  if (!slot.recurrence) {
    return slot.date === iso;
  }
  if (iso < slot.date) return false;

  const startParts = parsePlainDate(slot.date);
  const targetParts = parsePlainDate(iso);
  if (!startParts || !targetParts) return false;

  const interval = Math.max(1, Math.floor(slot.recurrence.interval) || 1);
  const startEpoch = plainDateToEpochDay(startParts);
  const targetEpoch = plainDateToEpochDay(targetParts);
  const dayDiff = targetEpoch - startEpoch;
  if (dayDiff < 0) return false;

  switch (slot.recurrence.frequency) {
    case "daily":
      return dayDiff % interval === 0;
    case "weekdays": {
      const dow = dayOfWeek(targetParts);
      return dow >= 1 && dow <= 5;
    }
    case "weekly": {
      if (slot.recurrence.weekday !== undefined) {
        const targetDow = dayOfWeek(targetParts);
        if (targetDow !== slot.recurrence.weekday) return false;
        const startDow = dayOfWeek(startParts);
        const offsetToFirst = (slot.recurrence.weekday - startDow + 7) % 7;
        const firstMatchingEpoch = startEpoch + offsetToFirst;
        if (targetEpoch < firstMatchingEpoch) return false;
        const weeksDiff = Math.floor((targetEpoch - firstMatchingEpoch) / 7);
        return weeksDiff % interval === 0;
      }
      return dayDiff % (7 * interval) === 0;
    }
    case "monthly": {
      const monthsDiff =
        (targetParts.year - startParts.year) * 12 +
        (targetParts.month - startParts.month);
      if (monthsDiff < 0 || monthsDiff % interval !== 0) return false;
      const expectedDay = Math.min(
        startParts.day,
        daysInMonth(targetParts.year, targetParts.month)
      );
      return targetParts.day === expectedDay;
    }
    case "yearly": {
      const yearsDiff = targetParts.year - startParts.year;
      if (yearsDiff < 0 || yearsDiff % interval !== 0) return false;
      if (targetParts.month !== startParts.month) return false;
      const expectedDay = Math.min(
        startParts.day,
        daysInMonth(targetParts.year, targetParts.month)
      );
      return targetParts.day === expectedDay;
    }
  }
}

/** Formats a slot's start/end time window (e.g. `07:00 – 09:00`). */
export function formatSlotTimeRange(
  startTime?: string,
  endTime?: string
): string {
  if (startTime && endTime) return `${startTime} – ${endTime}`;
  if (startTime) return startTime;
  if (endTime) return endTime;
  return "";
}

/** Returns ordered task IDs assigned to a slot. */
export function getSlotTaskIds(slot: TodoSlot): string[] {
  return slot.taskIds ?? [];
}

/** Returns true if a slot has at least one open top-level task that is overdue relative to `todayIso`. */
export function isSlotOverdue(
  slot: TodoSlot,
  taskById: ReadonlyMap<string, TodoTask>,
  todayIso?: string | null
): boolean {
  if (!todayIso) return false;
  for (const id of slot.taskIds ?? []) {
    const task = taskById.get(id);
    if (!task || task.parentId || task.completed || !task.dueDate) continue;
    if (isOverdue(task.dueDate, todayIso)) {
      return true;
    }
  }
  return false;
}

function isSlotVisibleOnOccurrenceDate(
  slot: TodoSlot,
  iso: string,
  taskById: ReadonlyMap<string, TodoTask>,
  todayIso?: string | null,
  nowTimeHm?: string | null
): boolean {
  // Slots never render on past dates (yesterday or earlier)
  if (todayIso && iso < todayIso) return false;
  // Slots with overdue tasks render in the Overdue section instead of on calendar days
  if (todayIso && isSlotOverdue(slot, taskById, todayIso)) return false;
  if (!doesSlotOccurOnDate(slot, iso)) return false;
  if (!slot.recurrence) return true;

  const taskIds = slot.taskIds ?? [];
  let earliestDueDate: string | null = null;
  for (const id of taskIds) {
    const task = taskById.get(id);
    if (!task || task.parentId || task.completed) continue;
    if (!task.dueDate) continue;
    if (earliestDueDate === null || task.dueDate < earliestDueDate) {
      earliestDueDate = task.dueDate;
    }
  }

  // Check if today's occurrence window has already passed relative to current local time
  if (todayIso && iso === todayIso) {
    const cutoffTime = slot.endTime ?? slot.startTime;
    const isOvernight = Boolean(
      slot.startTime && slot.endTime && slot.endTime < slot.startTime
    );
    const hasPassed =
      Boolean(nowTimeHm) &&
      Boolean(cutoffTime) &&
      !isOvernight &&
      nowTimeHm! >= cutoffTime!;

    if (hasPassed) {
      const nextOccurrence = computeNextRecurrenceDate(iso, slot.recurrence, iso);
      if (earliestDueDate === null || earliestDueDate >= nextOccurrence) {
        return false;
      }
      return true;
    }
  }

  if (earliestDueDate === null) return true;
  return earliestDueDate >= iso;
}

/**
 * Computes the single next visible occurrence date (YYYY-MM-DD) for a slot,
 * used when "View only next occurrence" is enabled. Never returns a past date.
 */
export function getSlotNextOccurrenceDate(
  slot: TodoSlot,
  taskById: ReadonlyMap<string, TodoTask>,
  todayIso?: string | null,
  nowTimeHm?: string | null
): string | null {
  if (todayIso && isSlotOverdue(slot, taskById, todayIso)) {
    return null;
  }

  if (!slot.recurrence) {
    if (todayIso && slot.date < todayIso) return null;
    return slot.date;
  }

  if (!todayIso || slot.date > todayIso) {
    return isSlotVisibleOnOccurrenceDate(
      slot,
      slot.date,
      taskById,
      todayIso,
      nowTimeHm
    )
      ? slot.date
      : null;
  }

  if (doesSlotOccurOnDate(slot, todayIso)) {
    if (
      isSlotVisibleOnOccurrenceDate(
        slot,
        todayIso,
        taskById,
        todayIso,
        nowTimeHm
      )
    ) {
      return todayIso;
    }
    const nextAfterToday = computeNextRecurrenceDate(
      todayIso,
      slot.recurrence,
      todayIso
    );
    return isSlotVisibleOnOccurrenceDate(
      slot,
      nextAfterToday,
      taskById,
      todayIso,
      nowTimeHm
    )
      ? nextAfterToday
      : null;
  }

  const nextOccurrence = computeNextRecurrenceDate(
    slot.date,
    slot.recurrence,
    todayIso
  );
  return isSlotVisibleOnOccurrenceDate(
    slot,
    nextOccurrence,
    taskById,
    todayIso,
    nowTimeHm
  )
    ? nextOccurrence
    : null;
}

/**
 * Returns true if a slot should be shown on `iso`.
 * For recurring slots:
 * - If `onlyNextOccurrence` is true, returns true only for the single next visible occurrence date.
 * - If `iso` has already passed (past day, or today and `nowTimeHm >= endTime || startTime`),
 *   hides `iso` so the slot advances to its next occurrence whenever it has no open tasks,
 *   no dated open tasks, or its earliest open task due date is >= the next occurrence.
 * - For upcoming/current occurrences, shows on `iso` when it has no open tasks,
 *   no dated open tasks, or its earliest open task due date is >= `iso`.
 */
export function shouldShowSlotOnDate(
  slot: TodoSlot,
  iso: string,
  taskById: ReadonlyMap<string, TodoTask>,
  todayIso?: string | null,
  nowTimeHm?: string | null,
  onlyNextOccurrence = false
): boolean {
  if (onlyNextOccurrence && slot.recurrence) {
    return (
      getSlotNextOccurrenceDate(slot, taskById, todayIso, nowTimeHm) === iso
    );
  }
  return isSlotVisibleOnOccurrenceDate(
    slot,
    iso,
    taskById,
    todayIso,
    nowTimeHm
  );
}

/** Resolves the tasks inside a slot that should be displayed on a given occurrence date `iso`, sorted by expiry then priority. */
export function getVisibleSlotTasksForDate(
  slot: TodoSlot,
  iso: string,
  taskById: ReadonlyMap<string, TodoTask>,
  showCompleted: boolean
): TodoTask[] {
  const open: TodoTask[] = [];
  const done: TodoTask[] = [];
  for (const id of slot.taskIds ?? []) {
    const task = taskById.get(id);
    if (!task || task.parentId) continue;
    if (task.completed) {
      if (showCompleted) done.push(task);
      continue;
    }
    if (
      task.recurrence &&
      task.lastCompletedDate === iso &&
      task.dueDate &&
      task.dueDate > iso
    ) {
      continue;
    }
    open.push(task);
  }
  const sortedOpen = sortTodoTasks(open, "due");
  if (done.length === 0) return sortedOpen;
  const sortedDone = [...done].sort((a, b) =>
    (b.completedAt ?? b.updatedAt).localeCompare(a.completedAt ?? a.updatedAt)
  );
  return [...sortedOpen, ...sortedDone];
}

/** Sorts slots chronologically by start time (untimed last), then end time, then order, then createdAt. */
export function sortTodoSlots(slots: TodoSlot[]): TodoSlot[] {
  return [...slots].sort((a, b) => {
    const at = a.startTime ?? "99:99";
    const bt = b.startTime ?? "99:99";
    if (at !== bt) return at.localeCompare(bt);
    const ae = a.endTime ?? a.startTime ?? "99:99";
    const be = b.endTime ?? b.startTime ?? "99:99";
    if (ae !== be) return ae.localeCompare(be);
    return a.order - b.order || a.createdAt.localeCompare(b.createdAt);
  });
}

export type DayScheduleEntry =
  | { kind: "slot"; slot: TodoSlot }
  | { kind: "task"; task: TodoTask };

/**
 * Interleaves slots and unslotted tasks chronologically by expiry time (date -> startTime -> endTime),
 * with priority (P1 -> P4) as secondary tie-breaker and completed tasks placed after open items.
 */
export function mergeScheduleEntries(
  slots: TodoSlot[],
  tasks: TodoTask[],
  options?: {
    dateIso?: string;
    taskById?: ReadonlyMap<string, TodoTask>;
    includeDate?: boolean;
  }
): DayScheduleEntry[] {
  const includeDate = options?.includeDate ?? false;
  const dateIso = options?.dateIso ?? "";
  const taskById = options?.taskById;

  const getSlotPriority = (slot: TodoSlot): number => {
    if (!taskById) return 4;
    let best = 4;
    for (const id of slot.taskIds ?? []) {
      const t = taskById.get(id);
      if (!t || t.parentId || t.completed) continue;
      if (
        dateIso &&
        t.recurrence &&
        t.lastCompletedDate === dateIso &&
        t.dueDate &&
        t.dueDate > dateIso
      ) {
        continue;
      }
      if (t.priority < best) best = t.priority;
    }
    return best;
  };

  const getSlotDate = (slot: TodoSlot): string => {
    if (!includeDate) return "";
    if (!taskById) return slot.date || "9999-99-99";
    let earliest: string | null = null;
    for (const id of slot.taskIds ?? []) {
      const t = taskById.get(id);
      if (!t || t.parentId || t.completed || !t.dueDate) continue;
      if (earliest === null || t.dueDate < earliest) earliest = t.dueDate;
    }
    return earliest ?? (slot.date || "9999-99-99");
  };

  interface KeyedEntry {
    entry: DayScheduleEntry;
    completed: number;
    date: string;
    startTime: string;
    endTime: string;
    priority: number;
    order: number;
    createdAt: string;
  }

  const keyed: KeyedEntry[] = [
    ...slots.map((slot) => ({
      entry: { kind: "slot" as const, slot },
      completed: 0,
      date: getSlotDate(slot),
      startTime: slot.startTime ?? "99:99",
      endTime: slot.endTime ?? slot.startTime ?? "99:99",
      priority: getSlotPriority(slot),
      order: slot.order,
      createdAt: slot.createdAt,
    })),
    ...tasks.map((task) => ({
      entry: { kind: "task" as const, task },
      completed: task.completed ? 1 : 0,
      date: includeDate ? (task.dueDate ?? "9999-99-99") : "",
      startTime: task.dueTime ?? "99:99",
      endTime: task.dueEndTime ?? task.dueTime ?? "99:99",
      priority: task.priority,
      order: task.order,
      createdAt: task.createdAt,
    })),
  ];

  keyed.sort((a, b) => {
    if (a.completed !== b.completed) return a.completed - b.completed;
    if (a.completed === 1 && b.completed === 1) {
      // Preserve relative order for completed tasks
      return 0;
    }
    if (includeDate && a.date !== b.date) {
      return a.date.localeCompare(b.date);
    }
    if (a.startTime !== b.startTime) {
      return a.startTime.localeCompare(b.startTime);
    }
    if (a.endTime !== b.endTime) {
      return a.endTime.localeCompare(b.endTime);
    }
    if (a.priority !== b.priority) {
      return a.priority - b.priority;
    }
    return a.order - b.order || a.createdAt.localeCompare(b.createdAt);
  });

  return keyed.map((k) => k.entry);
}

const titleCollator = new Intl.Collator(undefined, {
  numeric: true,
  sensitivity: "base",
});

/** Sorts tasks according to Todoist sort modes. Default ("due") orders by earliest expiry (date, time, endTime) then priority (P1 -> P4). */
export function sortTodoTasks(tasks: TodoTask[], sortBy: TodoSortBy): TodoTask[] {
  const copy = [...tasks];
  copy.sort((a, b) => {
    if (sortBy === "priority") {
      if (a.priority !== b.priority) return a.priority - b.priority;
      const ad = a.dueDate ?? "9999-99-99";
      const bd = b.dueDate ?? "9999-99-99";
      if (ad !== bd) return ad.localeCompare(bd);
      const at = a.dueTime ?? "99:99";
      const bt = b.dueTime ?? "99:99";
      if (at !== bt) return at.localeCompare(bt);
      const ae = a.dueEndTime ?? a.dueTime ?? "99:99";
      const be = b.dueEndTime ?? b.dueTime ?? "99:99";
      if (ae !== be) return ae.localeCompare(be);
      return a.order - b.order;
    }
    if (sortBy === "due") {
      const ad = a.dueDate ?? "9999-99-99";
      const bd = b.dueDate ?? "9999-99-99";
      if (ad !== bd) return ad.localeCompare(bd);
      const at = a.dueTime ?? "99:99";
      const bt = b.dueTime ?? "99:99";
      if (at !== bt) return at.localeCompare(bt);
      const ae = a.dueEndTime ?? a.dueTime ?? "99:99";
      const be = b.dueEndTime ?? b.dueTime ?? "99:99";
      if (ae !== be) return ae.localeCompare(be);
      if (a.priority !== b.priority) return a.priority - b.priority;
      return a.order - b.order || a.createdAt.localeCompare(b.createdAt);
    }
    if (sortBy === "title") {
      return (
        titleCollator.compare(a.title, b.title) || a.order - b.order
      );
    }
    if (sortBy === "created") {
      return b.createdAt.localeCompare(a.createdAt);
    }
    return a.order - b.order || a.createdAt.localeCompare(b.createdAt);
  });
  return copy;
}
