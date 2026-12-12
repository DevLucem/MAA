"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import type { NotionColor } from "./database-types";
import { formatPlainDate, todayPlainDate } from "./database-types";
import type { WorkspaceTodosExport } from "./docs-transfer";
import {
  prepareProjectImport,
  type ProjectExportBundle,
} from "./entity-transfer";
import type { MoveTreeTarget } from "../components/sidebar/useSidebarTreeDrag";
import { createId } from "./docs-utils";
import {
  collectProjectSubtree,
  computeNextRecurrenceDate,
  getDefaultDueDateForRecurrence,
  isOverdue,
  normalizeDueTime,
  normalizeLabelName,
  normalizePlainDateIso,
  normalizeRecurrence,
  repairProjectHierarchy,
  repairSectionHierarchy,
  type TodoComment,
  type TodoLabel,
  type TodoPriority,
  type TodoProject,
  type TodoRecurrence,
  type TodoSection,
  type TodoSlot,
  type TodoTask,
  type TodoViewLayout,
} from "./todos-utils";
import { useTodayIsoDate } from "./use-client-date";
import { playSound } from "./sound-effects";
import { useWorkspaceServer } from "./workspace-server-store";

export interface CreateTaskInput {
  title: string;
  description?: string;
  projectId?: string | null;
  sectionId?: string | null;
  parentId?: string | null;
  priority?: TodoPriority;
  dueDate?: string;
  dueTime?: string;
  dueEndTime?: string;
  recurrence?: TodoRecurrence;
  labels?: string[];
}

export type TaskPatch = Partial<
  Pick<
    TodoTask,
    | "title"
    | "description"
    | "projectId"
    | "sectionId"
    | "parentId"
    | "priority"
    | "dueDate"
    | "dueTime"
    | "dueEndTime"
    | "recurrence"
    | "labels"
    | "order"
  >
>;

export interface CreateProjectInput {
  name: string;
  color?: NotionColor;
  icon?: string;
  description?: string;
  cover?: string;
  parentId?: string;
  favorite?: boolean;
  viewLayout?: TodoViewLayout;
  tags?: string[];
}

export type ProjectPatch = Partial<
  Pick<
    TodoProject,
    | "name"
    | "color"
    | "icon"
    | "description"
    | "cover"
    | "parentId"
    | "favorite"
    | "viewLayout"
    | "order"
    | "tags"
  >
>;

export interface QuickAddRequest {
  defaultProjectId?: string | null;
  defaultSectionId?: string | null;
  defaultDueDate?: string;
  defaultLabels?: string[];
  defaultPriority?: TodoPriority;
}

export type ProjectDialogRequest =
  | { mode: "create"; parentId?: string }
  | { mode: "edit"; project: TodoProject };

export interface CreateSlotInput {
  name: string;
  date: string;
  startTime?: string;
  endTime?: string;
  recurrence?: TodoRecurrence;
}

export type SlotPatch = Partial<
  Pick<TodoSlot, "name" | "date" | "startTime" | "endTime" | "recurrence" | "order">
>;

export type SlotDialogRequest =
  | { mode: "create"; defaultDate?: string }
  | { mode: "edit"; slotId: string };

export interface TodoToast {
  id: string;
  message: string;
  undoLabel?: string;
  onUndo?: () => void;
}

interface TodosContextValue {
  hydrated: boolean;
  hydratedRevision: number;
  projects: TodoProject[];
  trashedProjects: TodoProject[];
  sections: TodoSection[];
  labels: TodoLabel[];
  tasks: TodoTask[];
  activeTasks: TodoTask[];
  slots: TodoSlot[];
  inboxCount: number;
  todayCount: number;
  overdueCount: number;
  countByProject: Map<string, number>;
  getProject: (id: string) => TodoProject | undefined;
  getAnyProject: (id: string) => TodoProject | undefined;
  getTask: (id: string) => TodoTask | undefined;
  createProject: (input: CreateProjectInput) => TodoProject;
  updateProject: (id: string, patch: ProjectPatch) => void;
  moveProject: (projectId: string, target: MoveTreeTarget) => boolean;
  toggleProjectFavorite: (id: string) => void;
  moveProjectToTrash: (id: string) => void;
  restoreProjects: (ids: string[]) => number;
  permanentlyDeleteProjects: (ids: string[]) => {
    projects: number;
    tasks: number;
  };
  createSection: (
    projectId: string | null,
    name: string,
    parentId?: string | null,
    tags?: string[]
  ) => TodoSection;
  updateSection: (
    id: string,
    patch: Partial<
      Pick<TodoSection, "name" | "collapsed" | "order" | "parentId" | "tags">
    >
  ) => void;
  deleteSection: (id: string) => void;
  upsertLabel: (
    name: string,
    color?: NotionColor,
    favorite?: boolean
  ) => TodoLabel | null;
  renameLabel: (oldName: string, newName: string) => void;
  deleteLabel: (name: string) => void;
  createTask: (input: CreateTaskInput) => TodoTask;
  updateTask: (id: string, patch: TaskPatch) => void;
  duplicateTask: (id: string) => TodoTask | null;
  deleteTask: (id: string) => void;
  toggleTaskComplete: (id: string) => void;
  rescheduleTasks: (taskIds: string[], dueDate: string) => void;
  moveTask: (
    taskId: string,
    target: {
      projectId?: string | null;
      sectionId?: string | null;
      parentId?: string | null;
      beforeTaskId?: string | null;
      afterTaskId?: string | null;
    }
  ) => void;
  nestTaskAsSubtask: (taskId: string, parentTaskId: string) => boolean;
  addComment: (taskId: string, text: string) => TodoComment | null;
  deleteComment: (taskId: string, commentId: string) => void;
  createSlot: (input: CreateSlotInput) => TodoSlot;
  updateSlot: (id: string, patch: SlotPatch) => void;
  deleteSlot: (id: string) => void;
  assignTaskToSlot: (
    slotId: string,
    dateIso: string,
    taskId: string,
    options?: { syncDueDate?: boolean }
  ) => void;
  unassignTaskFromSlot: (slotId: string, dateIso: string, taskId: string) => void;
  removeTaskFromDateSlots: (dateIso: string, taskId: string) => void;
  quickAddRequest: QuickAddRequest | null;
  openQuickAdd: (request?: QuickAddRequest) => void;
  closeQuickAdd: () => void;
  slotDialogRequest: SlotDialogRequest | null;
  openSlotDialog: (request?: SlotDialogRequest) => void;
  closeSlotDialog: () => void;
  activeTaskModalId: string | null;
  openTaskModal: (taskId: string) => void;
  closeTaskModal: () => void;
  projectDialogRequest: ProjectDialogRequest | null;
  openProjectDialog: (request: ProjectDialogRequest) => void;
  closeProjectDialog: () => void;
  toast: TodoToast | null;
  dismissToast: () => void;
  getExportSnapshot: () => WorkspaceTodosExport;
  importProject: (bundle: ProjectExportBundle) => {
    rootProject: TodoProject | null;
    projectsCount: number;
    tasksCount: number;
    labelsCount: number;
  };
}

const TodosContext = createContext<TodosContextValue | null>(null);

function collectTaskSubtree(tasks: TodoTask[], rootId: string): Set<string> {
  const result = new Set<string>();
  const childrenMap = new Map<string, string[]>();
  for (const t of tasks) {
    if (t.parentId) {
      const list = childrenMap.get(t.parentId) ?? [];
      list.push(t.id);
      childrenMap.set(t.parentId, list);
    }
  }
  const stack = [rootId];
  while (stack.length > 0) {
    const id = stack.pop()!;
    if (result.has(id)) continue;
    result.add(id);
    for (const childId of childrenMap.get(id) ?? []) {
      stack.push(childId);
    }
  }
  return result;
}

/** Provides Todoist-style projects, sections, labels, and tasks synchronized with the server workspace store. */
export function TodosProvider({ children }: { children: React.ReactNode }) {
  const { loaded, loadRevision, initialState } = useWorkspaceServer();
  const todayIso = useTodayIsoDate() ?? "";

  const [allProjects, setAllProjects] = useState<TodoProject[]>([]);
  const [allSections, setAllSections] = useState<TodoSection[]>([]);
  const [allLabels, setAllLabels] = useState<TodoLabel[]>([]);
  const [allTasks, setAllTasks] = useState<TodoTask[]>([]);
  const [allSlots, setAllSlots] = useState<TodoSlot[]>([]);
  const [hydratedRevision, setHydratedRevision] = useState(0);
  const lastAppliedRevisionRef = useRef(0);

  const hydrated = hydratedRevision > 0;

  const [quickAddRequest, setQuickAddRequest] =
    useState<QuickAddRequest | null>(null);
  const [slotDialogRequest, setSlotDialogRequest] =
    useState<SlotDialogRequest | null>(null);
  const [activeTaskModalId, setActiveTaskModalId] = useState<string | null>(
    null
  );
  const [projectDialogRequest, setProjectDialogRequest] =
    useState<ProjectDialogRequest | null>(null);
  const [toast, setToast] = useState<TodoToast | null>(null);

  useEffect(() => {
    if (!loaded || loadRevision === 0) return;
    if (lastAppliedRevisionRef.current === loadRevision) return;
    lastAppliedRevisionRef.current = loadRevision;

    const todos = initialState.todos;
    setAllProjects(todos.projects);
    setAllSections(todos.sections);
    setAllLabels(todos.labels);
    setAllTasks(todos.tasks);
    setAllSlots(todos.slots ?? []);
    setHydratedRevision(loadRevision);
  }, [initialState, loadRevision, loaded]);

  const allProjectsById = useMemo(
    () => new Map(allProjects.map((p) => [p.id, p])),
    [allProjects]
  );

  const hiddenProjectIds = useMemo(() => {
    const hidden = new Set<string>();
    for (const project of allProjects) {
      if (project.trashedAt) {
        for (const id of collectProjectSubtree(allProjects, project.id)) {
          hidden.add(id);
        }
      }
    }
    return hidden;
  }, [allProjects]);

  const projects = useMemo(
    () => allProjects.filter((p) => !hiddenProjectIds.has(p.id)),
    [allProjects, hiddenProjectIds]
  );

  const trashedProjects = useMemo(
    () => allProjects.filter((p) => Boolean(p.trashedAt)),
    [allProjects]
  );

  const sections = useMemo(
    () =>
      allSections.filter(
        (s) => s.projectId === null || !hiddenProjectIds.has(s.projectId)
      ),
    [allSections, hiddenProjectIds]
  );

  const tasks = useMemo(
    () =>
      allTasks.filter(
        (t) => t.projectId === null || !hiddenProjectIds.has(t.projectId)
      ),
    [allTasks, hiddenProjectIds]
  );

  const activeTasks = useMemo(
    () => tasks.filter((t) => !t.completed),
    [tasks]
  );

  const labels = useMemo(() => {
    const map = new Map<string, TodoLabel>();
    for (const lbl of allLabels) {
      const key = normalizeLabelName(lbl.name);
      if (key && !map.has(key)) {
        map.set(key, { ...lbl, name: key });
      }
    }
    for (const task of tasks) {
      for (const rawName of task.labels) {
        const key = normalizeLabelName(rawName);
        if (key && !map.has(key)) {
          map.set(key, {
            id: `discovered-${key}`,
            name: key,
            color: "gray",
          });
        }
      }
    }
    return [...map.values()].sort((a, b) => a.name.localeCompare(b.name));
  }, [allLabels, tasks]);

  const { inboxCount, todayCount, overdueCount, countByProject } = useMemo(() => {
    let inbox = 0;
    let today = 0;
    let overdue = 0;
    const byProject = new Map<string, number>();

    for (const task of activeTasks) {
      if (!task.parentId) {
        if (task.projectId === null) {
          inbox += 1;
        } else {
          byProject.set(
            task.projectId,
            (byProject.get(task.projectId) ?? 0) + 1
          );
        }
      }

      if (todayIso && task.dueDate) {
        if (isOverdue(task.dueDate, todayIso)) {
          overdue += 1;
          today += 1;
        } else if (task.dueDate === todayIso) {
          today += 1;
        }
      }
    }

    return {
      inboxCount: inbox,
      todayCount: today,
      overdueCount: overdue,
      countByProject: byProject,
    };
  }, [activeTasks, todayIso]);

  const getProject = useCallback(
    (id: string) =>
      hiddenProjectIds.has(id) ? undefined : allProjectsById.get(id),
    [allProjectsById, hiddenProjectIds]
  );

  const getAnyProject = useCallback(
    (id: string) => allProjectsById.get(id),
    [allProjectsById]
  );

  const getTask = useCallback(
    (id: string) => tasks.find((t) => t.id === id),
    [tasks]
  );

  const createProject = useCallback(
    (input: CreateProjectInput): TodoProject => {
      const parent = input.parentId
        ? allProjectsById.get(input.parentId)
        : undefined;
      const maxOrder = allProjects.reduce(
        (max, p) => Math.max(max, p.order),
        -1
      );
      const cleanTags = Array.from(
        new Set(
          (input.tags ?? []).map((t) => normalizeLabelName(t)).filter(Boolean)
        )
      );
      const project: TodoProject = {
        id: createId(),
        name: input.name.trim(),
        color: input.color ?? "blue",
        order: maxOrder + 1,
        createdAt: new Date().toISOString(),
        ...(input.icon ? { icon: input.icon } : {}),
        ...(input.description?.trim() ? { description: input.description } : {}),
        ...(input.cover ? { cover: input.cover } : {}),
        ...(parent ? { parentId: parent.id } : {}),
        ...(input.favorite ? { favorite: true } : {}),
        ...(input.viewLayout ? { viewLayout: input.viewLayout } : {}),
        ...(cleanTags.length > 0 ? { tags: cleanTags } : {}),
      };
      setAllProjects((prev) => [...prev, project]);
      return project;
    },
    [allProjects, allProjectsById]
  );

  const updateProject = useCallback((id: string, patch: ProjectPatch) => {
    setAllProjects((prev) => {
      const next = prev.map((p) => {
        if (p.id !== id) return p;
        const updated: TodoProject = { ...p };
        if (patch.name !== undefined) updated.name = patch.name;
        if (patch.color !== undefined) updated.color = patch.color;
        if ("icon" in patch) {
          if (patch.icon) updated.icon = patch.icon;
          else delete updated.icon;
        }
        if ("description" in patch) {
          if (patch.description) updated.description = patch.description;
          else delete updated.description;
        }
        if ("cover" in patch) {
          if (patch.cover) updated.cover = patch.cover;
          else delete updated.cover;
        }
        if ("parentId" in patch) {
          if (patch.parentId && patch.parentId !== id) {
            updated.parentId = patch.parentId;
          } else {
            delete updated.parentId;
          }
        }
        if (patch.favorite !== undefined) {
          if (patch.favorite) updated.favorite = true;
          else delete updated.favorite;
        }
        if (patch.viewLayout !== undefined) {
          updated.viewLayout = patch.viewLayout;
        }
        if (patch.order !== undefined) {
          updated.order = patch.order;
        }
        if ("tags" in patch) {
          const cleanTags = Array.from(
            new Set(
              (patch.tags ?? [])
                .map((t) => normalizeLabelName(t))
                .filter(Boolean)
            )
          );
          if (cleanTags.length > 0) updated.tags = cleanTags;
          else delete updated.tags;
        }
        return updated;
      });
      return repairProjectHierarchy(next);
    });
  }, []);

  const moveProject = useCallback(
    (projectId: string, target: MoveTreeTarget): boolean => {
      const source = allProjectsById.get(projectId);
      if (!source || source.trashedAt) return false;

      let nextParentId: string | undefined;
      if (target.type === "root") {
        nextParentId = undefined;
      } else {
        const targetProj = allProjectsById.get(target.targetId);
        if (!targetProj || targetProj.trashedAt) return false;
        const subtree = collectProjectSubtree(allProjects, projectId);
        if (subtree.has(target.targetId)) return false;
        nextParentId =
          target.placement === "inside" ? targetProj.id : targetProj.parentId;
      }

      setAllProjects((prev) => {
        const siblings = prev
          .filter(
            (p) =>
              !p.trashedAt &&
              p.id !== projectId &&
              (p.parentId ?? undefined) === nextParentId
          )
          .sort(
            (a, b) => a.order - b.order || a.createdAt.localeCompare(b.createdAt)
          );

        let insertIdx = siblings.length;
        if (target.type === "root") {
          insertIdx = target.position === "start" ? 0 : siblings.length;
        } else if (target.placement !== "inside") {
          const idx = siblings.findIndex((p) => p.id === target.targetId);
          if (idx !== -1) {
            insertIdx = target.placement === "before" ? idx : idx + 1;
          }
        }

        const orderedIds = siblings.map((p) => p.id);
        orderedIds.splice(insertIdx, 0, projectId);
        const orderById = new Map(orderedIds.map((id, i) => [id, i]));

        const next = prev.map((p) => {
          if (p.id === projectId) {
            const updated: TodoProject = {
              ...p,
              order: orderById.get(p.id) ?? 0,
            };
            if (nextParentId) updated.parentId = nextParentId;
            else delete updated.parentId;
            return updated;
          }
          const newOrder = orderById.get(p.id);
          if (newOrder !== undefined && newOrder !== p.order) {
            return { ...p, order: newOrder };
          }
          return p;
        });

        return repairProjectHierarchy(next);
      });
      return true;
    },
    [allProjects, allProjectsById]
  );

  const toggleProjectFavorite = useCallback((id: string) => {
    setAllProjects((prev) =>
      prev.map((p) => {
        if (p.id !== id) return p;
        if (p.favorite) {
          const { favorite: _f, ...rest } = p;
          void _f;
          return rest;
        }
        return { ...p, favorite: true };
      })
    );
  }, []);

  const moveProjectToTrash = useCallback((id: string) => {
    const now = new Date().toISOString();
    setAllProjects((prev) =>
      prev.map((p) => (p.id === id ? { ...p, trashedAt: now } : p))
    );
  }, []);

  const restoreProjects = useCallback(
    (ids: string[]) => {
      const restoreSet = new Set(ids);
      const byId = new Map(allProjects.map((p) => [p.id, p]));
      const stillTrashed = (id: string) =>
        !restoreSet.has(id) && Boolean(byId.get(id)?.trashedAt);
      const chainHasTrashed = (id: string) => {
        const seen = new Set<string>();
        let cur = byId.get(id);
        while (cur && !seen.has(cur.id)) {
          if (stillTrashed(cur.id)) return true;
          seen.add(cur.id);
          cur = cur.parentId ? byId.get(cur.parentId) : undefined;
        }
        return false;
      };

      let restored = 0;
      const next = allProjects.map((project) => {
        if (!restoreSet.has(project.id) || !project.trashedAt) return project;
        restored += 1;
        let parentId = project.parentId;
        const seen = new Set<string>();
        while (parentId && !seen.has(parentId) && chainHasTrashed(parentId)) {
          seen.add(parentId);
          parentId = byId.get(parentId)?.parentId;
        }
        if (parentId && !byId.has(parentId)) parentId = undefined;
        const { trashedAt: _t, parentId: _p, ...base } = project;
        void _t;
        void _p;
        return parentId ? { ...base, parentId } : base;
      });
      setAllProjects(next);
      if (restored > 0) playSound("restore");
      return restored;
    },
    [allProjects]
  );

  const permanentlyDeleteProjects = useCallback(
    (ids: string[]) => {
      const removeIds = new Set<string>();
      for (const id of ids) {
        for (const sub of collectProjectSubtree(allProjects, id)) {
          removeIds.add(sub);
        }
      }
      const removedTaskIds = new Set(
        allTasks
          .filter((t) => t.projectId !== null && removeIds.has(t.projectId))
          .map((t) => t.id)
      );
      const removedTasks = removedTaskIds.size;
      setAllProjects((prev) => prev.filter((p) => !removeIds.has(p.id)));
      setAllSections((prev) =>
        prev.filter((s) => s.projectId === null || !removeIds.has(s.projectId))
      );
      setAllTasks((prev) =>
        prev.filter((t) => t.projectId === null || !removeIds.has(t.projectId))
      );
      if (removedTaskIds.size > 0) {
        setAllSlots((prev) =>
          prev.map((slot) => {
            if (!slot.taskIds) return slot;
            const filtered = slot.taskIds.filter((tid) => !removedTaskIds.has(tid));
            if (filtered.length === slot.taskIds.length) return slot;
            const next: TodoSlot = { ...slot };
            if (filtered.length > 0) next.taskIds = filtered;
            else delete next.taskIds;
            return next;
          })
        );
      }
      return { projects: removeIds.size, tasks: removedTasks };
    },
    [allProjects, allTasks]
  );

  const createSection = useCallback(
    (
      projectId: string | null,
      name: string,
      parentId?: string | null,
      tags?: string[]
    ): TodoSection => {
      const requestedParentId = parentId?.trim() || undefined;
      const validParentId =
        requestedParentId &&
        allSections.some(
          (s) => s.id === requestedParentId && s.projectId === projectId
        )
          ? requestedParentId
          : undefined;
      const maxOrder = allSections
        .filter(
          (s) =>
            s.projectId === projectId &&
            (s.parentId ?? undefined) === validParentId
        )
        .reduce((max, s) => Math.max(max, s.order), -1);
      const cleanTags = Array.from(
        new Set((tags ?? []).map((t) => normalizeLabelName(t)).filter(Boolean))
      );
      const section: TodoSection = {
        id: createId(),
        projectId,
        ...(validParentId ? { parentId: validParentId } : {}),
        name: name.trim() || "Untitled section",
        ...(cleanTags.length > 0 ? { tags: cleanTags } : {}),
        order: maxOrder + 1,
        createdAt: new Date().toISOString(),
      };
      setAllSections((prev) => repairSectionHierarchy([...prev, section]));
      return section;
    },
    [allSections]
  );

  const updateSection = useCallback(
    (
      id: string,
      patch: Partial<
        Pick<TodoSection, "name" | "collapsed" | "order" | "parentId" | "tags">
      >
    ) => {
      setAllSections((prev) =>
        repairSectionHierarchy(
          prev.map((s) => {
            if (s.id !== id) return s;
            const next = { ...s };
            if (patch.name !== undefined) next.name = patch.name;
            if (patch.collapsed !== undefined) {
              if (patch.collapsed) next.collapsed = true;
              else delete next.collapsed;
            }
            if (patch.order !== undefined) next.order = patch.order;
            if ("tags" in patch) {
              const cleanTags = Array.from(
                new Set(
                  (patch.tags ?? [])
                    .map((t) => normalizeLabelName(t))
                    .filter(Boolean)
                )
              );
              if (cleanTags.length > 0) next.tags = cleanTags;
              else delete next.tags;
            }
            if ("parentId" in patch) {
              const cleanParent = patch.parentId?.trim() || undefined;
              const validTarget =
                cleanParent &&
                cleanParent !== id &&
                prev.some(
                  (cand) => cand.id === cleanParent && cand.projectId === s.projectId
                );
              if (validTarget) next.parentId = cleanParent;
              else delete next.parentId;
            }
            return next;
          })
        )
      );
    },
    []
  );

  const deleteSection = useCallback(
    (id: string) => {
      const promotedParentId = allSections.find((s) => s.id === id)?.parentId;
      setAllSections((prev) => {
        const prevTarget = prev.find((s) => s.id === id);
        const nextParentId = prevTarget?.parentId;
        return repairSectionHierarchy(
          prev
            .filter((s) => s.id !== id)
            .map((s) => {
              if (s.parentId !== id) return s;
              const updated = { ...s };
              if (nextParentId) updated.parentId = nextParentId;
              else delete updated.parentId;
              return updated;
            })
        );
      });
      setAllTasks((prev) =>
        prev.map((t) => {
          if (t.sectionId !== id) return t;
          if (promotedParentId) {
            return { ...t, sectionId: promotedParentId };
          }
          const { sectionId: _s, ...rest } = t;
          void _s;
          return rest;
        })
      );
    },
    [allSections]
  );

  const upsertLabel = useCallback(
    (
      name: string,
      color: NotionColor = "gray",
      favorite?: boolean
    ): TodoLabel | null => {
      const norm = normalizeLabelName(name);
      if (!norm) return null;
      let createdOrUpdated: TodoLabel | null = null;
      setAllLabels((prev) => {
        const idx = prev.findIndex((l) => normalizeLabelName(l.name) === norm);
        if (idx >= 0) {
          const existing = prev[idx];
          const updated: TodoLabel = {
            ...existing,
            name: norm,
            color,
            ...(favorite !== undefined
              ? favorite
                ? { favorite: true }
                : {}
              : existing.favorite
                ? { favorite: true }
                : {}),
          };
          if (favorite === false) delete updated.favorite;
          createdOrUpdated = updated;
          return prev.map((l, i) => (i === idx ? updated : l));
        }
        const fresh: TodoLabel = {
          id: createId(),
          name: norm,
          color,
          ...(favorite ? { favorite: true } : {}),
        };
        createdOrUpdated = fresh;
        return [...prev, fresh];
      });
      return createdOrUpdated;
    },
    []
  );

  const renameLabel = useCallback((oldName: string, newName: string) => {
    const oldNorm = normalizeLabelName(oldName);
    const newNorm = normalizeLabelName(newName);
    if (!oldNorm || !newNorm || oldNorm === newNorm) return;

    setAllLabels((prev) => {
      const hasNew = prev.some((l) => normalizeLabelName(l.name) === newNorm);
      const hasOld = prev.some((l) => normalizeLabelName(l.name) === oldNorm);
      if (!hasOld && hasNew) return prev;
      if (hasNew) {
        return prev.filter((l) => normalizeLabelName(l.name) !== oldNorm);
      }
      if (hasOld) {
        return prev.map((l) =>
          normalizeLabelName(l.name) === oldNorm ? { ...l, name: newNorm } : l
        );
      }
      return [...prev, { id: createId(), name: newNorm, color: "gray" }];
    });

    setAllTasks((prev) =>
      prev.map((t) => {
        if (!t.labels.includes(oldNorm)) return t;
        const nextLabels = Array.from(
          new Set(t.labels.map((l) => (l === oldNorm ? newNorm : l)))
        );
        return { ...t, labels: nextLabels };
      })
    );
  }, []);

  const deleteLabel = useCallback((name: string) => {
    const norm = normalizeLabelName(name);
    if (!norm) return;
    setAllLabels((prev) =>
      prev.filter((l) => normalizeLabelName(l.name) !== norm)
    );
    setAllTasks((prev) =>
      prev.map((t) =>
        t.labels.includes(norm)
          ? { ...t, labels: t.labels.filter((l) => l !== norm) }
          : t
      )
    );
  }, []);

  const createTask = useCallback(
    (input: CreateTaskInput): TodoTask => {
      const nowIso = new Date().toISOString();
      const parent = input.parentId
        ? allTasks.find((t) => t.id === input.parentId)
        : undefined;
      const projectId =
        input.projectId !== undefined
          ? input.projectId
          : parent
            ? parent.projectId
            : null;
      const sectionId =
        !parent && input.sectionId ? input.sectionId : undefined;
      const recurrence = normalizeRecurrence(input.recurrence);
      const rawDueDate = normalizePlainDateIso(input.dueDate);
      const dueDate =
        rawDueDate ??
        (recurrence
          ? getDefaultDueDateForRecurrence(
              recurrence,
              formatPlainDate(todayPlainDate())
            ) || undefined
          : undefined);
      const dueTime = dueDate ? normalizeDueTime(input.dueTime) : undefined;
      const dueEndTime = dueTime ? normalizeDueTime(input.dueEndTime) : undefined;
      const cleanLabels = Array.from(
        new Set((input.labels ?? []).map(normalizeLabelName).filter(Boolean))
      );

      const maxOrder = allTasks
        .filter(
          (t) =>
            t.projectId === projectId &&
            (t.sectionId ?? undefined) === sectionId &&
            (t.parentId ?? undefined) === (parent?.id ?? undefined)
        )
        .reduce((max, t) => Math.max(max, t.order), -1);

      const task: TodoTask = {
        id: createId(),
        title: input.title.trim() || "Untitled task",
        projectId,
        priority: input.priority ?? 4,
        labels: cleanLabels,
        completed: false,
        order: maxOrder + 1,
        createdAt: nowIso,
        updatedAt: nowIso,
        ...(input.description?.trim()
          ? { description: input.description }
          : {}),
        ...(sectionId ? { sectionId } : {}),
        ...(parent ? { parentId: parent.id } : {}),
        ...(dueDate ? { dueDate } : {}),
        ...(dueTime ? { dueTime } : {}),
        ...(dueEndTime ? { dueEndTime } : {}),
        ...(recurrence ? { recurrence } : {}),
      };

      setAllTasks((prev) => [...prev, task]);
      playSound("add");
      return task;
    },
    [allTasks]
  );

  const updateTask = useCallback((id: string, patch: TaskPatch) => {
    const nowIso = new Date().toISOString();
    setAllTasks((prev) => {
      const target = prev.find((t) => t.id === id);
      if (!target) return prev;

      const projectChanged =
        patch.projectId !== undefined && patch.projectId !== target.projectId;
      const subtreeIds = projectChanged
        ? collectTaskSubtree(prev, id)
        : new Set([id]);

      return prev.map((t) => {
        if (t.id === id) {
          const next: TodoTask = { ...t, updatedAt: nowIso };
          if (patch.title !== undefined) {
            next.title = patch.title.trim() || t.title;
          }
          if ("description" in patch) {
            if (patch.description?.trim()) next.description = patch.description;
            else delete next.description;
          }
          if (patch.projectId !== undefined) {
            next.projectId = patch.projectId;
            if (projectChanged) {
              delete next.sectionId;
            }
          }
          if ("sectionId" in patch) {
            if (patch.sectionId) {
              next.sectionId = patch.sectionId;
            } else {
              delete next.sectionId;
            }
          }
          if ("parentId" in patch) {
            if (patch.parentId && patch.parentId !== id) {
              next.parentId = patch.parentId;
              delete next.sectionId;
            } else {
              delete next.parentId;
            }
          }
          if (patch.priority !== undefined) next.priority = patch.priority;
          if ("dueDate" in patch) {
            const normDate = normalizePlainDateIso(patch.dueDate);
            if (normDate) {
              next.dueDate = normDate;
            } else {
              delete next.dueDate;
              delete next.dueTime;
              delete next.dueEndTime;
              if (!("recurrence" in patch) || !patch.recurrence) {
                delete next.recurrence;
              }
            }
          }
          if ("dueTime" in patch) {
            const normTime = next.dueDate
              ? normalizeDueTime(patch.dueTime)
              : undefined;
            if (normTime) {
              next.dueTime = normTime;
            } else {
              delete next.dueTime;
              delete next.dueEndTime;
            }
          }
          if ("dueEndTime" in patch) {
            const normEnd = next.dueTime
              ? normalizeDueTime(patch.dueEndTime)
              : undefined;
            if (normEnd) next.dueEndTime = normEnd;
            else delete next.dueEndTime;
          }
          if ("recurrence" in patch) {
            const normRec = normalizeRecurrence(patch.recurrence);
            if (normRec) {
              next.recurrence = normRec;
              if (!next.dueDate) {
                const defaultDate = getDefaultDueDateForRecurrence(
                  normRec,
                  formatPlainDate(todayPlainDate())
                );
                if (defaultDate) next.dueDate = defaultDate;
              }
            } else {
              delete next.recurrence;
            }
          }
          if (patch.labels !== undefined) {
            next.labels = Array.from(
              new Set(patch.labels.map(normalizeLabelName).filter(Boolean))
            );
          }
          if (patch.order !== undefined) next.order = patch.order;
          return next;
        }
        if (projectChanged && subtreeIds.has(t.id)) {
          const next = { ...t, projectId: patch.projectId ?? null, updatedAt: nowIso };
          delete next.sectionId;
          return next;
        }
        return t;
      });
    });
  }, []);

  const duplicateTask = useCallback(
    (id: string): TodoTask | null => {
      const source = allTasks.find((t) => t.id === id);
      if (!source) return null;
      const nowIso = new Date().toISOString();
      const copy: TodoTask = {
        ...source,
        id: createId(),
        title: `${source.title} (copy)`,
        completed: false,
        order: source.order + 0.5,
        createdAt: nowIso,
        updatedAt: nowIso,
      };
      delete copy.completedAt;
      delete copy.lastCompletedDate;
      delete copy.comments;
      setAllTasks((prev) => [...prev, copy]);
      return copy;
    },
    [allTasks]
  );

  const deleteTask = useCallback(
    (id: string) => {
      const target = allTasks.find((t) => t.id === id);
      if (!target) return;
      const removeIds = collectTaskSubtree(allTasks, id);
      const removedTasks = allTasks.filter((t) => removeIds.has(t.id));

      setAllTasks((prev) => prev.filter((t) => !removeIds.has(t.id)));
      setAllSlots((prev) =>
        prev.map((slot) => {
          if (!slot.taskIds) return slot;
          const filtered = slot.taskIds.filter((tid) => !removeIds.has(tid));
          if (filtered.length === slot.taskIds.length) return slot;
          const next: TodoSlot = { ...slot };
          if (filtered.length > 0) next.taskIds = filtered;
          else delete next.taskIds;
          return next;
        })
      );
      setActiveTaskModalId((curr) =>
        curr && removeIds.has(curr) ? null : curr
      );
      playSound("trash");

      setToast({
        id: createId(),
        message: `Deleted "${target.title}"`,
        undoLabel: "Undo",
        onUndo: () => {
          setAllTasks((prev) => {
            const existingIds = new Set(prev.map((t) => t.id));
            const restored = removedTasks.filter((t) => !existingIds.has(t.id));
            return [...prev, ...restored];
          });
        },
      });
    },
    [allTasks]
  );

  const toggleTaskComplete = useCallback(
    (id: string) => {
      const target = allTasks.find((t) => t.id === id);
      if (!target) return;

      const nowIso = new Date().toISOString();
      const currentTodayIso = formatPlainDate(todayPlainDate());

      if (!target.completed) {
        if (target.recurrence) {
          const prevDueDate = target.dueDate;
          const prevDueTime = target.dueTime;
          const prevLastCompletedDate = target.lastCompletedDate;
          const nextDueDate = computeNextRecurrenceDate(
            prevDueDate ?? currentTodayIso,
            target.recurrence,
            currentTodayIso
          );

          setAllTasks((prev) =>
            prev.map((t) =>
              t.id === id
                ? {
                    ...t,
                    dueDate: nextDueDate,
                    lastCompletedDate: currentTodayIso,
                    updatedAt: nowIso,
                  }
                : t
            )
          );
          playSound("complete");

          setToast({
            id: createId(),
            message: `Completed "${target.title}" · Next: ${nextDueDate}`,
            undoLabel: "Undo",
            onUndo: () => {
              setAllTasks((prev) =>
                prev.map((t) => {
                  if (t.id !== id) return t;
                  const restored: TodoTask = {
                    ...t,
                    updatedAt: new Date().toISOString(),
                  };
                  if (prevDueDate) restored.dueDate = prevDueDate;
                  else delete restored.dueDate;
                  if (prevDueTime) restored.dueTime = prevDueTime;
                  else delete restored.dueTime;
                  if (prevLastCompletedDate) {
                    restored.lastCompletedDate = prevLastCompletedDate;
                  } else {
                    delete restored.lastCompletedDate;
                  }
                  return restored;
                })
              );
            },
          });
          return;
        }

        setAllTasks((prev) =>
          prev.map((t) =>
            t.id === id
              ? {
                  ...t,
                  completed: true,
                  completedAt: nowIso,
                  updatedAt: nowIso,
                }
              : t
          )
        );
        playSound("complete");

        setToast({
          id: createId(),
          message: `Completed "${target.title}"`,
          undoLabel: "Undo",
          onUndo: () => {
            setAllTasks((prev) =>
              prev.map((t) => {
                if (t.id !== id) return t;
                const { completedAt: _c, ...rest } = t;
                void _c;
                return {
                  ...rest,
                  completed: false,
                  updatedAt: new Date().toISOString(),
                };
              })
            );
          },
        });
        return;
      }

      // Reopening a previously completed task
      playSound("uncomplete");
      setAllTasks((prev) =>
        prev.map((t) => {
          if (t.id !== id) return t;
          const { completedAt: _c, ...rest } = t;
          void _c;
          return { ...rest, completed: false, updatedAt: nowIso };
        })
      );
    },
    [allTasks]
  );

  const rescheduleTasks = useCallback(
    (taskIds: string[], dueDate: string) => {
      const normalized = normalizePlainDateIso(dueDate);
      if (!normalized || taskIds.length === 0) return;

      const idSet = new Set(taskIds);
      const snapshots = new Map<string, string | undefined>();
      for (const task of allTasks) {
        if (idSet.has(task.id)) {
          snapshots.set(task.id, task.dueDate);
        }
      }
      if (snapshots.size === 0) return;

      const nowIso = new Date().toISOString();
      setAllTasks((prev) =>
        prev.map((t) =>
          snapshots.has(t.id)
            ? { ...t, dueDate: normalized, updatedAt: nowIso }
            : t
        )
      );

      setToast({
        id: createId(),
        message: `Rescheduled ${snapshots.size} ${snapshots.size === 1 ? "task" : "tasks"} to ${normalized}`,
        undoLabel: "Undo",
        onUndo: () => {
          setAllTasks((prev) =>
            prev.map((t) => {
              if (!snapshots.has(t.id)) return t;
              const prevDue = snapshots.get(t.id);
              const next: TodoTask = {
                ...t,
                updatedAt: new Date().toISOString(),
              };
              if (prevDue) next.dueDate = prevDue;
              else {
                delete next.dueDate;
                delete next.dueTime;
              }
              return next;
            })
          );
        },
      });
    },
    [allTasks]
  );

  const moveTask = useCallback(
    (
      taskId: string,
      target: {
        projectId?: string | null;
        sectionId?: string | null;
        parentId?: string | null;
        beforeTaskId?: string | null;
        afterTaskId?: string | null;
      }
    ) => {
      const nowIso = new Date().toISOString();
      playSound("drop");
      setAllTasks((prev) => {
        const moving = prev.find((t) => t.id === taskId);
        if (!moving) return prev;

        const nextProjectId =
          target.projectId !== undefined ? target.projectId : moving.projectId;
        const nextSectionId =
          target.sectionId !== undefined
            ? (target.sectionId ?? undefined)
            : target.projectId !== undefined &&
                target.projectId !== moving.projectId
              ? undefined
              : moving.sectionId;

        const projectChanged = nextProjectId !== moving.projectId;
        const subtreeIds = projectChanged
          ? collectTaskSubtree(prev, taskId)
          : new Set([taskId]);

        const nextParentId =
          target.parentId !== undefined
            ? (target.parentId ?? undefined)
            : moving.parentId;

        const updatedMoving: TodoTask = {
          ...moving,
          projectId: nextProjectId,
          updatedAt: nowIso,
        };
        if (nextParentId) updatedMoving.parentId = nextParentId;
        else delete updatedMoving.parentId;
        if (nextSectionId) updatedMoving.sectionId = nextSectionId;
        else delete updatedMoving.sectionId;

        // Recompute order in destination sibling list
        const destSiblings = prev
          .filter(
            (t) =>
              t.id !== taskId &&
              !t.completed &&
              (t.parentId ?? null) === (nextParentId ?? null) &&
              t.projectId === nextProjectId &&
              (t.sectionId ?? undefined) === nextSectionId
          )
          .sort(
            (a, b) => a.order - b.order || a.createdAt.localeCompare(b.createdAt)
          );

        let insertIdx = destSiblings.length;
        if (target.beforeTaskId) {
          const idx = destSiblings.findIndex(
            (t) => t.id === target.beforeTaskId
          );
          if (idx >= 0) insertIdx = idx;
        } else if (target.afterTaskId) {
          const idx = destSiblings.findIndex(
            (t) => t.id === target.afterTaskId
          );
          if (idx >= 0) insertIdx = idx + 1;
        }

        destSiblings.splice(insertIdx, 0, updatedMoving);
        const orderById = new Map<string, number>();
        destSiblings.forEach((t, idx) => orderById.set(t.id, idx));

        return prev.map((t) => {
          if (t.id === taskId) {
            return {
              ...updatedMoving,
              order: orderById.get(taskId) ?? updatedMoving.order,
            };
          }
          if (projectChanged && subtreeIds.has(t.id)) {
            const sub: TodoTask = {
              ...t,
              projectId: nextProjectId,
              updatedAt: nowIso,
            };
            delete sub.sectionId;
            return sub;
          }
          const nextOrder = orderById.get(t.id);
          return nextOrder !== undefined ? { ...t, order: nextOrder } : t;
        });
      });
    },
    []
  );

  const nestTaskAsSubtask = useCallback(
    (taskId: string, parentTaskId: string): boolean => {
      if (!taskId || !parentTaskId || taskId === parentTaskId) return false;
      const source = allTasks.find((t) => t.id === taskId);
      const targetParent = allTasks.find((t) => t.id === parentTaskId);
      if (!source || !targetParent) return false;

      // Prevent cycles: targetParent cannot be taskId or a descendant of taskId.
      const byId = new Map(allTasks.map((t) => [t.id, t]));
      const seen = new Set<string>();
      let curr: TodoTask | undefined = targetParent;
      while (curr) {
        if (curr.id === taskId) return false;
        if (seen.has(curr.id)) break;
        seen.add(curr.id);
        curr = curr.parentId ? byId.get(curr.parentId) : undefined;
      }

      const nowIso = new Date().toISOString();
      const targetProjectId = targetParent.projectId;
      const projectChanged = source.projectId !== targetProjectId;
      const subtreeIds = collectTaskSubtree(allTasks, taskId);

      setAllTasks((prev) => {
        const siblingMaxOrder = prev
          .filter((t) => t.parentId === parentTaskId && t.id !== taskId)
          .reduce((max, t) => Math.max(max, t.order), -1);

        return prev.map((t) => {
          if (t.id === taskId) {
            const next: TodoTask = {
              ...t,
              parentId: parentTaskId,
              projectId: targetProjectId,
              order: siblingMaxOrder + 1,
              updatedAt: nowIso,
            };
            delete next.sectionId;
            return next;
          }
          if (projectChanged && subtreeIds.has(t.id)) {
            const sub: TodoTask = {
              ...t,
              projectId: targetProjectId,
              updatedAt: nowIso,
            };
            delete sub.sectionId;
            return sub;
          }
          return t;
        });
      });
      return true;
    },
    [allTasks]
  );

  const addComment = useCallback(
    (taskId: string, text: string): TodoComment | null => {
      const clean = text.trim();
      if (!clean) return null;
      const comment: TodoComment = {
        id: createId(),
        text: clean,
        createdAt: new Date().toISOString(),
      };
      setAllTasks((prev) =>
        prev.map((t) =>
          t.id === taskId
            ? {
                ...t,
                comments: [...(t.comments ?? []), comment],
                updatedAt: new Date().toISOString(),
              }
            : t
        )
      );
      return comment;
    },
    []
  );

  const deleteComment = useCallback((taskId: string, commentId: string) => {
    setAllTasks((prev) =>
      prev.map((t) => {
        if (t.id !== taskId || !t.comments) return t;
        const nextComments = t.comments.filter((c) => c.id !== commentId);
        const next = { ...t, updatedAt: new Date().toISOString() };
        if (nextComments.length > 0) next.comments = nextComments;
        else delete next.comments;
        return next;
      })
    );
  }, []);

  const openQuickAdd = useCallback((request?: QuickAddRequest) => {
    setQuickAddRequest(request ?? {});
  }, []);
  const closeQuickAdd = useCallback(() => setQuickAddRequest(null), []);

  const openSlotDialog = useCallback((request?: SlotDialogRequest) => {
    setSlotDialogRequest(request ?? { mode: "create" });
  }, []);
  const closeSlotDialog = useCallback(() => setSlotDialogRequest(null), []);

  const createSlot = useCallback(
    (input: CreateSlotInput): TodoSlot => {
      const nowIso = new Date().toISOString();
      const date =
        normalizePlainDateIso(input.date) ?? formatPlainDate(todayPlainDate());
      const startTime = normalizeDueTime(input.startTime);
      const endTime = normalizeDueTime(input.endTime);
      const recurrence = normalizeRecurrence(input.recurrence);
      const maxOrder = allSlots.reduce((max, s) => Math.max(max, s.order), -1);

      const slot: TodoSlot = {
        id: createId(),
        name: input.name.trim() || "Untitled slot",
        date,
        ...(startTime ? { startTime } : {}),
        ...(endTime ? { endTime } : {}),
        ...(recurrence ? { recurrence } : {}),
        order: maxOrder + 1,
        createdAt: nowIso,
        updatedAt: nowIso,
      };
      setAllSlots((prev) => [...prev, slot]);
      return slot;
    },
    [allSlots]
  );

  const updateSlot = useCallback((id: string, patch: SlotPatch) => {
    const nowIso = new Date().toISOString();
    setAllSlots((prev) =>
      prev.map((slot) => {
        if (slot.id !== id) return slot;
        const next: TodoSlot = { ...slot, updatedAt: nowIso };
        if (patch.name !== undefined) {
          next.name = patch.name.trim() || slot.name;
        }
        if (patch.date !== undefined) {
          const norm = normalizePlainDateIso(patch.date);
          if (norm) next.date = norm;
        }
        if ("startTime" in patch) {
          const norm = normalizeDueTime(patch.startTime);
          if (norm) next.startTime = norm;
          else delete next.startTime;
        }
        if ("endTime" in patch) {
          const norm = normalizeDueTime(patch.endTime);
          if (norm) next.endTime = norm;
          else delete next.endTime;
        }
        if ("recurrence" in patch) {
          const norm = normalizeRecurrence(patch.recurrence);
          if (norm) next.recurrence = norm;
          else delete next.recurrence;
        }
        if (patch.order !== undefined) {
          next.order = patch.order;
        }
        return next;
      })
    );
  }, []);

  const deleteSlot = useCallback((id: string) => {
    setAllSlots((prev) => prev.filter((s) => s.id !== id));
    setSlotDialogRequest((curr) =>
      curr && curr.mode === "edit" && curr.slotId === id ? null : curr
    );
  }, []);

  const assignTaskToSlot = useCallback(
    (
      slotId: string,
      dateIso: string,
      taskId: string,
      options?: { syncDueDate?: boolean }
    ) => {
      const normDate = normalizePlainDateIso(dateIso);
      if (!taskId) return;
      const nowIso = new Date().toISOString();

      setAllSlots((prev) =>
        prev.map((slot) => {
          const existing = slot.taskIds ?? [];
          if (slot.id === slotId) {
            if (existing.includes(taskId)) return slot;
            return {
              ...slot,
              updatedAt: nowIso,
              taskIds: [...existing, taskId],
            };
          }
          if (!existing.includes(taskId)) return slot;
          const remaining = existing.filter((id) => id !== taskId);
          const next: TodoSlot = { ...slot, updatedAt: nowIso };
          if (remaining.length > 0) next.taskIds = remaining;
          else delete next.taskIds;
          return next;
        })
      );

      // Preserve undated tasks as undated; only re-date tasks that already have a different dueDate.
      if (options?.syncDueDate && normDate) {
        setAllTasks((prev) =>
          prev.map((t) =>
            t.id === taskId && t.dueDate && t.dueDate !== normDate
              ? { ...t, dueDate: normDate, updatedAt: nowIso }
              : t
          )
        );
      }
    },
    []
  );

  const unassignTaskFromSlot = useCallback(
    (slotId: string, _dateIso: string, taskId: string) => {
      if (!taskId) return;
      const nowIso = new Date().toISOString();

      setAllSlots((prev) =>
        prev.map((slot) => {
          if (slot.id !== slotId) return slot;
          const existing = slot.taskIds;
          if (!existing || !existing.includes(taskId)) return slot;
          const remaining = existing.filter((id) => id !== taskId);
          const next: TodoSlot = { ...slot, updatedAt: nowIso };
          if (remaining.length > 0) next.taskIds = remaining;
          else delete next.taskIds;
          return next;
        })
      );
    },
    []
  );

  const removeTaskFromDateSlots = useCallback(
    (_dateIso: string, taskId: string) => {
      if (!taskId) return;
      const nowIso = new Date().toISOString();

      setAllSlots((prev) =>
        prev.map((slot) => {
          const existing = slot.taskIds;
          if (!existing || !existing.includes(taskId)) return slot;
          const remaining = existing.filter((id) => id !== taskId);
          const next: TodoSlot = { ...slot, updatedAt: nowIso };
          if (remaining.length > 0) next.taskIds = remaining;
          else delete next.taskIds;
          return next;
        })
      );
    },
    []
  );

  const openTaskModal = useCallback((taskId: string) => {
    setActiveTaskModalId(taskId);
  }, []);
  const closeTaskModal = useCallback(() => setActiveTaskModalId(null), []);

  const openProjectDialog = useCallback((request: ProjectDialogRequest) => {
    setProjectDialogRequest(request);
  }, []);
  const closeProjectDialog = useCallback(
    () => setProjectDialogRequest(null),
    []
  );

  const dismissToast = useCallback(() => setToast(null), []);

  const getExportSnapshot = useCallback(
    (): WorkspaceTodosExport => ({
      projects: allProjects,
      sections: allSections,
      labels: allLabels,
      tasks: allTasks,
      ...(allSlots.length > 0 ? { slots: allSlots } : {}),
    }),
    [allLabels, allProjects, allSections, allSlots, allTasks]
  );

  const importProject = useCallback(
    (bundle: ProjectExportBundle) => {
      const next = prepareProjectImport(
        {
          projects: allProjects,
          sections: allSections,
          labels: allLabels,
          tasks: allTasks,
        },
        bundle
      );

      setAllProjects(next.state.projects);
      setAllSections(next.state.sections);
      setAllLabels(next.state.labels);
      setAllTasks(next.state.tasks);

      return {
        rootProject: next.rootProject,
        projectsCount: bundle.projects.length,
        tasksCount: bundle.tasks.length,
        labelsCount: bundle.labels.length,
      };
    },
    [allLabels, allProjects, allSections, allTasks]
  );

  const value = useMemo<TodosContextValue>(
    () => ({
      hydrated,
      hydratedRevision,
      projects,
      trashedProjects,
      sections,
      labels,
      tasks,
      activeTasks,
      slots: allSlots,
      inboxCount,
      todayCount,
      overdueCount,
      countByProject,
      getProject,
      getAnyProject,
      getTask,
      createProject,
      updateProject,
      moveProject,
      toggleProjectFavorite,
      moveProjectToTrash,
      restoreProjects,
      permanentlyDeleteProjects,
      createSection,
      updateSection,
      deleteSection,
      upsertLabel,
      renameLabel,
      deleteLabel,
      createTask,
      updateTask,
      duplicateTask,
      deleteTask,
      toggleTaskComplete,
      rescheduleTasks,
      moveTask,
      nestTaskAsSubtask,
      addComment,
      deleteComment,
      createSlot,
      updateSlot,
      deleteSlot,
      assignTaskToSlot,
      unassignTaskFromSlot,
      removeTaskFromDateSlots,
      quickAddRequest,
      openQuickAdd,
      closeQuickAdd,
      slotDialogRequest,
      openSlotDialog,
      closeSlotDialog,
      activeTaskModalId,
      openTaskModal,
      closeTaskModal,
      projectDialogRequest,
      openProjectDialog,
      closeProjectDialog,
      toast,
      dismissToast,
      getExportSnapshot,
      importProject,
    }),
    [
      hydrated,
      hydratedRevision,
      projects,
      trashedProjects,
      sections,
      labels,
      tasks,
      activeTasks,
      allSlots,
      inboxCount,
      todayCount,
      overdueCount,
      countByProject,
      getProject,
      getAnyProject,
      getTask,
      createProject,
      updateProject,
      moveProject,
      toggleProjectFavorite,
      moveProjectToTrash,
      restoreProjects,
      permanentlyDeleteProjects,
      createSection,
      updateSection,
      deleteSection,
      upsertLabel,
      renameLabel,
      deleteLabel,
      createTask,
      updateTask,
      duplicateTask,
      deleteTask,
      toggleTaskComplete,
      rescheduleTasks,
      moveTask,
      nestTaskAsSubtask,
      addComment,
      deleteComment,
      createSlot,
      updateSlot,
      deleteSlot,
      assignTaskToSlot,
      unassignTaskFromSlot,
      removeTaskFromDateSlots,
      quickAddRequest,
      openQuickAdd,
      closeQuickAdd,
      slotDialogRequest,
      openSlotDialog,
      closeSlotDialog,
      activeTaskModalId,
      openTaskModal,
      closeTaskModal,
      projectDialogRequest,
      openProjectDialog,
      closeProjectDialog,
      toast,
      dismissToast,
      getExportSnapshot,
      importProject,
    ]
  );

  return (
    <TodosContext.Provider value={value}>{children}</TodosContext.Provider>
  );
}

export function useTodos(): TodosContextValue {
  const ctx = useContext(TodosContext);
  if (!ctx) {
    throw new Error("useTodos must be used within a TodosProvider");
  }
  return ctx;
}
