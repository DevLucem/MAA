import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import type {
  AssetAcquisition,
  AssetDataRecord,
  AssetGrowthPeriod,
  AssetItem,
  AssetProject,
} from "./assets-utils";
import type {
  DatabasePropertySchema,
  DatabaseView,
  InlineDatabase,
  NotionColor,
  PropertyValue,
} from "./database-types";
import {
  WORKSPACE_EXPORT_FORMAT,
  WORKSPACE_EXPORT_SCHEMA_VERSION,
  type WorkspaceAgentExport,
  type WorkspaceAssetsExport,
  type WorkspaceFinanceExport,
  type WorkspaceTodosExport,
} from "./docs-transfer";
import type {
  BlockType,
  Doc,
  DocBlock,
  TableData,
  TodoEmbedConfig,
  WhiteboardData,
} from "./docs-utils";
import type {
  FinanceAccount,
  FinanceTransaction,
  RecurringFrequency,
  RecurringRule,
  TransactionKind,
} from "./finance-utils";
import {
  DEFAULT_HERMES_AGENT,
  DEFAULT_HERMES_CONFIG,
  type AgentAttachment,
  type AgentChatMessage,
  type AgentChatSession,
  type AgentToolStep,
  type HermesAgentProfile,
  type HermesEndpointMode,
  type HermesRoutingMode,
  type PendingRunInteraction,
} from "./hermes-client";
import {
  ensureSqliteSchemaOnce,
  initializeSqliteSchema,
} from "./sqlite-schema";
import type {
  TodoComment,
  TodoLabel,
  TodoPriority,
  TodoProject,
  TodoRecurrence,
  TodoRecurrenceFrequency,
  TodoSection,
  TodoSlot,
  TodoTask,
  TodoViewLayout,
} from "./todos-utils";
import type {
  DomainVersions,
  ServerWorkspaceState,
  WorkspaceDomain,
} from "./workspace-store-types";

export type TaggableEntityType =
  | "doc"
  | "account"
  | "transaction"
  | "recurring"
  | "project"
  | "section"
  | "task";

export interface WorkspaceMetaRow {
  schemaVersion: number;
  version: number;
  domainVersions: DomainVersions;
  updatedAt: string;
  maxBackups: number;
}

export interface SqliteBackupSummary {
  version: number;
  updatedAt: string;
  counts: {
    docs: number;
    tasks: number;
    transactions: number;
    sessions: number;
  };
}

interface GlobalSqliteRuntime {
  __maaSqliteDbs?: Map<string, DatabaseSync>;
}

const runtime = globalThis as GlobalSqliteRuntime;

function parseJsonSafe<T>(raw: unknown, fallback: T): T {
  if (typeof raw !== "string" || !raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function normalizeTagSlug(raw: string): string {
  return raw.trim().replace(/^[@#]+/, "").toLowerCase();
}

/** Opens (or reuses) a persistent SQLite connection with WAL + schema initialized. */
export function getSqliteDb(dbPath: string): DatabaseSync {
  if (!runtime.__maaSqliteDbs) {
    runtime.__maaSqliteDbs = new Map();
  }
  const existing = runtime.__maaSqliteDbs.get(dbPath);
  if (existing) {
    ensureSqliteSchemaOnce(existing);
    return existing;
  }

  fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  const db = new DatabaseSync(dbPath);
  initializeSqliteSchema(db);
  runtime.__maaSqliteDbs.set(dbPath, db);
  return db;
}

/** Closes and removes a cached SQLite connection (used in tests or teardown). */
export function closeSqliteDb(dbPath: string): void {
  const existing = runtime.__maaSqliteDbs?.get(dbPath);
  if (!existing) return;
  try {
    existing.close();
  } catch {
    // Ignore close errors
  }
  runtime.__maaSqliteDbs?.delete(dbPath);
}

/** Reads lightweight workspace metadata without hydrating any domain tables. */
export function readMetaFromDb(db: DatabaseSync): WorkspaceMetaRow | null {
  const row = db
    .prepare(`SELECT * FROM workspace_meta WHERE id = 1`)
    .get() as Record<string, unknown> | undefined;

  if (!row) return null;

  return {
    schemaVersion: Number(row.schema_version) || WORKSPACE_EXPORT_SCHEMA_VERSION,
    version: Number(row.version) || 1,
    domainVersions: {
      docs: Number(row.docs_version) || 1,
      finance: Number(row.finance_version) || 1,
      todos: Number(row.todos_version) || 1,
      assets: Number(row.assets_version) || 1,
      agent: Number(row.agent_version) || 1,
    },
    updatedAt: String(row.updated_at),
    maxBackups: Number(row.max_backups) || 100,
  };
}

/** Updates `max_backups` inside `workspace_meta`. */
export function updateMaxBackupsInDb(db: DatabaseSync, maxBackups: number): void {
  db.prepare(`UPDATE workspace_meta SET max_backups = ? WHERE id = 1`).run(
    maxBackups
  );
}

// ============================================================================
// Tag Helpers (Global `tags` + `entity_tags`)
// ============================================================================

function ensureTagExists(
  db: DatabaseSync,
  rawName: string,
  nowIso: string,
  color?: NotionColor,
  favorite?: boolean
): string | null {
  const name = normalizeTagSlug(rawName);
  if (!name) return null;

  if (color !== undefined || favorite !== undefined) {
    db.prepare(
      `INSERT INTO tags (name, color, favorite, created_at)
       VALUES (?, ?, ?, ?)
       ON CONFLICT(name) DO UPDATE SET
         color = COALESCE(?, color),
         favorite = COALESCE(?, favorite)`
    ).run(
      name,
      color ?? "blue",
      favorite ? 1 : 0,
      nowIso,
      color ?? null,
      favorite !== undefined ? (favorite ? 1 : 0) : null
    );
  } else {
    db.prepare(
      `INSERT OR IGNORE INTO tags (name, color, favorite, created_at)
       VALUES (?, 'blue', 0, ?)`
    ).run(name, nowIso);
  }

  return name;
}

function insertEntityTags(
  db: DatabaseSync,
  entityType: TaggableEntityType,
  entityId: string,
  tags: readonly string[] | undefined,
  nowIso: string
): void {
  if (!tags || tags.length === 0) return;
  const stmt = db.prepare(
    `INSERT OR IGNORE INTO entity_tags (entity_type, entity_id, tag_name, position)
     VALUES (?, ?, ?, ?)`
  );
  let pos = 0;
  for (const raw of tags) {
    const clean = ensureTagExists(db, raw, nowIso);
    if (!clean) continue;
    stmt.run(entityType, entityId, clean, pos);
    pos += 1;
  }
}

function readEntityTagsMap(
  db: DatabaseSync,
  entityType: TaggableEntityType
): Map<string, string[]> {
  const rows = db
    .prepare(
      `SELECT entity_id, tag_name
       FROM entity_tags
       WHERE entity_type = ?
       ORDER BY entity_id, position ASC`
    )
    .all(entityType) as Array<{ entity_id: string; tag_name: string }>;

  const map = new Map<string, string[]>();
  for (const row of rows) {
    const list = map.get(row.entity_id);
    if (list) list.push(row.tag_name);
    else map.set(row.entity_id, [row.tag_name]);
  }
  return map;
}

// ============================================================================
// Domain Writers (must be called inside an active transaction)
// ============================================================================

function writeDocsDomain(
  db: DatabaseSync,
  docs: Doc[],
  databases: InlineDatabase[],
  nowIso: string
): void {
  db.exec(`DELETE FROM doc_blocks;`);
  db.exec(`DELETE FROM inline_databases;`);
  db.exec(`DELETE FROM docs;`);

  const insertDb = db.prepare(
    `INSERT INTO inline_databases (
       id, parent_doc_id, title, icon, description, locked, full_width,
       title_property_id, properties_json, views_json, sort_order, trashed_at
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  );

  databases.forEach((item, idx) => {
    insertDb.run(
      item.id,
      item.parentDocId,
      item.title,
      item.icon ?? null,
      item.description ?? null,
      item.locked === undefined ? null : item.locked ? 1 : 0,
      item.fullWidth ? 1 : 0,
      item.titlePropertyId,
      JSON.stringify(item.properties),
      JSON.stringify(item.views),
      idx,
      item.trashedAt ?? null
    );
  });

  const insertDoc = db.prepare(
    `INSERT INTO docs (
       id, title, parent_id, database_id, properties_json, favorite, icon,
       cover, full_width, peek_sub_pages, sort_order, created_at, updated_at, trashed_at
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  );

  const insertBlock = db.prepare(
    `INSERT INTO doc_blocks (
       id, doc_id, parent_block_id, column_index, column_count, position, type,
       content, checked, start_number, indent, color, callout_icon, database_id,
       linked_doc_id, url, sync_group_id, todo_embed_json, whiteboard_json, table_json
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  );

  const writeBlocksRecursive = (
    docId: string,
    blocks: DocBlock[],
    parentBlockId: string | null,
    columnIndex: number | null
  ) => {
    blocks.forEach((b, pos) => {
      insertBlock.run(
        b.id,
        docId,
        parentBlockId,
        columnIndex,
        b.type === "columns" && Array.isArray(b.columns) ? b.columns.length : null,
        pos,
        b.type,
        b.content,
        b.checked === undefined ? null : b.checked ? 1 : 0,
        b.startNumber ?? null,
        b.indent ?? null,
        b.color ?? null,
        b.calloutIcon ?? null,
        b.databaseId ?? null,
        b.linkedDocId ?? null,
        b.url ?? null,
        b.syncGroupId ?? null,
        b.todoEmbed ? JSON.stringify(b.todoEmbed) : null,
        b.whiteboard ? JSON.stringify(b.whiteboard) : null,
        b.table ? JSON.stringify(b.table) : null
      );

      if (b.type === "columns" && Array.isArray(b.columns)) {
        b.columns.forEach((colBlocks, colIdx) => {
          writeBlocksRecursive(docId, colBlocks, b.id, colIdx);
        });
      }
    });
  };

  docs.forEach((doc, idx) => {
    insertDoc.run(
      doc.id,
      doc.title,
      doc.parentId ?? null,
      doc.databaseId ?? null,
      doc.properties ? JSON.stringify(doc.properties) : null,
      doc.favorite ? 1 : 0,
      doc.icon ?? null,
      doc.cover ?? null,
      doc.fullWidth ? 1 : 0,
      doc.peekSubPages ? 1 : 0,
      idx,
      doc.createdAt,
      doc.updatedAt,
      doc.trashedAt ?? null
    );
    writeBlocksRecursive(doc.id, doc.blocks, null, null);
    insertEntityTags(db, "doc", doc.id, doc.tags, nowIso);
  });
}

function writeFinanceDomain(
  db: DatabaseSync,
  finance: WorkspaceFinanceExport,
  nowIso: string
): void {
  db.exec(`DELETE FROM finance_transactions;`);
  db.exec(`DELETE FROM finance_recurring_rules;`);
  db.exec(`DELETE FROM finance_accounts;`);

  const insertAccount = db.prepare(
    `INSERT INTO finance_accounts (
       id, name, icon, description, cover, parent_id, sort_order, created_at, trashed_at
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
  );
  finance.accounts.forEach((acc, idx) => {
    insertAccount.run(
      acc.id,
      acc.name,
      acc.icon ?? null,
      acc.description ?? null,
      acc.cover ?? null,
      acc.parentId ?? null,
      idx,
      acc.createdAt,
      acc.trashedAt ?? null
    );
    insertEntityTags(db, "account", acc.id, acc.tags, nowIso);
  });

  const insertRule = db.prepare(
    `INSERT INTO finance_recurring_rules (
       id, account_id, name, kind, amount, fee, currency, note, description,
       frequency, interval, start_at, next_index, end_at, paused, auto_add,
       handled_ahead_json, sort_order, created_at, updated_at
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  );
  const validRuleIds = new Set<string>();
  finance.recurring.forEach((rule, idx) => {
    validRuleIds.add(rule.id);
    insertRule.run(
      rule.id,
      rule.accountId,
      rule.name,
      rule.kind,
      rule.amount,
      rule.fee,
      rule.currency,
      rule.note ?? null,
      rule.description ?? null,
      rule.frequency,
      rule.interval,
      rule.startAt,
      rule.nextIndex,
      rule.endAt ?? null,
      rule.paused ? 1 : 0,
      rule.autoAdd ? 1 : 0,
      rule.handledAhead && rule.handledAhead.length > 0
        ? JSON.stringify(rule.handledAhead)
        : null,
      idx,
      rule.createdAt,
      rule.updatedAt
    );
    insertEntityTags(db, "recurring", rule.id, rule.tags, nowIso);
  });

  const insertTx = db.prepare(
    `INSERT INTO finance_transactions (
       id, account_id, recurring_id, name, kind, amount, fee, currency,
       occurred_at, recorded_at, updated_at, note, sort_order
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  );
  finance.transactions.forEach((tx, idx) => {
    const recurringId =
      tx.recurringId && validRuleIds.has(tx.recurringId) ? tx.recurringId : null;
    insertTx.run(
      tx.id,
      tx.accountId,
      recurringId,
      tx.name,
      tx.kind,
      tx.amount,
      tx.fee,
      tx.currency,
      tx.occurredAt,
      tx.recordedAt,
      tx.updatedAt,
      tx.note ?? null,
      idx
    );
    insertEntityTags(db, "transaction", tx.id, tx.tags, nowIso);
  });
}

function writeTodosDomain(
  db: DatabaseSync,
  todos: WorkspaceTodosExport,
  nowIso: string
): void {
  db.exec(`DELETE FROM todo_slot_tasks;`);
  db.exec(`DELETE FROM todo_slots;`);
  db.exec(`DELETE FROM todo_task_comments;`);
  db.exec(`DELETE FROM todo_tasks;`);
  db.exec(`DELETE FROM todo_sections;`);
  db.exec(`DELETE FROM todo_projects;`);

  // Upsert global tag metadata from todos.labels (replaces TodoLabel table)
  for (const lbl of todos.labels) {
    ensureTagExists(db, lbl.name, nowIso, lbl.color, Boolean(lbl.favorite));
  }

  const insertProject = db.prepare(
    `INSERT INTO todo_projects (
       id, name, color, icon, description, cover, parent_id, favorite, view_layout, sort_order, created_at, trashed_at
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  );
  for (const proj of todos.projects) {
    insertProject.run(
      proj.id,
      proj.name,
      proj.color,
      proj.icon ?? null,
      proj.description ?? null,
      proj.cover ?? null,
      proj.parentId ?? null,
      proj.favorite ? 1 : 0,
      proj.viewLayout ?? null,
      proj.order,
      proj.createdAt,
      proj.trashedAt ?? null
    );
    insertEntityTags(db, "project", proj.id, proj.tags, nowIso);
  }

  const insertSection = db.prepare(
    `INSERT INTO todo_sections (
       id, project_id, parent_id, name, sort_order, collapsed, created_at
     ) VALUES (?, ?, ?, ?, ?, ?, ?)`
  );
  for (const sec of todos.sections) {
    insertSection.run(
      sec.id,
      sec.projectId,
      sec.parentId ?? null,
      sec.name,
      sec.order,
      sec.collapsed ? 1 : 0,
      sec.createdAt
    );
    insertEntityTags(db, "section", sec.id, sec.tags, nowIso);
  }

  const insertTask = db.prepare(
    `INSERT INTO todo_tasks (
       id, title, description, project_id, section_id, parent_id, priority,
       due_date, due_time, due_end_time, recurrence_frequency, recurrence_interval,
       recurrence_weekday, completed, completed_at, last_completed_date,
       sort_order, created_at, updated_at
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  );
  const insertComment = db.prepare(
    `INSERT INTO todo_task_comments (id, task_id, text, position, created_at)
     VALUES (?, ?, ?, ?, ?)`
  );

  for (const task of todos.tasks) {
    insertTask.run(
      task.id,
      task.title,
      task.description ?? null,
      task.projectId,
      task.sectionId ?? null,
      task.parentId ?? null,
      task.priority,
      task.dueDate ?? null,
      task.dueTime ?? null,
      task.dueEndTime ?? null,
      task.recurrence?.frequency ?? null,
      task.recurrence?.interval ?? null,
      task.recurrence?.weekday ?? null,
      task.completed ? 1 : 0,
      task.completedAt ?? null,
      task.lastCompletedDate ?? null,
      task.order,
      task.createdAt,
      task.updatedAt
    );
    insertEntityTags(db, "task", task.id, task.labels, nowIso);
    (task.comments ?? []).forEach((c, idx) => {
      insertComment.run(c.id, task.id, c.text, idx, c.createdAt);
    });
  }

  const insertSlot = db.prepare(
    `INSERT INTO todo_slots (
       id, name, date, start_time, end_time, recurrence_frequency,
       recurrence_interval, recurrence_weekday, sort_order, created_at, updated_at
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  );
  const insertSlotTask = db.prepare(
    `INSERT OR IGNORE INTO todo_slot_tasks (slot_id, task_id, position)
     VALUES (?, ?, ?)`
  );

  for (const slot of todos.slots ?? []) {
    insertSlot.run(
      slot.id,
      slot.name,
      slot.date,
      slot.startTime ?? null,
      slot.endTime ?? null,
      slot.recurrence?.frequency ?? null,
      slot.recurrence?.interval ?? null,
      slot.recurrence?.weekday ?? null,
      slot.order,
      slot.createdAt,
      slot.updatedAt
    );
    (slot.taskIds ?? []).forEach((taskId, pos) => {
      insertSlotTask.run(slot.id, taskId, pos);
    });
  }
}

function writeAgentDomain(db: DatabaseSync, agent: WorkspaceAgentExport): void {
  db.exec(`DELETE FROM agent_attachments;`);
  db.exec(`DELETE FROM agent_messages;`);
  db.exec(`DELETE FROM agent_sessions;`);
  db.exec(`DELETE FROM agent_profiles;`);

  const profiles: HermesAgentProfile[] =
    agent.agents && agent.agents.length > 0
      ? agent.agents
      : [{ ...DEFAULT_HERMES_AGENT, ...agent.config, isDefault: true }];

  const insertProfile = db.prepare(
    `INSERT INTO agent_profiles (
       id, username, is_default, base_url, api_key, routing_mode, endpoint_mode,
       model, stream, system_prompt, include_workspace_context, sort_order
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  );
  profiles.forEach((p, idx) => {
    insertProfile.run(
      p.id,
      p.username,
      p.isDefault ? 1 : 0,
      p.baseUrl,
      p.apiKey,
      p.routingMode,
      p.endpointMode,
      p.model,
      p.stream ? 1 : 0,
      p.systemPrompt,
      p.includeWorkspaceContext ? 1 : 0,
      idx
    );
  });

  const insertSession = db.prepare(
    `INSERT INTO agent_sessions (
       id, session_key, title, agent_id, active_run_id, last_response_id,
       sort_order, created_at, updated_at
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
  );
  const insertMessage = db.prepare(
    `INSERT INTO agent_messages (
       id, session_id, seq, role, content, agent_id, agent_username, run_id,
       response_id, endpoint_used, status, error, thinking, tool_steps_json,
       pending_interaction_json, created_at
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  );
  const insertAttachment = db.prepare(
    `INSERT INTO agent_attachments (
       id, message_id, position, kind, name, mime_type, size, data_url,
       text_content, doc_id, width, height
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  );

  agent.sessions.forEach((session, sIdx) => {
    insertSession.run(
      session.id,
      session.sessionKey,
      session.title,
      session.agentId ?? null,
      session.activeRunId ?? null,
      session.lastResponseId ?? null,
      sIdx,
      session.createdAt,
      session.updatedAt
    );

    session.messages.forEach((msg, mIdx) => {
      insertMessage.run(
        msg.id,
        session.id,
        mIdx,
        msg.role,
        msg.content,
        msg.agentId ?? null,
        msg.agentUsername ?? null,
        msg.runId ?? null,
        msg.responseId ?? null,
        msg.endpointUsed ?? null,
        msg.status ?? null,
        msg.error ?? null,
        msg.thinking ?? null,
        msg.toolSteps && msg.toolSteps.length > 0
          ? JSON.stringify(msg.toolSteps)
          : null,
        msg.pendingInteraction ? JSON.stringify(msg.pendingInteraction) : null,
        msg.createdAt
      );

      (msg.attachments ?? []).forEach((att, aIdx) => {
        insertAttachment.run(
          att.id,
          msg.id,
          aIdx,
          att.kind,
          att.name,
          att.mimeType,
          att.size,
          att.dataUrl ?? null,
          att.textContent ?? null,
          att.docId ?? null,
          att.width ?? null,
          att.height ?? null
        );
      });
    });
  });
}

function writeAssetsDomain(
  db: DatabaseSync,
  assetsDomain: WorkspaceAssetsExport
): void {
  db.exec(`DELETE FROM assets;`);
  db.exec(`DELETE FROM asset_projects;`);

  const insertProject = db.prepare(
    `INSERT INTO asset_projects (
       id, name, icon, description, cover, parent_id, sort_order, created_at, trashed_at
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
  );
  assetsDomain.projects.forEach((proj, idx) => {
    insertProject.run(
      proj.id,
      proj.name,
      proj.icon ?? null,
      proj.description ?? null,
      proj.cover ?? null,
      proj.parentId ?? null,
      idx,
      proj.createdAt,
      proj.trashedAt ?? null
    );
  });

  const insertAsset = db.prepare(
    `INSERT INTO assets (
       id, project_id, name, description, value, growth_rate, growth_period, growth_custom_days,
       currency, data_json, acquisitions_json, sort_order, created_at, updated_at
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  );
  assetsDomain.assets.forEach((asset, idx) => {
    insertAsset.run(
      asset.id,
      asset.projectId,
      asset.name,
      asset.description,
      asset.value,
      asset.growthRate ?? 0,
      asset.growthPeriod ?? null,
      asset.growthCustomDays ?? null,
      asset.currency,
      JSON.stringify(asset.data ?? {}),
      JSON.stringify(asset.acquisitions ?? []),
      idx,
      asset.createdAt,
      asset.updatedAt
    );
  });
}

/**
 * Atomically writes the specified domains (or all 5 domains) and updates `workspace_meta`
 * inside a single `BEGIN IMMEDIATE ... COMMIT` SQLite transaction.
 */
export function writeWorkspaceToDb(
  db: DatabaseSync,
  state: ServerWorkspaceState,
  domains: readonly WorkspaceDomain[] = [
    "docs",
    "finance",
    "todos",
    "assets",
    "agent",
  ],
  maxBackups?: number
): void {
  const domainSet = new Set<WorkspaceDomain>(domains);
  const nowIso = state.updatedAt;

  db.exec("BEGIN IMMEDIATE;");
  try {
    if (domainSet.has("docs")) {
      writeDocsDomain(db, state.docs, state.databases, nowIso);
    }
    if (domainSet.has("finance")) {
      writeFinanceDomain(db, state.finance, nowIso);
    }
    if (domainSet.has("todos")) {
      writeTodosDomain(db, state.todos, nowIso);
    }
    if (domainSet.has("assets")) {
      writeAssetsDomain(db, state.assets);
    }
    if (domainSet.has("agent")) {
      writeAgentDomain(db, state.agent);
    }

    const existingMeta = readMetaFromDb(db);
    const effectiveMaxBackups = maxBackups ?? existingMeta?.maxBackups ?? 100;

    db.prepare(
      `INSERT INTO workspace_meta (
         id, schema_version, version, docs_version, finance_version,
         todos_version, assets_version, agent_version, updated_at, max_backups
       ) VALUES (1, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET
         schema_version = excluded.schema_version,
         version = excluded.version,
         docs_version = excluded.docs_version,
         finance_version = excluded.finance_version,
         todos_version = excluded.todos_version,
         assets_version = excluded.assets_version,
         agent_version = excluded.agent_version,
         updated_at = excluded.updated_at,
         max_backups = excluded.max_backups`
    ).run(
      state.schemaVersion,
      state.version,
      state.domainVersions.docs,
      state.domainVersions.finance,
      state.domainVersions.todos,
      state.domainVersions.assets,
      state.domainVersions.agent,
      state.updatedAt,
      effectiveMaxBackups
    );

    db.exec("COMMIT;");
  } catch (error) {
    try {
      db.exec("ROLLBACK;");
    } catch {
      // Ignore rollback errors
    }
    throw error;
  }
}

// ============================================================================
// Full Workspace Reader
// ============================================================================

export function readWorkspaceFromDb(db: DatabaseSync): ServerWorkspaceState | null {
  const meta = readMetaFromDb(db);
  if (!meta) return null;

  // 1. Docs & Inline Databases
  const dbRows = db
    .prepare(
      `SELECT id, parent_doc_id, title, icon, description, locked, full_width,
              title_property_id, properties_json, views_json, trashed_at
       FROM inline_databases
       ORDER BY sort_order ASC`
    )
    .all() as Array<Record<string, unknown>>;

  const databases: InlineDatabase[] = dbRows.map((r) => ({
    id: String(r.id),
    parentDocId: String(r.parent_doc_id),
    title: String(r.title),
    titlePropertyId: String(r.title_property_id || "Name"),
    properties: parseJsonSafe<DatabasePropertySchema[]>(r.properties_json, []),
    views: parseJsonSafe<DatabaseView[]>(r.views_json, []),
    ...(r.icon ? { icon: String(r.icon) } : {}),
    ...(r.description ? { description: String(r.description) } : {}),
    ...(r.locked !== null && r.locked !== undefined
      ? { locked: Number(r.locked) === 1 }
      : {}),
    ...(Number(r.full_width) === 1 ? { fullWidth: true } : {}),
    ...(r.trashed_at ? { trashedAt: String(r.trashed_at) } : {}),
  }));

  const docTagsMap = readEntityTagsMap(db, "doc");
  const allBlockRows = db
    .prepare(
      `SELECT id, doc_id, parent_block_id, column_index, column_count, position,
              type, content, checked, start_number, indent, color, callout_icon,
              database_id, linked_doc_id, url, sync_group_id, todo_embed_json,
              whiteboard_json, table_json
       FROM doc_blocks
       ORDER BY doc_id, parent_block_id, column_index, position ASC`
    )
    .all() as Array<Record<string, unknown>>;

  const topBlocksByDoc = new Map<string, Array<Record<string, unknown>>>();
  const colBlocksByParent = new Map<string, Map<number, Array<Record<string, unknown>>>>();

  for (const row of allBlockRows) {
    const parentBlockId = row.parent_block_id ? String(row.parent_block_id) : null;
    if (!parentBlockId) {
      const docId = String(row.doc_id);
      const list = topBlocksByDoc.get(docId);
      if (list) list.push(row);
      else topBlocksByDoc.set(docId, [row]);
    } else {
      const colIdx = Number(row.column_index ?? 0);
      let colsMap = colBlocksByParent.get(parentBlockId);
      if (!colsMap) {
        colsMap = new Map();
        colBlocksByParent.set(parentBlockId, colsMap);
      }
      const list = colsMap.get(colIdx);
      if (list) list.push(row);
      else colsMap.set(colIdx, [row]);
    }
  }

  const hydrateBlock = (row: Record<string, unknown>): DocBlock => {
    const type = String(row.type) as BlockType;
    const block: DocBlock = {
      id: String(row.id),
      type,
      content: String(row.content ?? ""),
    };
    if (row.checked !== null && row.checked !== undefined) {
      block.checked = Number(row.checked) === 1;
    }
    if (row.start_number !== null && row.start_number !== undefined) {
      block.startNumber = Number(row.start_number);
    }
    if (row.indent !== null && row.indent !== undefined) {
      block.indent = Number(row.indent);
    }
    if (row.color) block.color = String(row.color) as DocBlock["color"];
    if (row.callout_icon) block.calloutIcon = String(row.callout_icon);
    if (row.database_id) block.databaseId = String(row.database_id);
    if (row.linked_doc_id) block.linkedDocId = String(row.linked_doc_id);
    if (row.url) block.url = String(row.url);
    if (row.sync_group_id) block.syncGroupId = String(row.sync_group_id);
    if (row.todo_embed_json) {
      const parsed = parseJsonSafe<TodoEmbedConfig | undefined>(
        row.todo_embed_json,
        undefined
      );
      if (parsed) block.todoEmbed = parsed;
    }
    if (row.whiteboard_json) {
      const parsed = parseJsonSafe<WhiteboardData | undefined>(
        row.whiteboard_json,
        undefined
      );
      if (parsed) block.whiteboard = parsed;
    }
    if (row.table_json) {
      const parsed = parseJsonSafe<TableData | undefined>(
        row.table_json,
        undefined
      );
      if (parsed) block.table = parsed;
    }
    if (type === "columns") {
      const colsMap = colBlocksByParent.get(block.id);
      const maxColFromChildren = colsMap
        ? Math.max(-1, ...Array.from(colsMap.keys()))
        : -1;
      const count = Math.max(
        Number(row.column_count ?? 0),
        maxColFromChildren + 1
      );
      const columns: DocBlock[][] = [];
      for (let c = 0; c < count; c += 1) {
        const childRows = colsMap?.get(c) ?? [];
        columns.push(childRows.map(hydrateBlock));
      }
      block.columns = columns;
    }
    return block;
  };

  const docRows = db
    .prepare(
      `SELECT id, title, parent_id, database_id, properties_json, favorite, icon,
              cover, full_width, peek_sub_pages, created_at, updated_at, trashed_at
       FROM docs
       ORDER BY sort_order ASC`
    )
    .all() as Array<Record<string, unknown>>;

  const docs: Doc[] = docRows.map((r) => {
    const id = String(r.id);
    const props = r.properties_json
      ? parseJsonSafe<Record<string, PropertyValue> | undefined>(
          r.properties_json,
          undefined
        )
      : undefined;
    const tags = docTagsMap.get(id);
    const blocks = (topBlocksByDoc.get(id) ?? []).map(hydrateBlock);
    return {
      id,
      title: String(r.title ?? ""),
      blocks,
      createdAt: String(r.created_at),
      updatedAt: String(r.updated_at),
      ...(r.parent_id ? { parentId: String(r.parent_id) } : {}),
      ...(r.database_id ? { databaseId: String(r.database_id) } : {}),
      ...(props ? { properties: props } : {}),
      ...(Number(r.favorite) === 1 ? { favorite: true } : {}),
      ...(r.icon ? { icon: String(r.icon) } : {}),
      ...(r.cover ? { cover: String(r.cover) } : {}),
      ...(Number(r.full_width) === 1 ? { fullWidth: true } : {}),
      ...(Number(r.peek_sub_pages) === 1 ? { peekSubPages: true } : {}),
      ...(tags && tags.length > 0 ? { tags } : {}),
      ...(r.trashed_at ? { trashedAt: String(r.trashed_at) } : {}),
    };
  });

  // 2. Finance
  const accountTagsMap = readEntityTagsMap(db, "account");
  const accountRows = db
    .prepare(
      `SELECT id, name, icon, description, cover, parent_id, created_at, trashed_at
       FROM finance_accounts
       ORDER BY sort_order ASC`
    )
    .all() as Array<Record<string, unknown>>;

  const accounts: FinanceAccount[] = accountRows.map((r) => {
    const id = String(r.id);
    const tags = accountTagsMap.get(id);
    return {
      id,
      name: String(r.name ?? ""),
      createdAt: String(r.created_at),
      ...(r.icon ? { icon: String(r.icon) } : {}),
      ...(r.description ? { description: String(r.description) } : {}),
      ...(r.cover ? { cover: String(r.cover) } : {}),
      ...(r.parent_id ? { parentId: String(r.parent_id) } : {}),
      ...(tags && tags.length > 0 ? { tags } : {}),
      ...(r.trashed_at ? { trashedAt: String(r.trashed_at) } : {}),
    };
  });

  const recurringTagsMap = readEntityTagsMap(db, "recurring");
  const ruleRows = db
    .prepare(
      `SELECT id, account_id, name, kind, amount, fee, currency, note, description,
              frequency, interval, start_at, next_index, end_at, paused, auto_add,
              handled_ahead_json, created_at, updated_at
       FROM finance_recurring_rules
       ORDER BY sort_order ASC`
    )
    .all() as Array<Record<string, unknown>>;

  const recurring: RecurringRule[] = ruleRows.map((r) => {
    const id = String(r.id);
    const handledAhead = r.handled_ahead_json
      ? parseJsonSafe<string[]>(r.handled_ahead_json, [])
      : [];
    return {
      id,
      accountId: String(r.account_id),
      name: String(r.name),
      kind: String(r.kind) as TransactionKind,
      amount: Number(r.amount),
      fee: Number(r.fee),
      currency: String(r.currency),
      tags: recurringTagsMap.get(id) ?? [],
      frequency: String(r.frequency) as RecurringFrequency,
      interval: Number(r.interval),
      startAt: String(r.start_at),
      nextIndex: Number(r.next_index),
      createdAt: String(r.created_at),
      updatedAt: String(r.updated_at),
      ...(r.note ? { note: String(r.note) } : {}),
      ...(r.description ? { description: String(r.description) } : {}),
      ...(r.end_at ? { endAt: String(r.end_at) } : {}),
      ...(Number(r.paused) === 1 ? { paused: true } : {}),
      ...(Number(r.auto_add) === 1 ? { autoAdd: true } : {}),
      ...(handledAhead.length > 0 ? { handledAhead } : {}),
    };
  });

  const txTagsMap = readEntityTagsMap(db, "transaction");
  const txRows = db
    .prepare(
      `SELECT id, account_id, recurring_id, name, kind, amount, fee, currency,
              occurred_at, recorded_at, updated_at, note
       FROM finance_transactions
       ORDER BY sort_order ASC`
    )
    .all() as Array<Record<string, unknown>>;

  const transactions: FinanceTransaction[] = txRows.map((r) => {
    const id = String(r.id);
    return {
      id,
      accountId: String(r.account_id),
      name: String(r.name),
      kind: String(r.kind) as TransactionKind,
      amount: Number(r.amount),
      fee: Number(r.fee),
      currency: String(r.currency),
      occurredAt: String(r.occurred_at),
      recordedAt: String(r.recorded_at),
      updatedAt: String(r.updated_at),
      tags: txTagsMap.get(id) ?? [],
      ...(r.note ? { note: String(r.note) } : {}),
      ...(r.recurring_id ? { recurringId: String(r.recurring_id) } : {}),
    };
  });

  // 3. Todos (global `tags` table populates `todos.labels`)
  const tagRows = db
    .prepare(`SELECT name, color, favorite FROM tags ORDER BY name ASC`)
    .all() as Array<Record<string, unknown>>;

  const labels: TodoLabel[] = tagRows.map((r) => ({
    id: String(r.name),
    name: String(r.name),
    color: String(r.color || "blue") as NotionColor,
    ...(Number(r.favorite) === 1 ? { favorite: true } : {}),
  }));

  const projectTagsMap = readEntityTagsMap(db, "project");
  const projectRows = db
    .prepare(
      `SELECT id, name, color, icon, description, cover, parent_id, favorite, view_layout, sort_order,
              created_at, trashed_at
       FROM todo_projects
       ORDER BY sort_order ASC, created_at ASC`
    )
    .all() as Array<Record<string, unknown>>;

  const projects: TodoProject[] = projectRows.map((r) => {
    const id = String(r.id);
    const tags = projectTagsMap.get(id);
    return {
      id,
      name: String(r.name ?? ""),
      color: String(r.color || "blue") as NotionColor,
      order: Number(r.sort_order),
      createdAt: String(r.created_at),
      ...(r.icon ? { icon: String(r.icon) } : {}),
      ...(r.description ? { description: String(r.description) } : {}),
      ...(r.cover ? { cover: String(r.cover) } : {}),
      ...(r.parent_id ? { parentId: String(r.parent_id) } : {}),
      ...(Number(r.favorite) === 1 ? { favorite: true } : {}),
      ...(r.view_layout ? { viewLayout: String(r.view_layout) as TodoViewLayout } : {}),
      ...(tags && tags.length > 0 ? { tags } : {}),
      ...(r.trashed_at ? { trashedAt: String(r.trashed_at) } : {}),
    };
  });

  const sectionTagsMap = readEntityTagsMap(db, "section");
  const sectionRows = db
    .prepare(
      `SELECT id, project_id, parent_id, name, sort_order, collapsed, created_at
       FROM todo_sections
       ORDER BY sort_order ASC, created_at ASC`
    )
    .all() as Array<Record<string, unknown>>;

  const sections: TodoSection[] = sectionRows.map((r) => {
    const id = String(r.id);
    const tags = sectionTagsMap.get(id);
    return {
      id,
      projectId: r.project_id === null ? null : String(r.project_id),
      name: String(r.name ?? ""),
      order: Number(r.sort_order),
      createdAt: String(r.created_at),
      ...(r.parent_id ? { parentId: String(r.parent_id) } : {}),
      ...(Number(r.collapsed) === 1 ? { collapsed: true } : {}),
      ...(tags && tags.length > 0 ? { tags } : {}),
    };
  });

  const taskTagsMap = readEntityTagsMap(db, "task");
  const commentRows = db
    .prepare(
      `SELECT id, task_id, text, created_at
       FROM todo_task_comments
       ORDER BY task_id, position ASC`
    )
    .all() as Array<Record<string, unknown>>;
  const commentsByTask = new Map<string, TodoComment[]>();
  for (const r of commentRows) {
    const taskId = String(r.task_id);
    const comment: TodoComment = {
      id: String(r.id),
      text: String(r.text),
      createdAt: String(r.created_at),
    };
    const list = commentsByTask.get(taskId);
    if (list) list.push(comment);
    else commentsByTask.set(taskId, [comment]);
  }

  const taskRows = db
    .prepare(
      `SELECT id, title, description, project_id, section_id, parent_id, priority,
              due_date, due_time, due_end_time, recurrence_frequency,
              recurrence_interval, recurrence_weekday, completed, completed_at,
              last_completed_date, sort_order, created_at, updated_at
       FROM todo_tasks
       ORDER BY sort_order ASC, created_at ASC`
    )
    .all() as Array<Record<string, unknown>>;

  const tasks: TodoTask[] = taskRows.map((r) => {
    const id = String(r.id);
    const recurrence: TodoRecurrence | undefined = r.recurrence_frequency
      ? {
          frequency: String(r.recurrence_frequency) as TodoRecurrenceFrequency,
          interval: Number(r.recurrence_interval ?? 1),
          ...(r.recurrence_weekday !== null && r.recurrence_weekday !== undefined
            ? { weekday: Number(r.recurrence_weekday) }
            : {}),
        }
      : undefined;
    const comments = commentsByTask.get(id);
    return {
      id,
      title: String(r.title ?? ""),
      projectId: r.project_id === null ? null : String(r.project_id),
      priority: Number(r.priority || 4) as TodoPriority,
      labels: taskTagsMap.get(id) ?? [],
      completed: Number(r.completed) === 1,
      order: Number(r.sort_order),
      createdAt: String(r.created_at),
      updatedAt: String(r.updated_at),
      ...(r.description ? { description: String(r.description) } : {}),
      ...(r.section_id ? { sectionId: String(r.section_id) } : {}),
      ...(r.parent_id ? { parentId: String(r.parent_id) } : {}),
      ...(r.due_date ? { dueDate: String(r.due_date) } : {}),
      ...(r.due_time ? { dueTime: String(r.due_time) } : {}),
      ...(r.due_end_time ? { dueEndTime: String(r.due_end_time) } : {}),
      ...(recurrence ? { recurrence } : {}),
      ...(r.completed_at ? { completedAt: String(r.completed_at) } : {}),
      ...(r.last_completed_date
        ? { lastCompletedDate: String(r.last_completed_date) }
        : {}),
      ...(comments && comments.length > 0 ? { comments } : {}),
    };
  });

  const slotTaskRows = db
    .prepare(
      `SELECT slot_id, task_id
       FROM todo_slot_tasks
       ORDER BY slot_id, position ASC`
    )
    .all() as Array<{ slot_id: string; task_id: string }>;
  const taskIdsBySlot = new Map<string, string[]>();
  for (const r of slotTaskRows) {
    const list = taskIdsBySlot.get(r.slot_id);
    if (list) list.push(r.task_id);
    else taskIdsBySlot.set(r.slot_id, [r.task_id]);
  }

  const slotRows = db
    .prepare(
      `SELECT id, name, date, start_time, end_time, recurrence_frequency,
              recurrence_interval, recurrence_weekday, sort_order, created_at, updated_at
       FROM todo_slots
       ORDER BY sort_order ASC, created_at ASC`
    )
    .all() as Array<Record<string, unknown>>;

  const slots: TodoSlot[] = slotRows.map((r) => {
    const id = String(r.id);
    const recurrence: TodoRecurrence | undefined = r.recurrence_frequency
      ? {
          frequency: String(r.recurrence_frequency) as TodoRecurrenceFrequency,
          interval: Number(r.recurrence_interval ?? 1),
          ...(r.recurrence_weekday !== null && r.recurrence_weekday !== undefined
            ? { weekday: Number(r.recurrence_weekday) }
            : {}),
        }
      : undefined;
    const taskIds = taskIdsBySlot.get(id);
    return {
      id,
      name: String(r.name ?? ""),
      date: String(r.date),
      order: Number(r.sort_order),
      createdAt: String(r.created_at),
      updatedAt: String(r.updated_at),
      ...(r.start_time ? { startTime: String(r.start_time) } : {}),
      ...(r.end_time ? { endTime: String(r.end_time) } : {}),
      ...(recurrence ? { recurrence } : {}),
      ...(taskIds && taskIds.length > 0 ? { taskIds } : {}),
    };
  });

  // 4. Agent
  const profileRows = db
    .prepare(
      `SELECT id, username, is_default, base_url, api_key, routing_mode,
              endpoint_mode, model, stream, system_prompt, include_workspace_context
       FROM agent_profiles
       ORDER BY sort_order ASC`
    )
    .all() as Array<Record<string, unknown>>;

  const agents: HermesAgentProfile[] =
    profileRows.length > 0
      ? profileRows.map((r) => ({
          id: String(r.id),
          username: String(r.username),
          isDefault: Number(r.is_default) === 1,
          baseUrl: String(r.base_url),
          apiKey: String(r.api_key ?? ""),
          routingMode: String(r.routing_mode) as HermesRoutingMode,
          endpointMode: String(r.endpoint_mode) as HermesEndpointMode,
          model: String(r.model),
          stream: Number(r.stream) === 1,
          systemPrompt: String(r.system_prompt ?? ""),
          includeWorkspaceContext: Number(r.include_workspace_context) === 1,
        }))
      : [{ ...DEFAULT_HERMES_AGENT }];

  const defaultProfile = agents.find((a) => a.isDefault) ?? agents[0];
  const config = defaultProfile
    ? {
        baseUrl: defaultProfile.baseUrl,
        apiKey: defaultProfile.apiKey,
        routingMode: defaultProfile.routingMode,
        endpointMode: defaultProfile.endpointMode,
        model: defaultProfile.model,
        stream: defaultProfile.stream,
        systemPrompt: defaultProfile.systemPrompt,
        includeWorkspaceContext: defaultProfile.includeWorkspaceContext,
      }
    : { ...DEFAULT_HERMES_CONFIG };

  const attRows = db
    .prepare(
      `SELECT id, message_id, kind, name, mime_type, size, data_url,
              text_content, doc_id, width, height
       FROM agent_attachments
       ORDER BY message_id, position ASC`
    )
    .all() as Array<Record<string, unknown>>;
  const attsByMessage = new Map<string, AgentAttachment[]>();
  for (const r of attRows) {
    const msgId = String(r.message_id);
    const att: AgentAttachment = {
      id: String(r.id),
      kind: String(r.kind) as AgentAttachment["kind"],
      name: String(r.name),
      mimeType: String(r.mime_type),
      size: Number(r.size),
      ...(r.data_url ? { dataUrl: String(r.data_url) } : {}),
      ...(r.text_content !== null && r.text_content !== undefined
        ? { textContent: String(r.text_content) }
        : {}),
      ...(r.doc_id ? { docId: String(r.doc_id) } : {}),
      ...(r.width !== null && r.width !== undefined
        ? { width: Number(r.width) }
        : {}),
      ...(r.height !== null && r.height !== undefined
        ? { height: Number(r.height) }
        : {}),
    };
    const list = attsByMessage.get(msgId);
    if (list) list.push(att);
    else attsByMessage.set(msgId, [att]);
  }

  const msgRows = db
    .prepare(
      `SELECT id, session_id, role, content, agent_id, agent_username, run_id,
              response_id, endpoint_used, status, error, thinking,
              tool_steps_json, pending_interaction_json, created_at
       FROM agent_messages
       ORDER BY session_id, seq ASC`
    )
    .all() as Array<Record<string, unknown>>;
  const msgsBySession = new Map<string, AgentChatMessage[]>();
  for (const r of msgRows) {
    const sessionId = String(r.session_id);
    const msgId = String(r.id);
    const toolSteps = r.tool_steps_json
      ? parseJsonSafe<AgentToolStep[]>(r.tool_steps_json, [])
      : [];
    const pendingInteraction = r.pending_interaction_json
      ? parseJsonSafe<PendingRunInteraction | undefined>(
          r.pending_interaction_json,
          undefined
        )
      : undefined;
    const attachments = attsByMessage.get(msgId);
    const msg: AgentChatMessage = {
      id: msgId,
      role: String(r.role) as AgentChatMessage["role"],
      content: String(r.content ?? ""),
      createdAt: String(r.created_at),
      ...(attachments && attachments.length > 0 ? { attachments } : {}),
      ...(r.agent_id ? { agentId: String(r.agent_id) } : {}),
      ...(r.agent_username ? { agentUsername: String(r.agent_username) } : {}),
      ...(r.run_id ? { runId: String(r.run_id) } : {}),
      ...(r.response_id ? { responseId: String(r.response_id) } : {}),
      ...(r.endpoint_used
        ? { endpointUsed: String(r.endpoint_used) as HermesEndpointMode }
        : {}),
      ...(r.status ? { status: String(r.status) as AgentChatMessage["status"] } : {}),
      ...(r.error ? { error: String(r.error) } : {}),
      ...(r.thinking ? { thinking: String(r.thinking) } : {}),
      ...(toolSteps.length > 0 ? { toolSteps } : {}),
      ...(pendingInteraction ? { pendingInteraction } : {}),
    };
    const list = msgsBySession.get(sessionId);
    if (list) list.push(msg);
    else msgsBySession.set(sessionId, [msg]);
  }

  const sessionRows = db
    .prepare(
      `SELECT id, session_key, title, agent_id, active_run_id, last_response_id,
              created_at, updated_at
       FROM agent_sessions
       ORDER BY sort_order ASC`
    )
    .all() as Array<Record<string, unknown>>;

  const sessions: AgentChatSession[] = sessionRows.map((r) => {
    const id = String(r.id);
    return {
      id,
      sessionKey: String(r.session_key),
      title: String(r.title),
      createdAt: String(r.created_at),
      updatedAt: String(r.updated_at),
      messages: msgsBySession.get(id) ?? [],
      ...(r.agent_id ? { agentId: String(r.agent_id) } : {}),
      ...(r.active_run_id ? { activeRunId: String(r.active_run_id) } : {}),
      ...(r.last_response_id ? { lastResponseId: String(r.last_response_id) } : {}),
    };
  });

  // 4b. Assets
  const assetProjectRows = db
    .prepare(
      `SELECT id, name, icon, description, cover, parent_id, created_at, trashed_at
       FROM asset_projects
       ORDER BY sort_order ASC, rowid ASC`
    )
    .all() as Array<Record<string, unknown>>;

  const assetProjects: AssetProject[] = assetProjectRows.map((r) => ({
    id: String(r.id),
    name: String(r.name ?? ""),
    ...(r.icon ? { icon: String(r.icon) } : {}),
    ...(r.description ? { description: String(r.description) } : {}),
    ...(r.cover ? { cover: String(r.cover) } : {}),
    ...(r.parent_id ? { parentId: String(r.parent_id) } : {}),
    createdAt: String(r.created_at),
    ...(r.trashed_at ? { trashedAt: String(r.trashed_at) } : {}),
  }));

  const assetRows = db
    .prepare(
      `SELECT id, project_id, name, description, value, growth_rate, growth_period,
              growth_custom_days, currency, data_json, acquisitions_json,
              created_at, updated_at
       FROM assets
       ORDER BY sort_order ASC, rowid ASC`
    )
    .all() as Array<Record<string, unknown>>;

  const assetItems: AssetItem[] = assetRows.map((r) => {
    const rawGrowth = Number(r.growth_rate);
    const period = r.growth_period
      ? (String(r.growth_period) as AssetGrowthPeriod)
      : undefined;
    const customDays =
      r.growth_custom_days !== null && r.growth_custom_days !== undefined
        ? Number(r.growth_custom_days)
        : undefined;
    return {
      id: String(r.id),
      projectId: String(r.project_id),
      name: String(r.name ?? ""),
      description: String(r.description ?? ""),
      value: Number(r.value) || 0,
      ...(Number.isFinite(rawGrowth) && rawGrowth !== 0
        ? { growthRate: rawGrowth }
        : {}),
      ...(period ? { growthPeriod: period } : {}),
      ...(period === "custom" &&
      customDays !== undefined &&
      Number.isFinite(customDays) &&
      customDays >= 1
        ? { growthCustomDays: customDays }
        : {}),
      currency: String(r.currency ?? "USD"),
      data: parseJsonSafe<AssetDataRecord>(r.data_json, {}),
      acquisitions: parseJsonSafe<AssetAcquisition[]>(r.acquisitions_json, []),
      createdAt: String(r.created_at),
      updatedAt: String(r.updated_at),
    };
  });

  return {
    format: WORKSPACE_EXPORT_FORMAT,
    schemaVersion: WORKSPACE_EXPORT_SCHEMA_VERSION,
    version: meta.version,
    domainVersions: meta.domainVersions,
    updatedAt: meta.updatedAt,
    docs,
    databases,
    finance: {
      accounts,
      transactions,
      recurring,
    },
    todos: {
      projects,
      sections,
      labels,
      tasks,
      ...(slots.length > 0 ? { slots } : {}),
    },
    assets: {
      projects: assetProjects,
      assets: assetItems,
    },
    agent: {
      config,
      agents,
      sessions,
    },
  };
}

// ============================================================================
// Backup Snapshot Helpers (`VACUUM INTO` + fast metadata inspection)
// ============================================================================

/** Writes a consistent, standalone SQLite backup snapshot via `VACUUM INTO`. */
export function createSqliteSnapshot(db: DatabaseSync, destPath: string): void {
  fs.mkdirSync(path.dirname(destPath), { recursive: true });
  const escaped = destPath.replace(/'/g, "''");
  db.exec(`VACUUM INTO '${escaped}';`);
}

/** Reads lightweight counts and version from a `.sqlite` backup file without hydrating full state. */
export function inspectSqliteSnapshot(
  filePath: string
): SqliteBackupSummary | null {
  let snapDb: DatabaseSync | null = null;
  try {
    snapDb = new DatabaseSync(filePath, { readOnly: true });
    const meta = readMetaFromDb(snapDb);
    if (!meta) return null;
    const countsRow = snapDb
      .prepare(
        `SELECT
           (SELECT COUNT(*) FROM docs) AS docs_count,
           (SELECT COUNT(*) FROM todo_tasks) AS tasks_count,
           (SELECT COUNT(*) FROM finance_transactions) AS tx_count,
           (SELECT COUNT(*) FROM agent_sessions) AS sessions_count`
      )
      .get() as Record<string, unknown>;

    return {
      version: meta.version,
      updatedAt: meta.updatedAt,
      counts: {
        docs: Number(countsRow?.docs_count ?? 0),
        tasks: Number(countsRow?.tasks_count ?? 0),
        transactions: Number(countsRow?.tx_count ?? 0),
        sessions: Number(countsRow?.sessions_count ?? 0),
      },
    };
  } catch {
    return null;
  } finally {
    try {
      snapDb?.close();
    } catch {
      // Ignore close error
    }
  }
}

/** Hydrates a full `ServerWorkspaceState` from a `.sqlite` backup file. */
export function readWorkspaceFromSqliteSnapshot(
  filePath: string
): ServerWorkspaceState | null {
  let snapDb: DatabaseSync | null = null;
  try {
    snapDb = new DatabaseSync(filePath, { readOnly: true });
    return readWorkspaceFromDb(snapDb);
  } finally {
    try {
      snapDb?.close();
    } catch {
      // Ignore close error
    }
  }
}
