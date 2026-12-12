"use client";

import { useSyncExternalStore } from "react";
import { isSameLogicalPathname } from "./entity-urls";

export const UI_PREFS_STORAGE_KEY = "maa-ui-prefs-v1";

export type UiTodoRange = "day" | "week" | "month";
export type UiTodoLayout = "list" | "board";
export type UiAgentWidgetMode = "closed" | "floating" | "sidebar";
export type SidebarMenuId = "docs" | "finance" | "todos" | "assets";
export type SoundStyle = "tactile" | "melodic";

export interface UiPrefs {
  desktopSidebarOpen?: boolean;
  hiddenSidebarMenus?: SidebarMenuId[];
  docsSectionExpanded?: boolean;
  docsCollapsedIds?: string[];
  docsExpandedDbIds?: string[];
  financeSectionExpanded?: boolean;
  financeCollapsedIds?: string[];
  financeExcludeSubAccountIds?: string[];
  todosSectionExpanded?: boolean;
  todosCollapsedIds?: string[];
  assetsSectionExpanded?: boolean;
  assetsCollapsedIds?: string[];
  todosActiveTab?: UiTodoRange;
  todosLayoutsByTab?: Record<UiTodoRange, UiTodoLayout>;
  todosShowSlots?: boolean;
  todosShowAllSlotOccurrences?: boolean;
  todosExpandedTaskIds?: string[];
  agentActiveSessionId?: string;
  agentActiveAgentId?: string;
  agentWidgetMode?: UiAgentWidgetMode;
  recentRoutes?: string[];
  hiddenDescriptionKeys?: string[];
  soundEnabled?: boolean;
  soundVolume?: number;
  soundStyle?: SoundStyle;
}

const EMPTY_UI_PREFS: UiPrefs = Object.freeze({});

const listeners = new Set<() => void>();
let cachedRaw: string | null | undefined = undefined;
let cachedParsed: UiPrefs = EMPTY_UI_PREFS;

function sanitizeStringArray(raw: unknown): string[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  return Array.from(
    new Set(raw.filter((item): item is string => typeof item === "string" && item.length > 0))
  );
}

function normalizeUiPrefs(raw: unknown): UiPrefs {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return EMPTY_UI_PREFS;
  }
  const obj = raw as Record<string, unknown>;
  const prefs: UiPrefs = {};

  if (typeof obj.desktopSidebarOpen === "boolean") {
    prefs.desktopSidebarOpen = obj.desktopSidebarOpen;
  }
  if (Array.isArray(obj.hiddenSidebarMenus)) {
    const valid = Array.from(
      new Set(
        obj.hiddenSidebarMenus.filter(
          (item): item is SidebarMenuId =>
            item === "docs" ||
            item === "finance" ||
            item === "todos" ||
            item === "assets"
        )
      )
    );
    if (valid.length > 0) prefs.hiddenSidebarMenus = valid;
  }
  if (typeof obj.docsSectionExpanded === "boolean") {
    prefs.docsSectionExpanded = obj.docsSectionExpanded;
  }
  const docsCollapsed = sanitizeStringArray(obj.docsCollapsedIds);
  if (docsCollapsed) prefs.docsCollapsedIds = docsCollapsed;

  const docsExpandedDbs = sanitizeStringArray(obj.docsExpandedDbIds);
  if (docsExpandedDbs) prefs.docsExpandedDbIds = docsExpandedDbs;

  if (typeof obj.financeSectionExpanded === "boolean") {
    prefs.financeSectionExpanded = obj.financeSectionExpanded;
  }
  const finCollapsed = sanitizeStringArray(obj.financeCollapsedIds);
  if (finCollapsed) prefs.financeCollapsedIds = finCollapsed;

  const finExcludeSub = sanitizeStringArray(obj.financeExcludeSubAccountIds);
  if (finExcludeSub && finExcludeSub.length > 0) {
    prefs.financeExcludeSubAccountIds = finExcludeSub;
  }

  if (typeof obj.todosSectionExpanded === "boolean") {
    prefs.todosSectionExpanded = obj.todosSectionExpanded;
  }
  const todosCollapsed = sanitizeStringArray(obj.todosCollapsedIds);
  if (todosCollapsed) prefs.todosCollapsedIds = todosCollapsed;

  if (typeof obj.assetsSectionExpanded === "boolean") {
    prefs.assetsSectionExpanded = obj.assetsSectionExpanded;
  }
  const assetsCollapsed = sanitizeStringArray(obj.assetsCollapsedIds);
  if (assetsCollapsed) prefs.assetsCollapsedIds = assetsCollapsed;

  if (
    obj.todosActiveTab === "day" ||
    obj.todosActiveTab === "week" ||
    obj.todosActiveTab === "month"
  ) {
    prefs.todosActiveTab = obj.todosActiveTab;
  }

  if (
    obj.todosLayoutsByTab &&
    typeof obj.todosLayoutsByTab === "object" &&
    !Array.isArray(obj.todosLayoutsByTab)
  ) {
    const rawLayouts = obj.todosLayoutsByTab as Record<string, unknown>;
    const validLayout = (val: unknown, fallback: UiTodoLayout): UiTodoLayout =>
      val === "list" || val === "board" ? val : fallback;
    prefs.todosLayoutsByTab = {
      day: validLayout(rawLayouts.day, "list"),
      week: validLayout(rawLayouts.week, "board"),
      month: validLayout(rawLayouts.month, "board"),
    };
  }
  if (typeof obj.todosShowSlots === "boolean") {
    prefs.todosShowSlots = obj.todosShowSlots;
  }
  if (typeof obj.todosShowAllSlotOccurrences === "boolean") {
    prefs.todosShowAllSlotOccurrences = obj.todosShowAllSlotOccurrences;
  }
  const todosExpandedTasks = sanitizeStringArray(obj.todosExpandedTaskIds);
  if (todosExpandedTasks && todosExpandedTasks.length > 0) {
    prefs.todosExpandedTaskIds = todosExpandedTasks;
  }

  if (typeof obj.agentActiveSessionId === "string" && obj.agentActiveSessionId) {
    prefs.agentActiveSessionId = obj.agentActiveSessionId;
  }
  if (typeof obj.agentActiveAgentId === "string" && obj.agentActiveAgentId) {
    prefs.agentActiveAgentId = obj.agentActiveAgentId;
  }
  if (
    obj.agentWidgetMode === "closed" ||
    obj.agentWidgetMode === "floating" ||
    obj.agentWidgetMode === "sidebar"
  ) {
    prefs.agentWidgetMode = obj.agentWidgetMode;
  }

  const recent = sanitizeStringArray(obj.recentRoutes);
  if (recent) prefs.recentRoutes = recent.slice(0, 10);

  const hiddenDesc = sanitizeStringArray(obj.hiddenDescriptionKeys);
  if (hiddenDesc && hiddenDesc.length > 0) {
    prefs.hiddenDescriptionKeys = hiddenDesc;
  }

  if (typeof obj.soundEnabled === "boolean") {
    prefs.soundEnabled = obj.soundEnabled;
  }
  if (
    typeof obj.soundVolume === "number" &&
    Number.isFinite(obj.soundVolume)
  ) {
    prefs.soundVolume = Math.max(0, Math.min(1, obj.soundVolume));
  }
  if (obj.soundStyle === "tactile" || obj.soundStyle === "melodic") {
    prefs.soundStyle = obj.soundStyle;
  }

  return prefs;
}

function getClientSnapshot(): UiPrefs {
  if (typeof window === "undefined") return EMPTY_UI_PREFS;
  try {
    const raw = localStorage.getItem(UI_PREFS_STORAGE_KEY);
    if (raw === cachedRaw) {
      return cachedParsed;
    }
    cachedRaw = raw;
    if (!raw) {
      cachedParsed = EMPTY_UI_PREFS;
      return cachedParsed;
    }
    cachedParsed = normalizeUiPrefs(JSON.parse(raw));
    return cachedParsed;
  } catch {
    return EMPTY_UI_PREFS;
  }
}

function getServerSnapshot(): UiPrefs {
  return EMPTY_UI_PREFS;
}

function emitChange() {
  for (const listener of listeners) {
    listener();
  }
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  if (typeof window === "undefined") {
    return () => {
      listeners.delete(listener);
    };
  }

  const handleStorage = (event: StorageEvent) => {
    if (event.key === UI_PREFS_STORAGE_KEY || event.key === null) {
      cachedRaw = undefined;
      listener();
    }
  };
  window.addEventListener("storage", handleStorage);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", handleStorage);
  };
}

/** Subscribes to browser-only UI preferences persisted in `localStorage`. */
export function useUiPrefs(): UiPrefs {
  return useSyncExternalStore(subscribe, getClientSnapshot, getServerSnapshot);
}

/** Reads the current browser-only UI preferences synchronously. */
export function getUiPrefsSnapshot(): UiPrefs {
  return getClientSnapshot();
}

/** Updates browser-only UI preferences in `localStorage` without touching server workspace state. */
export function updateUiPrefs(
  updater: Partial<UiPrefs> | ((prev: UiPrefs) => UiPrefs)
): void {
  if (typeof window === "undefined") return;
  const prev = getClientSnapshot();
  const rawNext =
    typeof updater === "function" ? updater(prev) : { ...prev, ...updater };
  const normalized = normalizeUiPrefs(rawNext);
  const serialized = JSON.stringify(normalized);
  if (serialized === JSON.stringify(prev)) return;

  try {
    localStorage.setItem(UI_PREFS_STORAGE_KEY, serialized);
    cachedRaw = serialized;
    cachedParsed = normalized;
    emitChange();
  } catch {
    // Ignore storage quota or private-browsing errors
  }
}

/** Records a visited route in localStorage for recent-tabs UI state. */
export function recordRecentRoute(pathname: string): void {
  if (!pathname || pathname.startsWith("/data") || pathname.startsWith("/api")) {
    return;
  }
  updateUiPrefs((prev) => {
    const existing = prev.recentRoutes ?? [];
    if (existing[0] === pathname) return prev;
    const next = [
      pathname,
      ...existing.filter((p) => !isSameLogicalPathname(p, pathname)),
    ].slice(0, 10);
    return { ...prev, recentRoutes: next };
  });
}

export type HeaderEntityType = "account" | "project" | "asset-project";

export const OPEN_COVER_PICKER_EVENT = "maa:open-cover-picker";
export const ADD_DESCRIPTION_EVENT = "maa:add-description";

export interface EntityHeaderActionDetail {
  entityType: HeaderEntityType;
  entityId: string;
}

export function dispatchEntityHeaderAction(
  eventName: string,
  entityType: HeaderEntityType,
  entityId: string
): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(
    new CustomEvent<EntityHeaderActionDetail>(eventName, {
      detail: { entityType, entityId },
    })
  );
}

const revealedEmptyDescKeys = new Set<string>();
const revealedDescListeners = new Set<() => void>();
let revealedDescVersion = 0;

function subscribeRevealedDesc(listener: () => void): () => void {
  revealedDescListeners.add(listener);
  return () => {
    revealedDescListeners.delete(listener);
  };
}

function getRevealedDescSnapshot(): number {
  return revealedDescVersion;
}

function descriptionPrefKey(
  entityType: HeaderEntityType,
  entityId: string
): string {
  return `${entityType}:${entityId}`;
}

export function revealEmptyDescription(
  entityType: HeaderEntityType,
  entityId: string,
  revealed: boolean
): void {
  const key = descriptionPrefKey(entityType, entityId);
  const changed = revealed
    ? !revealedEmptyDescKeys.has(key)
    : revealedEmptyDescKeys.has(key);
  if (!changed) return;
  if (revealed) revealedEmptyDescKeys.add(key);
  else revealedEmptyDescKeys.delete(key);
  revealedDescVersion += 1;
  for (const listener of revealedDescListeners) listener();
}

export function setDescriptionHidden(
  entityType: HeaderEntityType,
  entityId: string,
  hidden: boolean
): void {
  const key = descriptionPrefKey(entityType, entityId);
  updateUiPrefs((prev) => {
    const current = prev.hiddenDescriptionKeys ?? [];
    const next = hidden
      ? Array.from(new Set([...current, key]))
      : current.filter((item) => item !== key);
    return { ...prev, hiddenDescriptionKeys: next };
  });
  if (hidden) {
    revealEmptyDescription(entityType, entityId, false);
  }
}

export function useEntityDescriptionVisible(
  entityType: HeaderEntityType,
  entityId: string,
  hasDescription: boolean
): boolean {
  const prefs = useUiPrefs();
  useSyncExternalStore(
    subscribeRevealedDesc,
    getRevealedDescSnapshot,
    () => 0
  );
  const key = descriptionPrefKey(entityType, entityId);
  if (prefs.hiddenDescriptionKeys?.includes(key)) {
    return false;
  }
  return hasDescription || revealedEmptyDescKeys.has(key);
}

export function isTaskSubtasksExpanded(prefs: UiPrefs, taskId: string): boolean {
  return Boolean(prefs.todosExpandedTaskIds?.includes(taskId));
}

export function setTaskSubtasksExpanded(
  taskId: string,
  expanded: boolean
): void {
  updateUiPrefs((prev) => {
    const current = prev.todosExpandedTaskIds ?? [];
    const next = expanded
      ? Array.from(new Set([...current, taskId]))
      : current.filter((id) => id !== taskId);
    return { ...prev, todosExpandedTaskIds: next };
  });
}
