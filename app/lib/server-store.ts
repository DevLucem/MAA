import { EventEmitter } from "node:events";
import fs from "node:fs/promises";
import path from "node:path";
import {
  createSqliteSnapshot,
  getSqliteDb,
  inspectSqliteSnapshot,
  readMetaFromDb,
  readWorkspaceFromDb,
  readWorkspaceFromSqliteSnapshot,
  updateMaxBackupsInDb,
  writeWorkspaceToDb,
} from "./sqlite-store";
import {
  createEmptyWorkspaceState,
  type DomainVersions,
  normalizeServerWorkspaceState,
  type ServerWorkspaceState,
  type WorkspaceDomain,
} from "./workspace-store-types";

const DATA_DIR = path.join(process.cwd(), "data");
const BACKUPS_DIR = path.join(DATA_DIR, "backups");
const SQLITE_FILE = path.join(DATA_DIR, "store.sqlite");
const SEED_FILE = path.join(process.cwd(), "app", "data.json");

export const DEFAULT_MAX_BACKUPS = 100;
const MIN_MAX_BACKUPS = 1;
const MAX_MAX_BACKUPS = 1000;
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
  source: "save";
}

export interface ServerStoreMeta {
  version: number;
  domainVersions: DomainVersions;
  updatedAt: string;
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
  __maaStoreEmitter?: EventEmitter;
}

const runtime = globalThis as GlobalStoreRuntime;

function getStoreEmitter(): EventEmitter {
  if (!runtime.__maaStoreEmitter) {
    const emitter = new EventEmitter();
    emitter.setMaxListeners(0);
    runtime.__maaStoreEmitter = emitter;
  }
  return runtime.__maaStoreEmitter;
}

function emitStoreChange(event: StoreChangeEvent): void {
  const emitter = getStoreEmitter();
  for (const listener of emitter.listeners("change") as StoreListener[]) {
    try {
      listener(event);
    } catch {
      // Ignore individual subscriber errors
    }
  }
}

/** Subscribes to live workspace change events emitted via Node `EventEmitter` after SQLite commits. */
export function subscribeToStoreChanges(listener: StoreListener): () => void {
  const emitter = getStoreEmitter();
  emitter.on("change", listener);
  return () => {
    emitter.off("change", listener);
  };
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

function withStoreWriteLock<T>(fn: () => Promise<T>): Promise<T> {
  const previous = runtime.__maaStoreWriteChain ?? Promise.resolve();
  const next = previous.catch(() => undefined).then(fn);
  runtime.__maaStoreWriteChain = next.then(
    () => undefined,
    () => undefined
  );
  return next;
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

async function ensureInitializedDb() {
  const db = getSqliteDb(SQLITE_FILE);
  if (readMetaFromDb(db)) return db;

  return withStoreWriteLock(async () => {
    if (readMetaFromDb(db)) return db;
    const seeded = await readSeedState();
    writeWorkspaceToDb(db, seeded, ALL_DOMAINS, DEFAULT_MAX_BACKUPS);
    return db;
  });
}

/** Reads lightweight workspace version metadata from SQLite without hydrating domain tables. */
export async function readServerStoreMeta(): Promise<ServerStoreMeta> {
  const db = await ensureInitializedDb();
  const meta = readMetaFromDb(db);
  if (!meta) {
    const state = await readOrSeedServerStore();
    return {
      version: state.version,
      domainVersions: state.domainVersions,
      updatedAt: state.updatedAt,
    };
  }
  return {
    version: meta.version,
    domainVersions: meta.domainVersions,
    updatedAt: meta.updatedAt,
  };
}

/** Reads `data/store.sqlite`, initializing a fresh seeded database on first run. */
export async function readOrSeedServerStore(): Promise<ServerWorkspaceState> {
  const db = await ensureInitializedDb();
  const state = readWorkspaceFromDb(db);
  if (state) return state;

  return withStoreWriteLock(async () => {
    const existing = readWorkspaceFromDb(db);
    if (existing) return existing;
    const seeded = await readSeedState();
    writeWorkspaceToDb(db, seeded, ALL_DOMAINS, DEFAULT_MAX_BACKUPS);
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

const BACKUP_FILENAME_RE = /^store(?:-imported)?-[0-9T-]+Z\.(?:sqlite|json)$/;

function isValidBackupId(id: string): boolean {
  return BACKUP_FILENAME_RE.test(id);
}

/** Reads the persisted maximum backup retention count (defaults to 100). */
export async function getMaxBackupsSetting(): Promise<number> {
  const db = await ensureInitializedDb();
  const meta = readMetaFromDb(db);
  return clampMaxBackups(meta?.maxBackups);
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

  withMtime.sort(
    (a, b) => a.mtimeMs - b.mtimeMs || a.name.localeCompare(b.name)
  );
  const toDelete = withMtime.slice(0, withMtime.length - maxBackups);
  await Promise.all(
    toDelete.map((item) =>
      fs.unlink(path.join(BACKUPS_DIR, item.name)).catch(() => undefined)
    )
  );
}

async function writeRollingSqliteBackup(
  db: ReturnType<typeof getSqliteDb>,
  prefix: "store" | "store-imported" = "store"
): Promise<string | null> {
  try {
    await fs.mkdir(BACKUPS_DIR, { recursive: true });
    const stamp = new Date().toISOString().replace(/[:.]/g, "-");
    const backupName = `${prefix}-${stamp}.sqlite`;
    createSqliteSnapshot(db, path.join(BACKUPS_DIR, backupName));

    const maxBackups = clampMaxBackups(readMetaFromDb(db)?.maxBackups);
    await pruneOldestBackups(maxBackups);
    return backupName;
  } catch {
    // Backups are best-effort and must never fail a real save
    return null;
  }
}

/**
 * Merges dirty domains onto the latest SQLite state with optimistic concurrency protection,
 * writes a rolling `.sqlite` snapshot, commits atomically, and broadcasts via `EventEmitter`.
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
  const db = await ensureInitializedDb();

  return withStoreWriteLock(async () => {
    const current = readWorkspaceFromDb(db) ?? (await readSeedState());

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

    await writeRollingSqliteBackup(db);
    writeWorkspaceToDb(db, nextState, domainsToSave);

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

/** Lists rolling backups in `data/backups/` (`.sqlite` and legacy `.json`), newest first. */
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
        const stat = await fs.stat(fullPath);
        if (id.endsWith(".sqlite")) {
          const summary = inspectSqliteSnapshot(fullPath);
          if (!summary) return null;
          return {
            id,
            createdAt: stat.mtime.toISOString(),
            sizeBytes: stat.size,
            version: summary.version,
            imported: id.startsWith("store-imported-"),
            counts: summary.counts,
          };
        }

        const raw = await fs.readFile(fullPath, "utf8");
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

/** Updates maximum backup retention count in SQLite and prunes oldest backups beyond the limit. */
export async function setMaxBackupsSetting(
  rawMax: number
): Promise<{ maxBackups: number; backups: ServerBackupEntry[] }> {
  const maxBackups = clampMaxBackups(rawMax);
  const db = await ensureInitializedDb();
  await withStoreWriteLock(async () => {
    updateMaxBackupsInDb(db, maxBackups);
    await pruneOldestBackups(maxBackups);
  });
  const backups = await listServerBackups();
  return { maxBackups, backups };
}

/** Validates and imports an uploaded workspace JSON file into `data/backups/` as an imported backup. */
export async function importServerBackup(
  rawPayload: unknown
): Promise<{ id: string; backups: ServerBackupEntry[] }> {
  if (
    !rawPayload ||
    typeof rawPayload !== "object" ||
    Array.isArray(rawPayload)
  ) {
    throw new Error("Invalid backup JSON file");
  }
  const normalized = normalizeServerWorkspaceState(rawPayload, {
    preserveHtml: true,
  });
  const json = `${JSON.stringify(normalized, null, 2)}\n`;
  const db = await ensureInitializedDb();

  const createdId = await withStoreWriteLock(async () => {
    await fs.mkdir(BACKUPS_DIR, { recursive: true });
    const stamp = new Date().toISOString().replace(/[:.]/g, "-");
    const backupName = `store-imported-${stamp}.json`;
    await fs.writeFile(path.join(BACKUPS_DIR, backupName), json, "utf8");

    const maxBackups = clampMaxBackups(readMetaFromDb(db)?.maxBackups);
    await pruneOldestBackups(maxBackups);
    return backupName;
  });

  const backups = await listServerBackups();
  return { id: createdId, backups };
}

/** Reads a single backup file as portable workspace JSON for downloading. */
export async function readServerBackupRaw(id: string): Promise<string> {
  if (!isValidBackupId(id)) {
    throw new Error("Invalid backup identifier");
  }
  const backupPath = path.join(BACKUPS_DIR, id);
  try {
    await fs.access(backupPath);
  } catch (error) {
    if (isNodeErrorWithCode(error, "ENOENT")) {
      throw new Error("Backup file not found");
    }
    throw error;
  }

  if (id.endsWith(".sqlite")) {
    const state = readWorkspaceFromSqliteSnapshot(backupPath);
    if (!state) {
      throw new Error("Backup file not found");
    }
    return `${JSON.stringify(state, null, 2)}\n`;
  }

  return fs.readFile(backupPath, "utf8");
}

/** Creates an on-demand `.sqlite` snapshot of the current database in `data/backups/`. */
export async function createManualServerBackup(): Promise<ServerBackupEntry[]> {
  const db = await ensureInitializedDb();
  await withStoreWriteLock(async () => {
    await writeRollingSqliteBackup(db);
  });
  return listServerBackups();
}

/**
 * Restores a `.sqlite` or `.json` backup from `data/backups/` into `data/store.sqlite`.
 * Saves a safety snapshot of the current state first and emits an `EventEmitter` change event.
 */
export async function restoreServerBackup(
  id: string
): Promise<ServerWorkspaceState> {
  if (!isValidBackupId(id)) {
    throw new Error("Invalid backup identifier");
  }

  const db = await ensureInitializedDb();

  return withStoreWriteLock(async () => {
    const backupPath = path.join(BACKUPS_DIR, id);
    let restoredRaw: unknown;

    try {
      if (id.endsWith(".sqlite")) {
        const snapState = readWorkspaceFromSqliteSnapshot(backupPath);
        if (!snapState) {
          throw new Error("Backup file not found");
        }
        restoredRaw = snapState;
      } else {
        const raw = await fs.readFile(backupPath, "utf8");
        restoredRaw = JSON.parse(raw) as unknown;
      }
    } catch (error) {
      if (isNodeErrorWithCode(error, "ENOENT")) {
        throw new Error("Backup file not found");
      }
      throw error;
    }

    const currentMeta = readMetaFromDb(db);
    const currentVersion = currentMeta?.version ?? 1;
    const restoredNormalized = normalizeServerWorkspaceState(restoredRaw, {
      preserveHtml: true,
    });

    const nextVersion = currentVersion + 1;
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

    await writeRollingSqliteBackup(db);
    writeWorkspaceToDb(db, nextState, ALL_DOMAINS);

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
