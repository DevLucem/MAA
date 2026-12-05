import { watch as watchFs, type FSWatcher } from "node:fs";
import fs from "node:fs/promises";
import path from "node:path";
import {
  createEmptyWorkspaceState,
  type DomainVersions,
  normalizeServerWorkspaceState,
  type ServerWorkspaceState,
  type WorkspaceDomain,
} from "./workspace-store-types";

const DATA_DIR = path.join(process.cwd(), "data");
const BACKUPS_DIR = path.join(DATA_DIR, "backups");
const BACKUPS_SETTINGS_FILE = path.join(BACKUPS_DIR, "settings.json");
const STORE_FILE = path.join(DATA_DIR, "store.json");
const SEED_FILE = path.join(process.cwd(), "app", "data.json");

export const DEFAULT_MAX_BACKUPS = 100;
const MIN_MAX_BACKUPS = 1;
const MAX_MAX_BACKUPS = 1000;
const RETRYABLE_RENAME_CODES = new Set(["EPERM", "EACCES", "EBUSY"]);
const ALL_DOMAINS: readonly WorkspaceDomain[] = [
  "docs",
  "finance",
  "todos",
  "agent",
];

export interface StoreChangeEvent {
  version: number;
  domainVersions: DomainVersions;
  updatedAt: string;
  changedDomains: WorkspaceDomain[];
  clientId?: string;
  source: "save" | "external";
}

export interface SaveStoreOptions {
  baseVersion?: number;
  baseDomainVersions?: Partial<DomainVersions>;
  dirtyDomains?: WorkspaceDomain[];
  clientId?: string;
  force?: boolean;
}

export type SaveStoreResult =
  | {
      conflict: false;
      state: ServerWorkspaceState;
      changedDomains: WorkspaceDomain[];
    }
  | {
      conflict: true;
      conflictDomains: WorkspaceDomain[];
      latestState: ServerWorkspaceState;
    };

type StoreListener = (event: StoreChangeEvent) => void;

interface GlobalStoreRuntime {
  __maaStoreWriteChain?: Promise<unknown>;
  __maaStoreListeners?: Set<StoreListener>;
  __maaStoreWatcher?: FSWatcher | null;
  __maaLastOwnWriteMtimeMs?: number;
  __maaExternalWatchTimer?: ReturnType<typeof setTimeout> | null;
}

const runtime = globalThis as GlobalStoreRuntime;

function getListeners(): Set<StoreListener> {
  if (!runtime.__maaStoreListeners) {
    runtime.__maaStoreListeners = new Set();
  }
  return runtime.__maaStoreListeners;
}

function emitStoreChange(event: StoreChangeEvent) {
  for (const listener of getListeners()) {
    try {
      listener(event);
    } catch {
      // Ignore individual subscriber errors
    }
  }
}

function isNodeErrorWithCode(
  error: unknown,
  code: string
): error is NodeJS.ErrnoException {
  return (
    error !== null &&
    typeof error === "object" &&
    "code" in error &&
    (error as NodeJS.ErrnoException).code === code
  );
}

function isRetryableRenameError(error: unknown): boolean {
  if (!error || typeof error !== "object" || !("code" in error)) return false;
  const code = (error as NodeJS.ErrnoException).code;
  return typeof code === "string" && RETRYABLE_RENAME_CODES.has(code);
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function withStoreWriteLock<T>(fn: () => Promise<T>): Promise<T> {
  const previous = runtime.__maaStoreWriteChain ?? Promise.resolve();
  const next = previous.catch(() => undefined).then(fn);
  runtime.__maaStoreWriteChain = next.then(
    () => undefined,
    () => undefined
  );
  return next;
}

function ensureExternalFileWatcher() {
  if (runtime.__maaStoreWatcher !== undefined) return;
  try {
    runtime.__maaStoreWatcher = watchFs(DATA_DIR, (_eventType, filename) => {
      if (filename && filename !== "store.json") return;
      if (runtime.__maaExternalWatchTimer) {
        clearTimeout(runtime.__maaExternalWatchTimer);
      }
      runtime.__maaExternalWatchTimer = setTimeout(() => {
        runtime.__maaExternalWatchTimer = null;
        void checkExternalDiskChange();
      }, 180);
    });
    runtime.__maaStoreWatcher.unref?.();
  } catch {
    runtime.__maaStoreWatcher = null;
  }
}

async function checkExternalDiskChange() {
  if (getListeners().size === 0) return;
  try {
    const stat = await fs.stat(STORE_FILE);
    if (
      runtime.__maaLastOwnWriteMtimeMs !== undefined &&
      Math.abs(stat.mtimeMs - runtime.__maaLastOwnWriteMtimeMs) < 5
    ) {
      return;
    }
    const raw = await fs.readFile(STORE_FILE, "utf8");
    const parsed: unknown = JSON.parse(raw);
    const state = normalizeServerWorkspaceState(parsed, { preserveHtml: true });
    runtime.__maaLastOwnWriteMtimeMs = stat.mtimeMs;
    emitStoreChange({
      version: state.version,
      domainVersions: state.domainVersions,
      updatedAt: state.updatedAt,
      changedDomains: [...ALL_DOMAINS],
      source: "external",
    });
  } catch {
    // Ignore transient reads while an external writer is mid-save
  }
}

/** Subscribes to live workspace change events (saves + external edits on disk). */
export function subscribeToStoreChanges(listener: StoreListener): () => void {
  const listeners = getListeners();
  listeners.add(listener);
  ensureExternalFileWatcher();
  return () => {
    listeners.delete(listener);
  };
}

function clampMaxBackups(raw: unknown): number {
  if (typeof raw !== "number" || !Number.isFinite(raw)) {
    return DEFAULT_MAX_BACKUPS;
  }
  return Math.max(
    MIN_MAX_BACKUPS,
    Math.min(MAX_MAX_BACKUPS, Math.floor(raw))
  );
}

/** Reads the persisted maximum backup retention count (defaults to 100). */
export async function getMaxBackupsSetting(): Promise<number> {
  try {
    const raw = await fs.readFile(BACKUPS_SETTINGS_FILE, "utf8");
    const parsed = JSON.parse(raw) as { maxBackups?: unknown };
    return clampMaxBackups(parsed?.maxBackups);
  } catch {
    return DEFAULT_MAX_BACKUPS;
  }
}

async function pruneOldestBackups(maxBackups: number): Promise<void> {
  let entries: string[];
  try {
    entries = (await fs.readdir(BACKUPS_DIR)).filter((name) =>
      isValidBackupId(name)
    );
  } catch {
    return;
  }

  if (entries.length <= maxBackups) return;

  const withMtime = await Promise.all(
    entries.map(async (name) => {
      try {
        const stat = await fs.stat(path.join(BACKUPS_DIR, name));
        return { name, mtimeMs: stat.mtimeMs };
      } catch {
        return { name, mtimeMs: 0 };
      }
    })
  );

  // Oldest first so we delete from the oldest
  withMtime.sort((a, b) => a.mtimeMs - b.mtimeMs || a.name.localeCompare(b.name));
  const toDelete = withMtime.slice(0, withMtime.length - maxBackups);
  await Promise.all(
    toDelete.map((item) =>
      fs.unlink(path.join(BACKUPS_DIR, item.name)).catch(() => undefined)
    )
  );
}

async function writeRollingBackup(
  previousRaw: string | null,
  prefix: "store" | "store-imported" = "store"
): Promise<string | null> {
  if (!previousRaw) return null;
  try {
    await fs.mkdir(BACKUPS_DIR, { recursive: true });
    const stamp = new Date().toISOString().replace(/[:.]/g, "-");
    const backupName = `${prefix}-${stamp}.json`;
    await fs.writeFile(path.join(BACKUPS_DIR, backupName), previousRaw, "utf8");

    const maxBackups = await getMaxBackupsSetting();
    await pruneOldestBackups(maxBackups);
    return backupName;
  } catch {
    // Backups are best-effort and must never fail a real save
    return null;
  }
}

async function atomicWriteJson(filePath: string, data: unknown): Promise<void> {
  const dir = path.dirname(filePath);
  await fs.mkdir(dir, { recursive: true });

  const json = `${JSON.stringify(data, null, 2)}\n`;
  const tmpPath = `${filePath}.${process.pid}.${Date.now()}.${Math.random()
    .toString(36)
    .slice(2, 8)}.tmp`;

  try {
    await fs.writeFile(tmpPath, json, "utf8");

    const maxAttempts = 6;
    for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
      try {
        await fs.rename(tmpPath, filePath);
        const stat = await fs.stat(filePath).catch(() => null);
        if (stat) {
          runtime.__maaLastOwnWriteMtimeMs = stat.mtimeMs;
        }
        return;
      } catch (error) {
        if (!isRetryableRenameError(error)) {
          throw error;
        }
        if (attempt === maxAttempts) {
          await fs.writeFile(filePath, json, "utf8");
          await fs.unlink(tmpPath).catch(() => undefined);
          const stat = await fs.stat(filePath).catch(() => null);
          if (stat) {
            runtime.__maaLastOwnWriteMtimeMs = stat.mtimeMs;
          }
          return;
        }
        await sleep(25 * attempt);
      }
    }
  } catch (error) {
    await fs.unlink(tmpPath).catch(() => undefined);
    throw error;
  }
}

async function readSeedState(): Promise<ServerWorkspaceState> {
  const now = new Date().toISOString();
  try {
    const rawSeed = await fs.readFile(SEED_FILE, "utf8");
    const parsedSeed: unknown = JSON.parse(rawSeed);
    return {
      ...normalizeServerWorkspaceState(parsedSeed, { preserveHtml: true }),
      updatedAt: now,
    };
  } catch (error) {
    if (isNodeErrorWithCode(error, "ENOENT")) {
      return createEmptyWorkspaceState(now);
    }
    throw error;
  }
}

/** Reads `data/store.json`, seeding it atomically from `app/data.json` on first run. */
export async function readOrSeedServerStore(): Promise<ServerWorkspaceState> {
  try {
    const raw = await fs.readFile(STORE_FILE, "utf8");
    const parsed: unknown = JSON.parse(raw);
    return normalizeServerWorkspaceState(parsed, { preserveHtml: true });
  } catch (error) {
    if (!isNodeErrorWithCode(error, "ENOENT")) {
      throw error;
    }
  }

  return withStoreWriteLock(async () => {
    try {
      const existingRaw = await fs.readFile(STORE_FILE, "utf8");
      const existingParsed: unknown = JSON.parse(existingRaw);
      return normalizeServerWorkspaceState(existingParsed, {
        preserveHtml: true,
      });
    } catch (error) {
      if (!isNodeErrorWithCode(error, "ENOENT")) {
        throw error;
      }
    }

    const seeded = await readSeedState();
    await atomicWriteJson(STORE_FILE, seeded);
    return seeded;
  });
}

function sanitizeDirtyDomains(raw?: WorkspaceDomain[]): WorkspaceDomain[] {
  if (!Array.isArray(raw) || raw.length === 0) {
    return [...ALL_DOMAINS];
  }
  const set = new Set<WorkspaceDomain>();
  for (const d of raw) {
    if (d === "docs" || d === "finance" || d === "todos" || d === "agent") {
      set.add(d);
    }
  }
  return set.size > 0 ? [...set] : [...ALL_DOMAINS];
}

/**
 * Merges dirty domains onto the latest disk state with optimistic concurrency protection,
 * creates a rolling backup, atomically persists `data/store.json`, and broadcasts to SSE clients.
 */
export async function saveServerStore(
  rawPayload: unknown,
  options: SaveStoreOptions = {}
): Promise<SaveStoreResult> {
  const payloadObj =
    rawPayload && typeof rawPayload === "object" && !Array.isArray(rawPayload)
      ? (rawPayload as Record<string, unknown>)
      : {};
  const domainsToSave = sanitizeDirtyDomains(options.dirtyDomains);

  return withStoreWriteLock(async () => {
    let previousRaw: string | null = null;
    try {
      previousRaw = await fs.readFile(STORE_FILE, "utf8");
    } catch (error) {
      if (!isNodeErrorWithCode(error, "ENOENT")) {
        throw error;
      }
    }

    const current = previousRaw
      ? normalizeServerWorkspaceState(JSON.parse(previousRaw) as unknown, {
          preserveHtml: true,
        })
      : await readSeedState();

    // Optimistic concurrency check per dirty domain (skipped only on explicit force save)
    if (!options.force) {
      const conflictDomains: WorkspaceDomain[] = [];
      for (const domain of domainsToSave) {
        const expected =
          options.baseDomainVersions?.[domain] ?? options.baseVersion;
        if (
          typeof expected === "number" &&
          Number.isFinite(expected) &&
          expected !== current.domainVersions[domain]
        ) {
          conflictDomains.push(domain);
        }
      }
      if (conflictDomains.length > 0) {
        return {
          conflict: true,
          conflictDomains,
          latestState: current,
        };
      }
    }

    // Merge only the dirty domains onto the latest disk state so untouched domains are never clobbered
    const mergedRaw: Record<string, unknown> = {
      format: current.format,
      schemaVersion: current.schemaVersion,
      docs: current.docs,
      databases: current.databases,
      finance: current.finance,
      todos: current.todos,
      agent: current.agent,
    };

    const dirtySet = new Set(domainsToSave);
    if (dirtySet.has("docs")) {
      if ("docs" in payloadObj) mergedRaw.docs = payloadObj.docs;
      if ("databases" in payloadObj) mergedRaw.databases = payloadObj.databases;
    }
    if (dirtySet.has("finance") && "finance" in payloadObj) {
      mergedRaw.finance = payloadObj.finance;
    }
    if (dirtySet.has("todos") && "todos" in payloadObj) {
      mergedRaw.todos = payloadObj.todos;
    }
    if (dirtySet.has("agent") && "agent" in payloadObj) {
      mergedRaw.agent = payloadObj.agent;
    }

    const normalized = normalizeServerWorkspaceState(mergedRaw, {
      preserveHtml: true,
    });
    const nextVersion = current.version + 1;
    const nextDomainVersions: DomainVersions = { ...current.domainVersions };
    for (const domain of domainsToSave) {
      nextDomainVersions[domain] = nextVersion;
    }

    const nextState: ServerWorkspaceState = {
      ...normalized,
      version: nextVersion,
      domainVersions: nextDomainVersions,
      updatedAt: new Date().toISOString(),
    };

    await writeRollingBackup(previousRaw);
    await atomicWriteJson(STORE_FILE, nextState);

    emitStoreChange({
      version: nextState.version,
      domainVersions: nextState.domainVersions,
      updatedAt: nextState.updatedAt,
      changedDomains: domainsToSave,
      clientId: options.clientId,
      source: "save",
    });

    return {
      conflict: false,
      state: nextState,
      changedDomains: domainsToSave,
    };
  });
}

export interface ServerBackupEntry {
  id: string;
  createdAt: string;
  sizeBytes: number;
  version: number;
  imported: boolean;
  counts: {
    docs: number;
    tasks: number;
    transactions: number;
    sessions: number;
  };
}

const BACKUP_FILENAME_RE = /^store(?:-imported)?-[0-9T-]+Z\.json$/;

function isValidBackupId(id: string): boolean {
  return BACKUP_FILENAME_RE.test(id);
}

/** Lists rolling backups in `data/backups/`, newest first, with lightweight summary metadata. */
export async function listServerBackups(): Promise<ServerBackupEntry[]> {
  let entries: string[];
  try {
    entries = (await fs.readdir(BACKUPS_DIR)).filter((name) =>
      isValidBackupId(name)
    );
  } catch (error) {
    if (isNodeErrorWithCode(error, "ENOENT")) {
      return [];
    }
    throw error;
  }

  const results = await Promise.all(
    entries.map(async (id): Promise<ServerBackupEntry | null> => {
      const fullPath = path.join(BACKUPS_DIR, id);
      try {
        const [stat, raw] = await Promise.all([
          fs.stat(fullPath),
          fs.readFile(fullPath, "utf8"),
        ]);
        const parsed = JSON.parse(raw) as unknown;
        const normalized = normalizeServerWorkspaceState(parsed, {
          preserveHtml: true,
        });
        return {
          id,
          createdAt: stat.mtime.toISOString(),
          sizeBytes: stat.size,
          version: normalized.version,
          imported: id.startsWith("store-imported-"),
          counts: {
            docs: normalized.docs.length,
            tasks: normalized.todos.tasks.length,
            transactions: normalized.finance.transactions.length,
            sessions: normalized.agent.sessions.length,
          },
        };
      } catch {
        return null;
      }
    })
  );

  return results
    .filter((item): item is ServerBackupEntry => item !== null)
    .sort(
      (a, b) =>
        new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime() ||
        b.id.localeCompare(a.id)
    );
}

/** Updates maximum backup retention count and prunes oldest backups beyond the limit. */
export async function setMaxBackupsSetting(
  rawMax: number
): Promise<{ maxBackups: number; backups: ServerBackupEntry[] }> {
  const maxBackups = clampMaxBackups(rawMax);
  await withStoreWriteLock(async () => {
    await fs.mkdir(BACKUPS_DIR, { recursive: true });
    await atomicWriteJson(BACKUPS_SETTINGS_FILE, { maxBackups });
    await pruneOldestBackups(maxBackups);
  });
  const backups = await listServerBackups();
  return { maxBackups, backups };
}

/** Validates and imports an uploaded workspace JSON file into `data/backups/` as an imported backup. */
export async function importServerBackup(
  rawPayload: unknown
): Promise<{ id: string; backups: ServerBackupEntry[] }> {
  if (!rawPayload || typeof rawPayload !== "object" || Array.isArray(rawPayload)) {
    throw new Error("Invalid backup JSON file");
  }
  const normalized = normalizeServerWorkspaceState(rawPayload, {
    preserveHtml: true,
  });
  const json = `${JSON.stringify(normalized, null, 2)}\n`;

  const createdId = await withStoreWriteLock(async () => {
    const id = await writeRollingBackup(json, "store-imported");
    if (!id) {
      throw new Error("Failed to save imported backup");
    }
    return id;
  });

  const backups = await listServerBackups();
  return { id: createdId, backups };
}

/** Reads raw JSON contents of a single backup file for downloading. */
export async function readServerBackupRaw(id: string): Promise<string> {
  if (!isValidBackupId(id)) {
    throw new Error("Invalid backup identifier");
  }
  const backupPath = path.join(BACKUPS_DIR, id);
  try {
    return await fs.readFile(backupPath, "utf8");
  } catch (error) {
    if (isNodeErrorWithCode(error, "ENOENT")) {
      throw new Error("Backup file not found");
    }
    throw error;
  }
}

/** Creates an on-demand snapshot of the current `data/store.json` in `data/backups/`. */
export async function createManualServerBackup(): Promise<ServerBackupEntry[]> {
  await withStoreWriteLock(async () => {
    let currentRaw: string | null = null;
    try {
      currentRaw = await fs.readFile(STORE_FILE, "utf8");
    } catch (error) {
      if (!isNodeErrorWithCode(error, "ENOENT")) {
        throw error;
      }
    }
    if (!currentRaw) {
      const seeded = await readSeedState();
      currentRaw = `${JSON.stringify(seeded, null, 2)}\n`;
    }
    await writeRollingBackup(currentRaw);
  });
  return listServerBackups();
}

/**
 * Restores a backup snapshot from `data/backups/` into `data/store.json`.
 * Saves a safety backup of the current state first and bumps versions so all open tabs live-sync.
 */
export async function restoreServerBackup(
  id: string
): Promise<ServerWorkspaceState> {
  if (!isValidBackupId(id)) {
    throw new Error("Invalid backup identifier");
  }

  return withStoreWriteLock(async () => {
    const backupPath = path.join(BACKUPS_DIR, id);
    let backupRaw: string;
    try {
      backupRaw = await fs.readFile(backupPath, "utf8");
    } catch (error) {
      if (isNodeErrorWithCode(error, "ENOENT")) {
        throw new Error("Backup file not found");
      }
      throw error;
    }

    let previousRaw: string | null = null;
    try {
      previousRaw = await fs.readFile(STORE_FILE, "utf8");
    } catch (error) {
      if (!isNodeErrorWithCode(error, "ENOENT")) {
        throw error;
      }
    }

    const current = previousRaw
      ? normalizeServerWorkspaceState(JSON.parse(previousRaw) as unknown, {
          preserveHtml: true,
        })
      : await readSeedState();

    const restoredNormalized = normalizeServerWorkspaceState(
      JSON.parse(backupRaw) as unknown,
      { preserveHtml: true }
    );

    const nextVersion = current.version + 1;
    const nextDomainVersions: DomainVersions = {
      docs: nextVersion,
      finance: nextVersion,
      todos: nextVersion,
      agent: nextVersion,
    };

    const nextState: ServerWorkspaceState = {
      ...restoredNormalized,
      version: nextVersion,
      domainVersions: nextDomainVersions,
      updatedAt: new Date().toISOString(),
    };

    await writeRollingBackup(previousRaw);
    await atomicWriteJson(STORE_FILE, nextState);

    emitStoreChange({
      version: nextState.version,
      domainVersions: nextState.domainVersions,
      updatedAt: nextState.updatedAt,
      changedDomains: [...ALL_DOMAINS],
      source: "save",
    });

    return nextState;
  });
}

/** Deletes a single backup file from `data/backups/`. */
export async function deleteServerBackup(id: string): Promise<void> {
  if (!isValidBackupId(id)) {
    throw new Error("Invalid backup identifier");
  }
  await withStoreWriteLock(async () => {
    const backupPath = path.join(BACKUPS_DIR, id);
    try {
      await fs.unlink(backupPath);
    } catch (error) {
      if (!isNodeErrorWithCode(error, "ENOENT")) {
        throw error;
      }
    }
  });
}
