"use client";

import { useCallback, useEffect, useMemo, useRef } from "react";
import { useAgent } from "../lib/agent-store";
import { useDocs } from "../lib/docs-store";
import {
  WORKSPACE_EXPORT_FORMAT,
  WORKSPACE_EXPORT_SCHEMA_VERSION,
} from "../lib/docs-transfer";
import { useFinance } from "../lib/finance-store";
import { useTodos } from "../lib/todos-store";
import { useWorkspaceServer } from "../lib/workspace-server-store";
import type {
  DomainVersions,
  ServerWorkspaceState,
  WorkspaceDomain,
} from "../lib/workspace-store-types";

const AUTOSAVE_DEBOUNCE_MS = 500;
const KEEPALIVE_MAX_BYTES = 55_000;
const ALL_DOMAINS: readonly WorkspaceDomain[] = [
  "docs",
  "finance",
  "todos",
  "agent",
];

type DomainSnapshots = Record<WorkspaceDomain, string>;

interface DomainRawPayloads {
  docs: { docs: unknown; databases: unknown };
  finance: unknown;
  todos: unknown;
  agent: unknown;
}

interface QueuedSave {
  domains: WorkspaceDomain[];
  domainSnapshots: DomainSnapshots;
  payloads: DomainRawPayloads;
  isMigration: boolean;
  keepalive: boolean;
  force: boolean;
}

function getDirtyDomains(
  current: DomainSnapshots,
  baseline: DomainSnapshots | null
): WorkspaceDomain[] {
  if (!baseline) return [...ALL_DOMAINS];
  const dirty: WorkspaceDomain[] = [];
  for (const domain of ALL_DOMAINS) {
    if (current[domain] !== baseline[domain]) {
      dirty.push(domain);
    }
  }
  return dirty;
}

/** Watches all workspace domain stores and sends conflict-safe, per-domain dirty patch saves to `POST /data/save`. */
export function DebouncedAutoSave() {
  const {
    loaded,
    loadRevision,
    getClientId,
    serverVersion,
    serverDomainVersions,
    canSave,
    needsInitialUpload,
    conflictState,
    markInitialUploadDone,
    reportSaveStatus,
    applySavedMeta,
    reportConflict,
    clearConflict,
    applyServerSnapshot,
    setSyncBusyChecker,
    reloadFromServer,
  } = useWorkspaceServer();

  const { hydratedRevision: docsRev, getExportSnapshot: getDocsSnapshot } =
    useDocs();
  const { hydratedRevision: finRev, getExportSnapshot: getFinanceSnapshot } =
    useFinance();
  const { hydratedRevision: todosRev, getExportSnapshot: getTodosSnapshot } =
    useTodos();
  const {
    hydratedRevision: agentRev,
    agents: agentProfiles,
    config: agentConfig,
    sessions: agentSessions,
    isStreaming,
  } = useAgent();

  const allSyncedToRevision =
    loaded &&
    loadRevision > 0 &&
    docsRev === loadRevision &&
    finRev === loadRevision &&
    todosRev === loadRevision &&
    agentRev === loadRevision;

  const { domainSnapshots, domainPayloads } = useMemo(() => {
    const docsSnap = getDocsSnapshot();
    const financeSnap = getFinanceSnapshot();
    const todosSnap = getTodosSnapshot();
    const defaultAgent =
      agentProfiles.find((a) => a.isDefault) ?? agentProfiles[0] ?? agentConfig;
    const agentSnap = {
      config: defaultAgent,
      agents: agentProfiles,
      sessions: agentSessions,
    };

    const payloads: DomainRawPayloads = {
      docs: { docs: docsSnap.docs, databases: docsSnap.databases },
      finance: financeSnap,
      todos: todosSnap,
      agent: agentSnap,
    };

    const snapshots: DomainSnapshots = {
      docs: JSON.stringify(payloads.docs),
      finance: JSON.stringify(payloads.finance),
      todos: JSON.stringify(payloads.todos),
      agent: JSON.stringify(payloads.agent),
    };

    return { domainSnapshots: snapshots, domainPayloads: payloads };
  }, [
    agentConfig,
    agentProfiles,
    agentSessions,
    getDocsSnapshot,
    getFinanceSnapshot,
    getTodosSnapshot,
  ]);

  const baselineRevisionRef = useRef(0);
  const lastSavedDomainsRef = useRef<DomainSnapshots | null>(null);
  const debounceTimerRef = useRef<number | null>(null);
  const inFlightRef = useRef<Promise<void> | null>(null);
  const queuedSaveRef = useRef<QueuedSave | null>(null);
  const serverMetaRef = useRef({
    version: serverVersion,
    domainVersions: serverDomainVersions,
  });

  useEffect(() => {
    serverMetaRef.current = {
      version: serverVersion,
      domainVersions: serverDomainVersions,
    };
  }, [serverDomainVersions, serverVersion]);

  const latestStateRef = useRef({
    allSyncedToRevision: false,
    canSave: false,
    isStreaming: false,
    needsInitialUpload: false,
    conflictOpen: false,
    domainSnapshots,
    domainPayloads,
    loadRevision: 0,
  });

  useEffect(() => {
    latestStateRef.current = {
      allSyncedToRevision,
      canSave,
      isStreaming,
      needsInitialUpload,
      conflictOpen: conflictState !== null,
      domainSnapshots,
      domainPayloads,
      loadRevision,
    };
  }, [
    allSyncedToRevision,
    canSave,
    conflictState,
    domainPayloads,
    domainSnapshots,
    isStreaming,
    loadRevision,
    needsInitialUpload,
  ]);

  // Let WorkspaceServerProvider know if this tab has unsaved local edits or is busy before auto-syncing.
  useEffect(() => {
    setSyncBusyChecker(() => {
      const snap = latestStateRef.current;
      if (snap.isStreaming || snap.conflictOpen) return true;
      if (inFlightRef.current !== null || queuedSaveRef.current !== null) {
        return true;
      }
      if (!snap.allSyncedToRevision) return false;
      if (baselineRevisionRef.current !== snap.loadRevision) return false;
      const dirty = getDirtyDomains(
        snap.domainSnapshots,
        lastSavedDomainsRef.current
      );
      return dirty.length > 0;
    });

    return () => setSyncBusyChecker(null);
  }, [setSyncBusyChecker]);

  const startOrQueueSave = useCallback(
    (item: QueuedSave) => {
      if (inFlightRef.current) {
        const prev = queuedSaveRef.current;
        const mergedDomains = Array.from(
          new Set([...(prev?.domains ?? []), ...item.domains])
        );
        queuedSaveRef.current = {
          domains: mergedDomains,
          domainSnapshots: item.domainSnapshots,
          payloads: item.payloads,
          isMigration: item.isMigration || Boolean(prev?.isMigration),
          keepalive: item.keepalive,
          force: item.force || Boolean(prev?.force),
        };
        return;
      }

      const run = (async () => {
        reportSaveStatus("saving");
        let current: QueuedSave | null = item;

        while (current !== null) {
          try {
            const baseVersion = serverMetaRef.current.version;
            const baseDomainVersions = {
              ...serverMetaRef.current.domainVersions,
            };

            const bodyObj: Record<string, unknown> = {
              format: WORKSPACE_EXPORT_FORMAT,
              schemaVersion: WORKSPACE_EXPORT_SCHEMA_VERSION,
              baseVersion,
              baseDomainVersions,
              dirtyDomains: current.domains,
              clientId: getClientId(),
              ...(current.force ? { force: true } : {}),
            };

            for (const domain of current.domains) {
              if (domain === "docs") {
                bodyObj.docs = current.payloads.docs.docs;
                bodyObj.databases = current.payloads.docs.databases;
              } else if (domain === "finance") {
                bodyObj.finance = current.payloads.finance;
              } else if (domain === "todos") {
                bodyObj.todos = current.payloads.todos;
              } else if (domain === "agent") {
                bodyObj.agent = current.payloads.agent;
              }
            }

            const bodyJson = JSON.stringify(bodyObj);
            const allowKeepalive =
              current.keepalive &&
              new Blob([bodyJson]).size <= KEEPALIVE_MAX_BYTES;

            const response = await fetch("/data/save", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: bodyJson,
              ...(allowKeepalive ? { keepalive: true } : {}),
            });

            if (response.status === 409) {
              const conflictBody = (await response.json()) as {
                error?: string;
                conflictDomains?: WorkspaceDomain[];
                latestState?: ServerWorkspaceState;
              };
              queuedSaveRef.current = null;
              if (conflictBody.latestState) {
                reportConflict({
                  conflictDomains:
                    conflictBody.conflictDomains ?? current.domains,
                  message:
                    conflictBody.error ??
                    "Newer changes exist on the server. Reload latest or overwrite.",
                  latestState: conflictBody.latestState,
                });
              } else {
                reportSaveStatus("error", {
                  error:
                    conflictBody.error ??
                    "Save conflict detected. Reload to sync.",
                });
              }
              current = null;
              continue;
            }

            if (!response.ok) {
              let errText = `Save failed (HTTP ${response.status})`;
              try {
                const body = (await response.json()) as { error?: unknown };
                if (typeof body.error === "string" && body.error) {
                  errText = body.error;
                }
              } catch {
                // Ignore non-JSON error body
              }
              throw new Error(errText);
            }

            const result = (await response.json()) as {
              version?: number;
              domainVersions?: DomainVersions;
              updatedAt?: string;
              changedDomains?: WorkspaceDomain[];
            };

            const nextSaved = {
              ...(lastSavedDomainsRef.current ?? current.domainSnapshots),
            };
            for (const domain of current.domains) {
              nextSaved[domain] = current.domainSnapshots[domain];
            }
            lastSavedDomainsRef.current = nextSaved;

            const savedVersion =
              typeof result.version === "number"
                ? result.version
                : baseVersion + 1;
            const savedDomainVersions: DomainVersions =
              result.domainVersions ?? {
                ...baseDomainVersions,
                ...Object.fromEntries(
                  current.domains.map((d) => [d, savedVersion])
                ),
              };
            const savedUpdatedAt =
              result.updatedAt ?? new Date().toISOString();

            // Detect if another tab updated an unrelated domain while we saved
            const otherDomainAdvanced = ALL_DOMAINS.some(
              (d) =>
                !current!.domains.includes(d) &&
                savedDomainVersions[d] > baseDomainVersions[d]
            );

            serverMetaRef.current = {
              version: savedVersion,
              domainVersions: savedDomainVersions,
            };
            applySavedMeta({
              version: savedVersion,
              domainVersions: savedDomainVersions,
              updatedAt: savedUpdatedAt,
              changedDomains: current.domains,
            });

            if (current.isMigration) {
              markInitialUploadDone();
            }

            const queued = queuedSaveRef.current;
            if (queued) {
              const remainingDirty = getDirtyDomains(
                queued.domainSnapshots,
                lastSavedDomainsRef.current
              );
              queuedSaveRef.current = null;
              if (remainingDirty.length > 0 || queued.force) {
                current = {
                  ...queued,
                  domains:
                    remainingDirty.length > 0 ? remainingDirty : queued.domains,
                };
                continue;
              }
            }

            queuedSaveRef.current = null;
            reportSaveStatus("saved", {
              updatedAt: savedUpdatedAt,
              error: null,
            });
            current = null;

            // Pull the other tab's changes for untouched domains automatically
            if (otherDomainAdvanced) {
              void reloadFromServer();
            }
          } catch (error) {
            queuedSaveRef.current = null;
            const message =
              error instanceof Error
                ? error.message
                : "Failed to save workspace";
            reportSaveStatus("error", { error: message });
            current = null;
          }
        }
      })();

      inFlightRef.current = run;
      void run.finally(() => {
        if (inFlightRef.current === run) {
          inFlightRef.current = null;
        }
      });
    },
    [
      applySavedMeta,
      getClientId,
      markInitialUploadDone,
      reloadFromServer,
      reportConflict,
      reportSaveStatus,
    ]
  );

  useEffect(() => {
    if (!allSyncedToRevision) return;

    if (baselineRevisionRef.current !== loadRevision) {
      baselineRevisionRef.current = loadRevision;
      if (needsInitialUpload && canSave) {
        startOrQueueSave({
          domains: [...ALL_DOMAINS],
          domainSnapshots,
          payloads: domainPayloads,
          isMigration: true,
          keepalive: false,
          force: true,
        });
      } else {
        lastSavedDomainsRef.current = { ...domainSnapshots };
      }
      return;
    }

    if (!canSave || isStreaming || conflictState !== null) return;

    const dirtyDomains = getDirtyDomains(
      domainSnapshots,
      lastSavedDomainsRef.current
    );
    if (dirtyDomains.length === 0) return;

    if (debounceTimerRef.current !== null) {
      window.clearTimeout(debounceTimerRef.current);
    }
    debounceTimerRef.current = window.setTimeout(() => {
      debounceTimerRef.current = null;
      startOrQueueSave({
        domains: dirtyDomains,
        domainSnapshots,
        payloads: domainPayloads,
        isMigration: false,
        keepalive: false,
        force: false,
      });
    }, AUTOSAVE_DEBOUNCE_MS);

    return () => {
      if (debounceTimerRef.current !== null) {
        window.clearTimeout(debounceTimerRef.current);
        debounceTimerRef.current = null;
      }
    };
  }, [
    allSyncedToRevision,
    canSave,
    conflictState,
    domainPayloads,
    domainSnapshots,
    isStreaming,
    loadRevision,
    needsInitialUpload,
    startOrQueueSave,
  ]);

  useEffect(() => {
    const flushPendingSave = () => {
      const snap = latestStateRef.current;
      if (!snap.allSyncedToRevision || !snap.canSave || snap.conflictOpen) {
        return;
      }
      if (baselineRevisionRef.current !== snap.loadRevision) return;
      const dirtyDomains = getDirtyDomains(
        snap.domainSnapshots,
        lastSavedDomainsRef.current
      );
      if (dirtyDomains.length === 0) return;

      if (debounceTimerRef.current !== null) {
        window.clearTimeout(debounceTimerRef.current);
        debounceTimerRef.current = null;
      }
      startOrQueueSave({
        domains: dirtyDomains,
        domainSnapshots: snap.domainSnapshots,
        payloads: snap.domainPayloads,
        isMigration: snap.needsInitialUpload,
        keepalive: true,
        force: false,
      });
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState === "hidden") {
        flushPendingSave();
      }
    };

    window.addEventListener("pagehide", flushPendingSave);
    document.addEventListener("visibilitychange", handleVisibilityChange);
    return () => {
      window.removeEventListener("pagehide", flushPendingSave);
      document.removeEventListener("visibilitychange", handleVisibilityChange);
    };
  }, [startOrQueueSave]);

  const handleLoadLatest = useCallback(() => {
    if (!conflictState) return;
    applyServerSnapshot(conflictState.latestState);
  }, [applyServerSnapshot, conflictState]);

  const handleForceOverwrite = useCallback(() => {
    if (!conflictState) return;
    const snap = latestStateRef.current;
    const domainsToForce =
      conflictState.conflictDomains.length > 0
        ? conflictState.conflictDomains
        : getDirtyDomains(snap.domainSnapshots, lastSavedDomainsRef.current);
    clearConflict();
    if (domainsToForce.length === 0) return;
    startOrQueueSave({
      domains: domainsToForce,
      domainSnapshots: snap.domainSnapshots,
      payloads: snap.domainPayloads,
      isMigration: false,
      keepalive: false,
      force: true,
    });
  }, [clearConflict, conflictState, startOrQueueSave]);

  if (!conflictState) {
    return null;
  }

  return (
    <div
      role="alert"
      className="fixed bottom-4 left-1/2 z-50 flex w-[min(36rem,calc(100vw-2rem))] -translate-x-1/2 flex-wrap items-center justify-between gap-3 rounded-xl border border-danger/40 bg-surface px-4 py-3 text-xs text-foreground shadow-lg"
    >
      <div className="min-w-0 flex-1">
        <p className="font-semibold text-danger">
          Save paused to prevent overwrite
        </p>
        <p className="mt-0.5 text-muted">
          Another window updated{" "}
          <strong className="text-foreground">
            {conflictState.conflictDomains.join(", ")}
          </strong>{" "}
          while you were editing.
        </p>
      </div>
      <div className="flex shrink-0 items-center gap-2">
        <button
          type="button"
          onClick={handleLoadLatest}
          className="primary rounded-md px-3 py-1.5 text-xs font-medium transition-opacity hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
        >
          Load latest
        </button>
        <button
          type="button"
          onClick={handleForceOverwrite}
          className="secondary rounded-md px-3 py-1.5 text-xs font-medium transition-opacity hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
        >
          Keep mine
        </button>
      </div>
    </div>
  );
}
