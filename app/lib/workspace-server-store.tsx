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
import { DATABASES_STORAGE_KEY, STORAGE_KEY } from "./docs-storage";
import { FINANCE_STORAGE_KEY } from "./finance-utils";
import { TODOS_STORAGE_KEY } from "./todos-utils";
import {
  createEmptyWorkspaceState,
  type DomainVersions,
  isWorkspaceStateEmpty,
  normalizeDomainVersions,
  normalizeServerWorkspaceState,
  type ServerWorkspaceState,
  type WorkspaceDomain,
} from "./workspace-store-types";

const LEGACY_HERMES_CONFIG_KEY = "maa-hermes-config-v1";
const LEGACY_HERMES_SESSIONS_KEY = "maa-hermes-sessions-v1";
export const SERVER_MIGRATED_FLAG_KEY = "maa-server-migrated-v1";
const BROADCAST_CHANNEL_NAME = "maa-workspace-sync";

export type SaveStatus = "idle" | "saving" | "saved" | "error" | "conflict";

export interface SaveConflictState {
  conflictDomains: WorkspaceDomain[];
  message: string;
  latestState: ServerWorkspaceState;
}

export interface WorkspaceServerContextValue {
  loaded: boolean;
  loadRevision: number;
  initialState: ServerWorkspaceState;
  getClientId: () => string;
  serverVersion: number;
  serverDomainVersions: DomainVersions;
  canSave: boolean;
  needsInitialUpload: boolean;
  loadError: string | null;
  saveStatus: SaveStatus;
  saveError: string | null;
  lastSavedAt: string | null;
  conflictState: SaveConflictState | null;
  markInitialUploadDone: () => void;
  reportSaveStatus: (
    status: SaveStatus,
    opts?: { updatedAt?: string; error?: string | null }
  ) => void;
  applySavedMeta: (meta: {
    version: number;
    domainVersions: DomainVersions;
    updatedAt: string;
    changedDomains?: WorkspaceDomain[];
  }) => void;
  reportConflict: (conflict: SaveConflictState) => void;
  clearConflict: () => void;
  applyServerSnapshot: (state: ServerWorkspaceState) => void;
  setSyncBusyChecker: (checker: (() => boolean) | null) => void;
  reloadFromServer: () => Promise<boolean>;
}

interface FetchedServerWorkspaceResult {
  initialState: ServerWorkspaceState;
  shouldUploadLegacy: boolean;
  version: number;
  domainVersions: DomainVersions;
  updatedAt: string;
}

function createClientId(): string {
  if (
    typeof crypto !== "undefined" &&
    typeof crypto.randomUUID === "function"
  ) {
    return crypto.randomUUID();
  }
  return `tab-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

async function fetchAndPrepareServerState(): Promise<FetchedServerWorkspaceResult> {
  const response = await fetch("/data/state", { cache: "no-store" });
  if (response.status === 401) {
    if (typeof window !== "undefined") {
      const next = `${window.location.pathname}${window.location.search}`;
      const loginUrl =
        next && next !== "/"
          ? `/login?next=${encodeURIComponent(next)}`
          : "/login";
      window.location.replace(loginUrl);
    }
    throw new Error("Authentication required");
  }
  if (!response.ok) {
    let errText = `Server returned HTTP ${response.status}`;
    try {
      const errJson = (await response.json()) as { error?: unknown };
      if (typeof errJson.error === "string" && errJson.error) {
        errText = errJson.error;
      }
    } catch {
      // Ignore invalid error body
    }
    throw new Error(errText);
  }

  const rawJson: unknown = await response.json();
  const serverState = normalizeServerWorkspaceState(rawJson);
  let nextState = serverState;
  let shouldUploadLegacy = false;

  let alreadyMigrated = false;
  try {
    alreadyMigrated =
      localStorage.getItem(SERVER_MIGRATED_FLAG_KEY) === "1";
  } catch {
    alreadyMigrated = false;
  }

  if (isWorkspaceStateEmpty(serverState) && !alreadyMigrated) {
    const legacy = readLegacyLocalStorageWorkspace();
    if (legacy && !isWorkspaceStateEmpty(legacy)) {
      nextState = {
        ...legacy,
        version: serverState.version,
        domainVersions: serverState.domainVersions,
      };
      shouldUploadLegacy = true;
    }
  } else if (!isWorkspaceStateEmpty(serverState) && !alreadyMigrated) {
    try {
      localStorage.setItem(SERVER_MIGRATED_FLAG_KEY, "1");
    } catch {
      // Ignore storage access errors
    }
  }

  return {
    initialState: nextState,
    shouldUploadLegacy,
    version: serverState.version,
    domainVersions: serverState.domainVersions,
    updatedAt: serverState.updatedAt,
  };
}

const WorkspaceServerContext =
  createContext<WorkspaceServerContextValue | null>(null);

function safeParseJson(raw: string | null): unknown {
  if (!raw) return undefined;
  try {
    return JSON.parse(raw);
  } catch {
    return undefined;
  }
}

/** Reads legacy per-browser `localStorage` workspace keys to migrate once onto `data/store.json`. */
export function readLegacyLocalStorageWorkspace(): ServerWorkspaceState | null {
  if (typeof window === "undefined") return null;

  try {
    const rawDocs = safeParseJson(localStorage.getItem(STORAGE_KEY));
    const rawDbs = safeParseJson(localStorage.getItem(DATABASES_STORAGE_KEY));
    const rawFinance = safeParseJson(localStorage.getItem(FINANCE_STORAGE_KEY));
    const rawTodos = safeParseJson(localStorage.getItem(TODOS_STORAGE_KEY));
    const rawAgentConfig = safeParseJson(
      localStorage.getItem(LEGACY_HERMES_CONFIG_KEY)
    );
    const rawAgentSessions = safeParseJson(
      localStorage.getItem(LEGACY_HERMES_SESSIONS_KEY)
    );

    const hasAnyKey =
      rawDocs !== undefined ||
      rawDbs !== undefined ||
      rawFinance !== undefined ||
      rawTodos !== undefined ||
      rawAgentConfig !== undefined ||
      rawAgentSessions !== undefined;

    if (!hasAnyKey) return null;

    return normalizeServerWorkspaceState({
      docs: rawDocs,
      databases: rawDbs,
      finance: rawFinance,
      todos: rawTodos,
      agent: {
        config: rawAgentConfig,
        sessions: rawAgentSessions,
      },
    });
  } catch {
    return null;
  }
}

/** Loads shared workspace state from `GET /data/state`, syncs live via SSE + BroadcastChannel, and tracks save conflicts. */
export function WorkspaceServerProvider({
  children,
}: {
  children: React.ReactNode;
}) {
  const clientIdRef = useRef<string>("");
  const getClientId = useCallback((): string => {
    if (!clientIdRef.current) {
      clientIdRef.current = createClientId();
    }
    return clientIdRef.current;
  }, []);
  const [loaded, setLoaded] = useState(false);
  const [loadRevision, setLoadRevision] = useState(0);
  const [initialState, setInitialState] = useState<ServerWorkspaceState>(() =>
    createEmptyWorkspaceState()
  );
  const [serverVersion, setServerVersion] = useState(1);
  const [serverDomainVersions, setServerDomainVersions] =
    useState<DomainVersions>({
      docs: 1,
      finance: 1,
      todos: 1,
      assets: 1,
      agent: 1,
    });
  const [canSave, setCanSave] = useState(false);
  const [needsInitialUpload, setNeedsInitialUpload] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [saveStatus, setSaveStatus] = useState<SaveStatus>("idle");
  const [saveError, setSaveError] = useState<string | null>(null);
  const [lastSavedAt, setLastSavedAt] = useState<string | null>(null);
  const [conflictState, setConflictState] = useState<SaveConflictState | null>(
    null
  );

  const requestSeqRef = useRef(0);
  const loadRevisionRef = useRef(0);
  const serverVersionRef = useRef(1);
  const lastSavedAtRef = useRef<string | null>(null);
  const syncBusyCheckerRef = useRef<(() => boolean) | null>(null);
  const broadcastChannelRef = useRef<BroadcastChannel | null>(null);
  const reloadingRef = useRef(false);

  const applyServerSuccess = useCallback(
    (result: FetchedServerWorkspaceResult) => {
      const nextRev = loadRevisionRef.current + 1;
      loadRevisionRef.current = nextRev;
      serverVersionRef.current = result.version;
      lastSavedAtRef.current = result.updatedAt;

      setInitialState(result.initialState);
      setServerVersion(result.version);
      setServerDomainVersions(result.domainVersions);
      setNeedsInitialUpload(result.shouldUploadLegacy);
      setCanSave(true);
      setLoadError(null);
      setSaveError(null);
      setConflictState(null);
      setSaveStatus("saved");
      setLastSavedAt(result.updatedAt);
      setLoadRevision(nextRev);
      setLoaded(true);
    },
    []
  );

  const applyServerSnapshot = useCallback(
    (rawState: ServerWorkspaceState) => {
      const normalized = normalizeServerWorkspaceState(rawState);
      applyServerSuccess({
        initialState: normalized,
        shouldUploadLegacy: false,
        version: normalized.version,
        domainVersions: normalized.domainVersions,
        updatedAt: normalized.updatedAt,
      });
    },
    [applyServerSuccess]
  );

  const applyServerFailure = useCallback((error: unknown) => {
    const message =
      error instanceof Error ? error.message : "Failed to load server store";

    // Block autosaving so a failed load never overwrites data/store.json.
    setCanSave(false);
    setNeedsInitialUpload(false);
    setLoadError(message);

    if (loadRevisionRef.current === 0) {
      const legacyFallback = readLegacyLocalStorageWorkspace();
      const nextRev = 1;
      loadRevisionRef.current = nextRev;
      setInitialState(legacyFallback ?? createEmptyWorkspaceState());
      setLoadRevision(nextRev);
    }
    setLoaded(true);
  }, []);

  const reloadFromServer = useCallback(async (): Promise<boolean> => {
    if (reloadingRef.current) return false;
    reloadingRef.current = true;
    const seq = ++requestSeqRef.current;
    try {
      const result = await fetchAndPrepareServerState();
      if (seq !== requestSeqRef.current) return false;
      applyServerSuccess(result);
      return true;
    } catch (error) {
      if (seq !== requestSeqRef.current) return false;
      applyServerFailure(error);
      return false;
    } finally {
      reloadingRef.current = false;
    }
  }, [applyServerFailure, applyServerSuccess]);

  const handleRemoteVersionSignal = useCallback(
    (signal: {
      version?: number;
      updatedAt?: string;
      clientId?: string;
      source?: string;
    }) => {
      if (signal.clientId && signal.clientId === getClientId()) return;

      const remoteVersion =
        typeof signal.version === "number" ? signal.version : 0;
      const isNewerVersion = remoteVersion > serverVersionRef.current;
      const isExternalUpdated =
        signal.source === "external" &&
        typeof signal.updatedAt === "string" &&
        signal.updatedAt !== lastSavedAtRef.current;

      if (!isNewerVersion && !isExternalUpdated) return;

      // Only auto-refresh in place when this tab has no unsaved local edits or active stream.
      const isBusy = syncBusyCheckerRef.current?.() ?? false;
      if (isBusy) return;

      void reloadFromServer();
    },
    [getClientId, reloadFromServer]
  );

  // Initial load on mount
  useEffect(() => {
    if (
      typeof window !== "undefined" &&
      (window.location.pathname === "/login" ||
        window.location.pathname.startsWith("/login/"))
    ) {
      return;
    }
    const seq = ++requestSeqRef.current;
    void fetchAndPrepareServerState().then(
      (result) => {
        if (seq !== requestSeqRef.current) return;
        applyServerSuccess(result);
      },
      (error) => {
        if (seq !== requestSeqRef.current) return;
        applyServerFailure(error);
      }
    );
  }, [applyServerFailure, applyServerSuccess]);

  // Live sync: SSE (/data/events) + same-browser BroadcastChannel + focus/visibility revalidation
  useEffect(() => {
    if (typeof window === "undefined") return;
    if (
      window.location.pathname === "/login" ||
      window.location.pathname.startsWith("/login/")
    ) {
      return;
    }

    let es: EventSource | null = null;
    if (typeof EventSource !== "undefined") {
      es = new EventSource("/data/events");

      const parseAndHandle = (rawEvent: MessageEvent) => {
        try {
          const data = JSON.parse(String(rawEvent.data)) as {
            version?: number;
            updatedAt?: string;
            clientId?: string;
            source?: string;
          };
          handleRemoteVersionSignal(data);
        } catch {
          // Ignore malformed SSE payload
        }
      };

      es.addEventListener("hello", parseAndHandle as EventListener);
      es.addEventListener("change", parseAndHandle as EventListener);
    }

    let bc: BroadcastChannel | null = null;
    if (typeof BroadcastChannel !== "undefined") {
      try {
        bc = new BroadcastChannel(BROADCAST_CHANNEL_NAME);
        broadcastChannelRef.current = bc;
        bc.onmessage = (event: MessageEvent) => {
          if (!event.data || typeof event.data !== "object") return;
          handleRemoteVersionSignal(
            event.data as {
              version?: number;
              updatedAt?: string;
              clientId?: string;
            }
          );
        };
      } catch {
        bc = null;
      }
    }

    let lastMetaCheckMs = 0;
    const checkServerMeta = async () => {
      const now = Date.now();
      if (now - lastMetaCheckMs < 1500) return;
      lastMetaCheckMs = now;
      if (syncBusyCheckerRef.current?.()) return;

      try {
        const res = await fetch("/data/state?meta=1", { cache: "no-store" });
        if (!res.ok) return;
        const meta = (await res.json()) as {
          version?: number;
          updatedAt?: string;
        };
        handleRemoteVersionSignal({
          version: meta.version,
          updatedAt: meta.updatedAt,
          source: "external",
        });
      } catch {
        // Ignore transient network failures on focus check
      }
    };

    const handleFocus = () => {
      void checkServerMeta();
    };
    const handleVisibility = () => {
      if (document.visibilityState === "visible") {
        void checkServerMeta();
      }
    };

    window.addEventListener("focus", handleFocus);
    document.addEventListener("visibilitychange", handleVisibility);

    return () => {
      es?.close();
      bc?.close();
      if (broadcastChannelRef.current === bc) {
        broadcastChannelRef.current = null;
      }
      window.removeEventListener("focus", handleFocus);
      document.removeEventListener("visibilitychange", handleVisibility);
    };
  }, [handleRemoteVersionSignal]);

  const markInitialUploadDone = useCallback(() => {
    setNeedsInitialUpload(false);
    try {
      localStorage.setItem(SERVER_MIGRATED_FLAG_KEY, "1");
    } catch {
      // Ignore storage access errors
    }
  }, []);

  const reportSaveStatus = useCallback(
    (
      status: SaveStatus,
      opts?: { updatedAt?: string; error?: string | null }
    ) => {
      setSaveStatus(status);
      if (opts && "error" in opts) {
        setSaveError(opts.error ?? null);
      } else if (status === "saved" || status === "saving") {
        setSaveError(null);
      }
      if (opts?.updatedAt) {
        lastSavedAtRef.current = opts.updatedAt;
        setLastSavedAt(opts.updatedAt);
      }
    },
    []
  );

  const applySavedMeta = useCallback(
    (meta: {
      version: number;
      domainVersions: DomainVersions;
      updatedAt: string;
      changedDomains?: WorkspaceDomain[];
    }) => {
      const normalizedDomains = normalizeDomainVersions(
        meta.domainVersions,
        meta.version
      );
      serverVersionRef.current = meta.version;
      lastSavedAtRef.current = meta.updatedAt;
      setServerVersion(meta.version);
      setServerDomainVersions(normalizedDomains);
      setLastSavedAt(meta.updatedAt);
      setConflictState(null);

      try {
        broadcastChannelRef.current?.postMessage({
          version: meta.version,
          domainVersions: normalizedDomains,
          updatedAt: meta.updatedAt,
          changedDomains: meta.changedDomains,
          clientId: getClientId(),
        });
      } catch {
        // Ignore broadcast errors
      }
    },
    [getClientId]
  );

  const reportConflict = useCallback((conflict: SaveConflictState) => {
    setConflictState(conflict);
    setSaveStatus("conflict");
    setSaveError(conflict.message);
  }, []);

  const clearConflict = useCallback(() => {
    setConflictState(null);
    setSaveError(null);
  }, []);

  const setSyncBusyChecker = useCallback((checker: (() => boolean) | null) => {
    syncBusyCheckerRef.current = checker;
  }, []);

  const value = useMemo<WorkspaceServerContextValue>(
    () => ({
      loaded,
      loadRevision,
      initialState,
      getClientId,
      serverVersion,
      serverDomainVersions,
      canSave,
      needsInitialUpload,
      loadError,
      saveStatus,
      saveError,
      lastSavedAt,
      conflictState,
      markInitialUploadDone,
      reportSaveStatus,
      applySavedMeta,
      reportConflict,
      clearConflict,
      applyServerSnapshot,
      setSyncBusyChecker,
      reloadFromServer,
    }),
    [
      applySavedMeta,
      applyServerSnapshot,
      canSave,
      clearConflict,
      conflictState,
      getClientId,
      initialState,
      lastSavedAt,
      loadError,
      loadRevision,
      loaded,
      markInitialUploadDone,
      needsInitialUpload,
      reloadFromServer,
      reportConflict,
      reportSaveStatus,
      saveError,
      saveStatus,
      serverDomainVersions,
      serverVersion,
      setSyncBusyChecker,
    ]
  );

  return (
    <WorkspaceServerContext.Provider value={value}>
      {children}
    </WorkspaceServerContext.Provider>
  );
}

/** Returns shared server store state, live sync status, conflict controls, and reload/save callbacks. */
export function useWorkspaceServer(): WorkspaceServerContextValue {
  const ctx = useContext(WorkspaceServerContext);
  if (!ctx) {
    throw new Error(
      "useWorkspaceServer must be used within a WorkspaceServerProvider"
    );
  }
  return ctx;
}
