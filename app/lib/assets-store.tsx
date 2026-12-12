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
import type { MoveTreeTarget } from "../components/sidebar/useSidebarTreeDrag";
import {
  type AssetAcquisition,
  type AssetInput,
  type AssetItem,
  type AssetProject,
  collectAssetProjectSubtree,
  normalizeAssetAcquisition,
  normalizeAssetData,
  normalizeAssetDate,
  normalizeAssetItem,
  normalizeAssetProject,
  repairAssetProjectHierarchy,
  todayDateKey,
} from "./assets-utils";
import type { WorkspaceAssetsExport } from "./docs-transfer";
import { createId } from "./docs-utils";
import { DEFAULT_CURRENCY } from "./finance-utils";
import { playSound } from "./sound-effects";
import { useWorkspaceServer } from "./workspace-server-store";

type ProjectPatch = Partial<
  Pick<AssetProject, "name" | "icon" | "description" | "cover">
>;

type AssetPatch = Partial<
  Pick<
    AssetItem,
    | "projectId"
    | "name"
    | "description"
    | "value"
    | "growthRate"
    | "growthPeriod"
    | "growthCustomDays"
    | "currency"
    | "data"
    | "acquisitions"
  >
>;

export type AssetDialogRequest =
  | { mode: "new"; projectId?: string }
  | { mode: "edit"; asset: AssetItem };

interface AssetsContextValue {
  hydrated: boolean;
  hydratedRevision: number;
  projects: AssetProject[];
  trashedProjects: AssetProject[];
  assets: AssetItem[];
  usedCurrencies: string[];
  getProjectCurrencies: (projectId?: string) => string[];
  getProject: (id: string) => AssetProject | undefined;
  getAnyProject: (id: string) => AssetProject | undefined;
  createProject: (parentId?: string, name?: string) => AssetProject;
  updateProject: (id: string, patch: ProjectPatch) => void;
  moveProject: (projectId: string, target: MoveTreeTarget) => boolean;
  moveProjectToTrash: (id: string) => void;
  restoreProjects: (ids: string[]) => number;
  permanentlyDeleteProjects: (ids: string[]) => {
    projects: number;
    assets: number;
  };
  getAsset: (id: string) => AssetItem | undefined;
  getAssetsForProject: (projectId: string) => AssetItem[];
  createAsset: (input: AssetInput) => AssetItem;
  updateAsset: (id: string, patch: AssetPatch) => void;
  deleteAsset: (id: string) => void;
  addAcquisition: (
    assetId: string,
    entry: { date: string; units: number; price?: number; note?: string }
  ) => AssetAcquisition | null;
  updateAcquisition: (
    assetId: string,
    acquisitionId: string,
    patch: { date?: string; units?: number; price?: number | null; note?: string }
  ) => void;
  deleteAcquisition: (assetId: string, acquisitionId: string) => void;
  assetDialog: AssetDialogRequest | null;
  openAssetDialog: (request: AssetDialogRequest) => void;
  closeAssetDialog: () => void;
  getExportSnapshot: () => WorkspaceAssetsExport;
}

const AssetsContext = createContext<AssetsContextValue | null>(null);

function normalizeState(raw?: WorkspaceAssetsExport | null): WorkspaceAssetsExport {
  const projects: AssetProject[] = [];
  const seenProj = new Set<string>();
  for (const p of raw?.projects ?? []) {
    const norm = normalizeAssetProject(p);
    if (!norm || seenProj.has(norm.id)) continue;
    seenProj.add(norm.id);
    projects.push(norm);
  }
  const repairedProjects = repairAssetProjectHierarchy(projects);
  const validProjectIds = new Set(repairedProjects.map((p) => p.id));

  const assets: AssetItem[] = [];
  const seenAssets = new Set<string>();
  for (const a of raw?.assets ?? []) {
    const norm = normalizeAssetItem(a);
    if (!norm || seenAssets.has(norm.id)) continue;
    if (!validProjectIds.has(norm.projectId)) continue;
    seenAssets.add(norm.id);
    assets.push(norm);
  }

  return { projects: repairedProjects, assets };
}

/** Provides asset projects and asset records synchronized with the server workspace store. */
export function AssetsProvider({ children }: { children: React.ReactNode }) {
  const { loaded, loadRevision, initialState } = useWorkspaceServer();

  const [state, setState] = useState<WorkspaceAssetsExport>(() =>
    normalizeState(initialState.assets)
  );
  const [hydratedRevision, setHydratedRevision] = useState(0);
  const [assetDialog, setAssetDialog] = useState<AssetDialogRequest | null>(null);

  const lastAppliedRevisionRef = useRef(0);
  useEffect(() => {
    if (!loaded || loadRevision === lastAppliedRevisionRef.current) return;
    lastAppliedRevisionRef.current = loadRevision;
    setState(normalizeState(initialState.assets));
    setHydratedRevision(loadRevision);
  }, [initialState.assets, loadRevision, loaded]);

  const hydrated = loaded && hydratedRevision === loadRevision;

  const projectsById = useMemo(
    () => new Map(state.projects.map((p) => [p.id, p])),
    [state.projects]
  );

  const activeProjectIds = useMemo(() => {
    const active = new Set<string>();
    for (const proj of state.projects) {
      let cur: AssetProject | undefined = proj;
      let trashed = false;
      const seen = new Set<string>();
      while (cur && !seen.has(cur.id)) {
        if (cur.trashedAt) {
          trashed = true;
          break;
        }
        seen.add(cur.id);
        cur = cur.parentId ? projectsById.get(cur.parentId) : undefined;
      }
      if (!trashed) active.add(proj.id);
    }
    return active;
  }, [projectsById, state.projects]);

  const projects = useMemo(
    () => state.projects.filter((p) => activeProjectIds.has(p.id)),
    [activeProjectIds, state.projects]
  );

  const trashedProjects = useMemo(
    () => state.projects.filter((p) => Boolean(p.trashedAt)),
    [state.projects]
  );

  const assets = useMemo(
    () => state.assets.filter((a) => activeProjectIds.has(a.projectId)),
    [activeProjectIds, state.assets]
  );

  const usedCurrencies = useMemo(() => {
    const counts = new Map<string, number>();
    for (const a of assets) {
      const cur = a.currency || DEFAULT_CURRENCY;
      counts.set(cur, (counts.get(cur) ?? 0) + 1);
    }
    return Array.from(counts.entries())
      .sort((a, b) => b[1] - a[1])
      .map(([c]) => c);
  }, [assets]);

  const getProjectCurrencies = useCallback(
    (projectId?: string) => {
      if (!projectId) return usedCurrencies;
      const subtree = collectAssetProjectSubtree(projects, projectId);
      const local = new Set<string>();
      for (const a of assets) {
        if (subtree.has(a.projectId)) {
          local.add(a.currency || DEFAULT_CURRENCY);
        }
      }
      const rest = usedCurrencies.filter((c) => !local.has(c));
      return [...local, ...rest];
    },
    [assets, projects, usedCurrencies]
  );

  const getProject = useCallback(
    (id: string) => projects.find((p) => p.id === id),
    [projects]
  );

  const getAnyProject = useCallback(
    (id: string) => projectsById.get(id),
    [projectsById]
  );

  const createProject = useCallback(
    (parentId?: string, name = ""): AssetProject => {
      const now = new Date().toISOString();
      const proj: AssetProject = {
        id: createId(),
        name,
        ...(parentId ? { parentId } : {}),
        createdAt: now,
      };
      setState((prev) => ({
        ...prev,
        projects: repairAssetProjectHierarchy([...prev.projects, proj]),
      }));
      playSound("add");
      return proj;
    },
    []
  );

  const updateProject = useCallback((id: string, patch: ProjectPatch) => {
    setState((prev) => ({
      ...prev,
      projects: prev.projects.map((p) => {
        if (p.id !== id) return p;
        const next: AssetProject = { ...p };
        if ("name" in patch && patch.name !== undefined) next.name = patch.name;
        if ("icon" in patch) {
          if (patch.icon) next.icon = patch.icon;
          else delete next.icon;
        }
        if ("description" in patch) {
          if (patch.description) next.description = patch.description;
          else delete next.description;
        }
        if ("cover" in patch) {
          if (patch.cover) next.cover = patch.cover;
          else delete next.cover;
        }
        return next;
      }),
    }));
  }, []);

  const moveProject = useCallback(
    (projectId: string, target: MoveTreeTarget): boolean => {
      let moved = false;
      setState((prev) => {
        const current = prev.projects.find((p) => p.id === projectId);
        if (!current) return prev;
        const subtree = collectAssetProjectSubtree(prev.projects, projectId);
        if (target.type === "item" && subtree.has(target.targetId)) {
          return prev;
        }

        const without = prev.projects.filter((p) => p.id !== projectId);
        let nextParentId: string | undefined;
        let insertIndex = without.length;

        if (target.type === "root") {
          nextParentId = undefined;
          insertIndex = target.position === "start" ? 0 : without.length;
        } else {
          const targetIdx = without.findIndex((p) => p.id === target.targetId);
          if (targetIdx === -1) return prev;
          const targetProj = without[targetIdx];
          if (target.placement === "inside") {
            nextParentId = targetProj.id;
            insertIndex = targetIdx + 1;
          } else {
            nextParentId = targetProj.parentId;
            insertIndex =
              target.placement === "before" ? targetIdx : targetIdx + 1;
          }
        }

        const updated: AssetProject = { ...current };
        if (nextParentId) updated.parentId = nextParentId;
        else delete updated.parentId;

        const nextList = [
          ...without.slice(0, insertIndex),
          updated,
          ...without.slice(insertIndex),
        ];
        moved = true;
        return {
          ...prev,
          projects: repairAssetProjectHierarchy(nextList),
        };
      });
      return moved;
    },
    []
  );

  const moveProjectToTrash = useCallback((id: string) => {
    const now = new Date().toISOString();
    setState((prev) => ({
      ...prev,
      projects: prev.projects.map((p) =>
        p.id === id ? { ...p, trashedAt: p.trashedAt ?? now } : p
      ),
    }));
    playSound("trash");
  }, []);

  const restoreProjects = useCallback((ids: string[]): number => {
    const idSet = new Set(ids);
    let restored = 0;
    setState((prev) => ({
      ...prev,
      projects: prev.projects.map((p) => {
        if (!idSet.has(p.id) || !p.trashedAt) return p;
        restored += 1;
        const copy = { ...p };
        delete copy.trashedAt;
        return copy;
      }),
    }));
    return restored;
  }, []);

  const permanentlyDeleteProjects = useCallback((ids: string[]) => {
    let deletedProjects = 0;
    let deletedAssets = 0;
    setState((prev) => {
      const toDelete = new Set<string>();
      for (const id of ids) {
        for (const subId of collectAssetProjectSubtree(prev.projects, id)) {
          toDelete.add(subId);
        }
      }
      const nextProjects = prev.projects.filter((p) => {
        if (toDelete.has(p.id)) {
          deletedProjects += 1;
          return false;
        }
        return true;
      });
      const nextAssets = prev.assets.filter((a) => {
        if (toDelete.has(a.projectId)) {
          deletedAssets += 1;
          return false;
        }
        return true;
      });
      return { projects: nextProjects, assets: nextAssets };
    });
    return { projects: deletedProjects, assets: deletedAssets };
  }, []);

  const getAsset = useCallback(
    (id: string) => assets.find((a) => a.id === id),
    [assets]
  );

  const getAssetsForProject = useCallback(
    (projectId: string) => assets.filter((a) => a.projectId === projectId),
    [assets]
  );

  const createAsset = useCallback((input: AssetInput): AssetItem => {
    const now = new Date().toISOString();
    const initialUnits =
      typeof input.initialUnits === "number" && Number.isFinite(input.initialUnits)
        ? input.initialUnits
        : 1;
    const initialDate = normalizeAssetDate(input.initialDate, todayDateKey());

    const acquisitions: AssetAcquisition[] =
      input.acquisitions && input.acquisitions.length > 0
        ? input.acquisitions
            .map((a) => normalizeAssetAcquisition(a))
            .filter((a): a is AssetAcquisition => a !== null)
        : [
            {
              id: createId(),
              date: initialDate,
              units: initialUnits,
              note: "Initial acquisition",
            },
          ];

    const growthRate =
      typeof input.growthRate === "number" &&
      Number.isFinite(input.growthRate) &&
      input.growthRate !== 0
        ? input.growthRate
        : undefined;

    const growthPeriod = input.growthPeriod;
    const growthCustomDays =
      growthPeriod === "custom" &&
      typeof input.growthCustomDays === "number" &&
      Number.isFinite(input.growthCustomDays) &&
      input.growthCustomDays >= 1
        ? Math.round(input.growthCustomDays)
        : undefined;

    const asset: AssetItem = {
      id: createId(),
      projectId: input.projectId,
      name: input.name.trim(),
      description: (input.description ?? "").trim(),
      value:
        typeof input.value === "number" &&
        Number.isFinite(input.value) &&
        input.value >= 0
          ? input.value
          : 0,
      ...(growthRate !== undefined ? { growthRate } : {}),
      ...(growthPeriod ? { growthPeriod } : {}),
      ...(growthCustomDays !== undefined ? { growthCustomDays } : {}),
      currency: (input.currency || DEFAULT_CURRENCY).trim().toUpperCase(),
      data: normalizeAssetData(input.data),
      acquisitions,
      createdAt: now,
      updatedAt: now,
    };

    setState((prev) => ({
      ...prev,
      assets: [asset, ...prev.assets],
    }));
    playSound("add");
    return asset;
  }, []);

  const updateAsset = useCallback((id: string, patch: AssetPatch) => {
    const now = new Date().toISOString();
    setState((prev) => ({
      ...prev,
      assets: prev.assets.map((a) => {
        if (a.id !== id) return a;
        const next: AssetItem = {
          ...a,
          ...(patch.projectId !== undefined ? { projectId: patch.projectId } : {}),
          ...(patch.name !== undefined ? { name: patch.name } : {}),
          ...(patch.description !== undefined
            ? { description: patch.description }
            : {}),
          ...(patch.value !== undefined
            ? {
                value:
                  Number.isFinite(patch.value) && patch.value >= 0
                    ? patch.value
                    : 0,
              }
            : {}),
          ...(patch.currency !== undefined
            ? { currency: patch.currency.trim().toUpperCase() || DEFAULT_CURRENCY }
            : {}),
          ...(patch.data !== undefined
            ? { data: normalizeAssetData(patch.data) }
            : {}),
          ...(patch.acquisitions !== undefined
            ? {
                acquisitions: patch.acquisitions
                  .map((item) => normalizeAssetAcquisition(item))
                  .filter((item): item is AssetAcquisition => item !== null),
              }
            : {}),
          updatedAt: now,
        };
        if ("growthRate" in patch) {
          if (
            typeof patch.growthRate === "number" &&
            Number.isFinite(patch.growthRate) &&
            patch.growthRate !== 0
          ) {
            next.growthRate = patch.growthRate;
          } else {
            delete next.growthRate;
          }
        }
        if ("growthPeriod" in patch) {
          if (patch.growthPeriod) next.growthPeriod = patch.growthPeriod;
          else delete next.growthPeriod;
        }
        if ("growthCustomDays" in patch) {
          if (
            next.growthPeriod === "custom" &&
            typeof patch.growthCustomDays === "number" &&
            Number.isFinite(patch.growthCustomDays) &&
            patch.growthCustomDays >= 1
          ) {
            next.growthCustomDays = Math.round(patch.growthCustomDays);
          } else {
            delete next.growthCustomDays;
          }
        }
        return next;
      }),
    }));
  }, []);

  const deleteAsset = useCallback((id: string) => {
    setState((prev) => ({
      ...prev,
      assets: prev.assets.filter((a) => a.id !== id),
    }));
    playSound("trash");
  }, []);

  const addAcquisition = useCallback(
    (
      assetId: string,
      entry: { date: string; units: number; price?: number; note?: string }
    ): AssetAcquisition | null => {
      if (!Number.isFinite(entry.units)) return null;
      const acq: AssetAcquisition = {
        id: createId(),
        date: normalizeAssetDate(entry.date, todayDateKey()),
        units: entry.units,
        ...(typeof entry.price === "number" &&
        Number.isFinite(entry.price) &&
        entry.price >= 0
          ? { price: entry.price }
          : {}),
        ...(entry.note?.trim() ? { note: entry.note.trim() } : {}),
      };
      const now = new Date().toISOString();
      setState((prev) => ({
        ...prev,
        assets: prev.assets.map((a) =>
          a.id === assetId
            ? { ...a, acquisitions: [acq, ...a.acquisitions], updatedAt: now }
            : a
        ),
      }));
      playSound("add");
      return acq;
    },
    []
  );

  const updateAcquisition = useCallback(
    (
      assetId: string,
      acquisitionId: string,
      patch: {
        date?: string;
        units?: number;
        price?: number | null;
        note?: string;
      }
    ) => {
      const now = new Date().toISOString();
      setState((prev) => ({
        ...prev,
        assets: prev.assets.map((a) => {
          if (a.id !== assetId) return a;
          return {
            ...a,
            acquisitions: a.acquisitions.map((acq) => {
              if (acq.id !== acquisitionId) return acq;
              const next: AssetAcquisition = {
                ...acq,
                ...(patch.date !== undefined
                  ? { date: normalizeAssetDate(patch.date, acq.date) }
                  : {}),
                ...(patch.units !== undefined && Number.isFinite(patch.units)
                  ? { units: patch.units }
                  : {}),
              };
              if ("price" in patch) {
                if (
                  typeof patch.price === "number" &&
                  Number.isFinite(patch.price) &&
                  patch.price >= 0
                ) {
                  next.price = patch.price;
                } else {
                  delete next.price;
                }
              }
              if ("note" in patch) {
                if (patch.note?.trim()) next.note = patch.note.trim();
                else delete next.note;
              }
              return next;
            }),
            updatedAt: now,
          };
        }),
      }));
    },
    []
  );

  const deleteAcquisition = useCallback(
    (assetId: string, acquisitionId: string) => {
      const now = new Date().toISOString();
      setState((prev) => ({
        ...prev,
        assets: prev.assets.map((a) =>
          a.id === assetId
            ? {
                ...a,
                acquisitions: a.acquisitions.filter(
                  (acq) => acq.id !== acquisitionId
                ),
                updatedAt: now,
              }
            : a
        ),
      }));
      playSound("trash");
    },
    []
  );

  const openAssetDialog = useCallback((request: AssetDialogRequest) => {
    setAssetDialog(request);
  }, []);

  const closeAssetDialog = useCallback(() => {
    setAssetDialog(null);
  }, []);

  const getExportSnapshot = useCallback(
    (): WorkspaceAssetsExport => ({
      projects: state.projects,
      assets: state.assets,
    }),
    [state.assets, state.projects]
  );

  const value = useMemo<AssetsContextValue>(
    () => ({
      hydrated,
      hydratedRevision,
      projects,
      trashedProjects,
      assets,
      usedCurrencies,
      getProjectCurrencies,
      getProject,
      getAnyProject,
      createProject,
      updateProject,
      moveProject,
      moveProjectToTrash,
      restoreProjects,
      permanentlyDeleteProjects,
      getAsset,
      getAssetsForProject,
      createAsset,
      updateAsset,
      deleteAsset,
      addAcquisition,
      updateAcquisition,
      deleteAcquisition,
      assetDialog,
      openAssetDialog,
      closeAssetDialog,
      getExportSnapshot,
    }),
    [
      hydrated,
      hydratedRevision,
      projects,
      trashedProjects,
      assets,
      usedCurrencies,
      getProjectCurrencies,
      getProject,
      getAnyProject,
      createProject,
      updateProject,
      moveProject,
      moveProjectToTrash,
      restoreProjects,
      permanentlyDeleteProjects,
      getAsset,
      getAssetsForProject,
      createAsset,
      updateAsset,
      deleteAsset,
      addAcquisition,
      updateAcquisition,
      deleteAcquisition,
      assetDialog,
      openAssetDialog,
      closeAssetDialog,
      getExportSnapshot,
    ]
  );

  return (
    <AssetsContext.Provider value={value}>{children}</AssetsContext.Provider>
  );
}

export function useAssets(): AssetsContextValue {
  const ctx = useContext(AssetsContext);
  if (!ctx) {
    throw new Error("useAssets must be used inside AssetsProvider");
  }
  return ctx;
}
