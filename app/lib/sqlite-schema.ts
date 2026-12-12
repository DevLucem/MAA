import type { DatabaseSync } from "node:sqlite";

/**
 * Relational SQLite schema for MAA workspace storage.
 * Uses WAL mode, foreign keys (deferred on tree/mutual refs), and a unified global
 * `tags` + `entity_tags` tagging system covering docs, accounts, transactions,
 * recurring rules, projects, sections, and tasks.
 */
export const SQLITE_SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS workspace_meta (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  schema_version INTEGER NOT NULL DEFAULT 3,
  version INTEGER NOT NULL DEFAULT 1,
  docs_version INTEGER NOT NULL DEFAULT 1,
  finance_version INTEGER NOT NULL DEFAULT 1,
  todos_version INTEGER NOT NULL DEFAULT 1,
  assets_version INTEGER NOT NULL DEFAULT 1,
  agent_version INTEGER NOT NULL DEFAULT 1,
  updated_at TEXT NOT NULL,
  max_backups INTEGER NOT NULL DEFAULT 100
);

-- ============================================================================
-- Global Tags (replaces TodoLabel + per-domain tag lists)
-- ============================================================================

CREATE TABLE IF NOT EXISTS tags (
  name TEXT PRIMARY KEY,
  color TEXT NOT NULL DEFAULT 'blue',
  favorite INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS entity_tags (
  entity_type TEXT NOT NULL CHECK (
    entity_type IN ('doc', 'account', 'transaction', 'recurring', 'project', 'section', 'task')
  ),
  entity_id TEXT NOT NULL,
  tag_name TEXT NOT NULL REFERENCES tags(name) ON DELETE CASCADE ON UPDATE CASCADE,
  position INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (entity_type, entity_id, tag_name)
);

CREATE INDEX IF NOT EXISTS idx_entity_tags_tag
  ON entity_tags(tag_name, entity_type);
CREATE INDEX IF NOT EXISTS idx_entity_tags_entity
  ON entity_tags(entity_type, entity_id, position);

-- ============================================================================
-- Docs Domain
-- ============================================================================

CREATE TABLE IF NOT EXISTS inline_databases (
  id TEXT PRIMARY KEY,
  parent_doc_id TEXT NOT NULL REFERENCES docs(id) ON DELETE CASCADE DEFERRABLE INITIALLY DEFERRED,
  title TEXT NOT NULL,
  icon TEXT,
  description TEXT,
  locked INTEGER,
  full_width INTEGER NOT NULL DEFAULT 0,
  title_property_id TEXT NOT NULL DEFAULT 'Name',
  properties_json TEXT NOT NULL,
  views_json TEXT NOT NULL,
  sort_order INTEGER NOT NULL DEFAULT 0,
  trashed_at TEXT
);

CREATE TABLE IF NOT EXISTS docs (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL DEFAULT '',
  parent_id TEXT REFERENCES docs(id) ON DELETE SET NULL DEFERRABLE INITIALLY DEFERRED,
  database_id TEXT REFERENCES inline_databases(id) ON DELETE CASCADE DEFERRABLE INITIALLY DEFERRED,
  properties_json TEXT,
  favorite INTEGER NOT NULL DEFAULT 0,
  icon TEXT,
  cover TEXT,
  full_width INTEGER NOT NULL DEFAULT 0,
  peek_sub_pages INTEGER NOT NULL DEFAULT 0,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  trashed_at TEXT
);

CREATE TABLE IF NOT EXISTS doc_blocks (
  id TEXT PRIMARY KEY,
  doc_id TEXT NOT NULL REFERENCES docs(id) ON DELETE CASCADE DEFERRABLE INITIALLY DEFERRED,
  parent_block_id TEXT REFERENCES doc_blocks(id) ON DELETE CASCADE DEFERRABLE INITIALLY DEFERRED,
  column_index INTEGER,
  column_count INTEGER,
  position INTEGER NOT NULL,
  type TEXT NOT NULL,
  content TEXT NOT NULL DEFAULT '',
  checked INTEGER,
  start_number INTEGER,
  indent INTEGER,
  color TEXT,
  callout_icon TEXT,
  database_id TEXT,
  linked_doc_id TEXT,
  url TEXT,
  sync_group_id TEXT,
  todo_embed_json TEXT,
  whiteboard_json TEXT,
  table_json TEXT
);

CREATE INDEX IF NOT EXISTS idx_docs_parent ON docs(parent_id);
CREATE INDEX IF NOT EXISTS idx_docs_database ON docs(database_id);
CREATE INDEX IF NOT EXISTS idx_blocks_doc_pos ON doc_blocks(doc_id, parent_block_id, column_index, position);
CREATE INDEX IF NOT EXISTS idx_blocks_sync_group ON doc_blocks(sync_group_id) WHERE sync_group_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_blocks_linked_doc ON doc_blocks(linked_doc_id) WHERE linked_doc_id IS NOT NULL;

-- ============================================================================
-- Finance Domain
-- ============================================================================

CREATE TABLE IF NOT EXISTS finance_accounts (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL DEFAULT '',
  icon TEXT,
  description TEXT,
  cover TEXT,
  parent_id TEXT REFERENCES finance_accounts(id) ON DELETE SET NULL DEFERRABLE INITIALLY DEFERRED,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  trashed_at TEXT
);

CREATE TABLE IF NOT EXISTS finance_recurring_rules (
  id TEXT PRIMARY KEY,
  account_id TEXT NOT NULL REFERENCES finance_accounts(id) ON DELETE CASCADE DEFERRABLE INITIALLY DEFERRED,
  name TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('expense', 'income')),
  amount REAL NOT NULL,
  fee REAL NOT NULL DEFAULT 0,
  currency TEXT NOT NULL,
  note TEXT,
  description TEXT,
  frequency TEXT NOT NULL CHECK (frequency IN ('daily', 'weekly', 'monthly', 'yearly')),
  interval INTEGER NOT NULL DEFAULT 1,
  start_at TEXT NOT NULL,
  next_index INTEGER NOT NULL DEFAULT 0,
  end_at TEXT,
  paused INTEGER NOT NULL DEFAULT 0,
  auto_add INTEGER NOT NULL DEFAULT 0,
  handled_ahead_json TEXT,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS finance_transactions (
  id TEXT PRIMARY KEY,
  account_id TEXT NOT NULL REFERENCES finance_accounts(id) ON DELETE CASCADE DEFERRABLE INITIALLY DEFERRED,
  recurring_id TEXT REFERENCES finance_recurring_rules(id) ON DELETE SET NULL DEFERRABLE INITIALLY DEFERRED,
  name TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('expense', 'income')),
  amount REAL NOT NULL,
  fee REAL NOT NULL DEFAULT 0,
  currency TEXT NOT NULL,
  occurred_at TEXT NOT NULL,
  recorded_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  note TEXT,
  sort_order INTEGER NOT NULL DEFAULT 0
);

CREATE INDEX IF NOT EXISTS idx_tx_account_occurred ON finance_transactions(account_id, occurred_at DESC);

-- ============================================================================
-- Todos Domain
-- ============================================================================

CREATE TABLE IF NOT EXISTS todo_projects (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL DEFAULT '',
  color TEXT NOT NULL DEFAULT 'blue',
  icon TEXT,
  description TEXT,
  cover TEXT,
  parent_id TEXT REFERENCES todo_projects(id) ON DELETE SET NULL DEFERRABLE INITIALLY DEFERRED,
  favorite INTEGER NOT NULL DEFAULT 0,
  view_layout TEXT CHECK (view_layout IN ('list', 'board')),
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  trashed_at TEXT
);

CREATE TABLE IF NOT EXISTS todo_sections (
  id TEXT PRIMARY KEY,
  project_id TEXT REFERENCES todo_projects(id) ON DELETE CASCADE DEFERRABLE INITIALLY DEFERRED,
  parent_id TEXT REFERENCES todo_sections(id) ON DELETE SET NULL DEFERRABLE INITIALLY DEFERRED,
  name TEXT NOT NULL DEFAULT '',
  sort_order INTEGER NOT NULL DEFAULT 0,
  collapsed INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS todo_tasks (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL DEFAULT '',
  description TEXT,
  project_id TEXT REFERENCES todo_projects(id) ON DELETE CASCADE DEFERRABLE INITIALLY DEFERRED,
  section_id TEXT REFERENCES todo_sections(id) ON DELETE SET NULL DEFERRABLE INITIALLY DEFERRED,
  parent_id TEXT REFERENCES todo_tasks(id) ON DELETE CASCADE DEFERRABLE INITIALLY DEFERRED,
  priority INTEGER NOT NULL DEFAULT 4 CHECK (priority BETWEEN 1 AND 4),
  due_date TEXT,
  due_time TEXT,
  due_end_time TEXT,
  recurrence_frequency TEXT,
  recurrence_interval INTEGER,
  recurrence_weekday INTEGER,
  completed INTEGER NOT NULL DEFAULT 0,
  completed_at TEXT,
  last_completed_date TEXT,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS todo_task_comments (
  id TEXT PRIMARY KEY,
  task_id TEXT NOT NULL REFERENCES todo_tasks(id) ON DELETE CASCADE DEFERRABLE INITIALLY DEFERRED,
  text TEXT NOT NULL,
  position INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS todo_slots (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL DEFAULT '',
  date TEXT NOT NULL,
  start_time TEXT,
  end_time TEXT,
  recurrence_frequency TEXT,
  recurrence_interval INTEGER,
  recurrence_weekday INTEGER,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS todo_slot_tasks (
  slot_id TEXT NOT NULL REFERENCES todo_slots(id) ON DELETE CASCADE DEFERRABLE INITIALLY DEFERRED,
  task_id TEXT NOT NULL REFERENCES todo_tasks(id) ON DELETE CASCADE DEFERRABLE INITIALLY DEFERRED,
  position INTEGER NOT NULL,
  PRIMARY KEY (slot_id, task_id)
);

CREATE INDEX IF NOT EXISTS idx_tasks_project_section ON todo_tasks(project_id, section_id, completed, sort_order);
CREATE INDEX IF NOT EXISTS idx_tasks_due ON todo_tasks(due_date, completed);

-- ============================================================================
-- Assets Domain
-- ============================================================================

CREATE TABLE IF NOT EXISTS asset_projects (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL DEFAULT '',
  icon TEXT,
  description TEXT,
  cover TEXT,
  parent_id TEXT REFERENCES asset_projects(id) ON DELETE SET NULL DEFERRABLE INITIALLY DEFERRED,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  trashed_at TEXT
);

CREATE TABLE IF NOT EXISTS assets (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES asset_projects(id) ON DELETE CASCADE DEFERRABLE INITIALLY DEFERRED,
  name TEXT NOT NULL DEFAULT '',
  description TEXT NOT NULL DEFAULT '',
  value REAL NOT NULL DEFAULT 0,
  growth_rate REAL NOT NULL DEFAULT 0,
  growth_period TEXT,
  growth_custom_days INTEGER,
  currency TEXT NOT NULL DEFAULT 'USD',
  data_json TEXT NOT NULL DEFAULT '{}',
  acquisitions_json TEXT NOT NULL DEFAULT '[]',
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_assets_project ON assets(project_id, sort_order);

-- ============================================================================
-- Agent Domain
-- ============================================================================

CREATE TABLE IF NOT EXISTS agent_profiles (
  id TEXT PRIMARY KEY,
  username TEXT NOT NULL,
  is_default INTEGER NOT NULL DEFAULT 0,
  base_url TEXT NOT NULL,
  api_key TEXT NOT NULL DEFAULT '',
  routing_mode TEXT NOT NULL CHECK (routing_mode IN ('proxy', 'direct')),
  endpoint_mode TEXT NOT NULL CHECK (endpoint_mode IN ('chat', 'runs', 'responses')),
  model TEXT NOT NULL,
  stream INTEGER NOT NULL DEFAULT 1,
  system_prompt TEXT NOT NULL,
  include_workspace_context INTEGER NOT NULL DEFAULT 0,
  sort_order INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS agent_sessions (
  id TEXT PRIMARY KEY,
  session_key TEXT NOT NULL,
  title TEXT NOT NULL,
  agent_id TEXT,
  active_run_id TEXT,
  last_response_id TEXT,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS agent_messages (
  id TEXT PRIMARY KEY,
  session_id TEXT NOT NULL REFERENCES agent_sessions(id) ON DELETE CASCADE DEFERRABLE INITIALLY DEFERRED,
  seq INTEGER NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('user', 'assistant', 'system')),
  content TEXT NOT NULL DEFAULT '',
  agent_id TEXT,
  agent_username TEXT,
  run_id TEXT,
  response_id TEXT,
  endpoint_used TEXT,
  status TEXT,
  error TEXT,
  thinking TEXT,
  tool_steps_json TEXT,
  pending_interaction_json TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS agent_attachments (
  id TEXT PRIMARY KEY,
  message_id TEXT NOT NULL REFERENCES agent_messages(id) ON DELETE CASCADE DEFERRABLE INITIALLY DEFERRED,
  position INTEGER NOT NULL DEFAULT 0,
  kind TEXT NOT NULL CHECK (kind IN ('image', 'file', 'doc')),
  name TEXT NOT NULL,
  mime_type TEXT NOT NULL,
  size INTEGER NOT NULL,
  data_url TEXT,
  text_content TEXT,
  doc_id TEXT,
  width INTEGER,
  height INTEGER
);

CREATE INDEX IF NOT EXISTS idx_messages_session_seq ON agent_messages(session_id, seq);

-- ============================================================================
-- Tag Cleanup Triggers (keep entity_tags orphan-free on row deletes)
-- ============================================================================

CREATE TRIGGER IF NOT EXISTS trg_docs_del_tags AFTER DELETE ON docs BEGIN
  DELETE FROM entity_tags WHERE entity_type = 'doc' AND entity_id = OLD.id;
END;

CREATE TRIGGER IF NOT EXISTS trg_accounts_del_tags AFTER DELETE ON finance_accounts BEGIN
  DELETE FROM entity_tags WHERE entity_type = 'account' AND entity_id = OLD.id;
END;

CREATE TRIGGER IF NOT EXISTS trg_tx_del_tags AFTER DELETE ON finance_transactions BEGIN
  DELETE FROM entity_tags WHERE entity_type = 'transaction' AND entity_id = OLD.id;
END;

CREATE TRIGGER IF NOT EXISTS trg_recurring_del_tags AFTER DELETE ON finance_recurring_rules BEGIN
  DELETE FROM entity_tags WHERE entity_type = 'recurring' AND entity_id = OLD.id;
END;

CREATE TRIGGER IF NOT EXISTS trg_projects_del_tags AFTER DELETE ON todo_projects BEGIN
  DELETE FROM entity_tags WHERE entity_type = 'project' AND entity_id = OLD.id;
END;

CREATE TRIGGER IF NOT EXISTS trg_sections_del_tags AFTER DELETE ON todo_sections BEGIN
  DELETE FROM entity_tags WHERE entity_type = 'section' AND entity_id = OLD.id;
END;

CREATE TRIGGER IF NOT EXISTS trg_tasks_del_tags AFTER DELETE ON todo_tasks BEGIN
  DELETE FROM entity_tags WHERE entity_type = 'task' AND entity_id = OLD.id;
END;

-- ============================================================================
-- Authentication & Sessions
-- ============================================================================

CREATE TABLE IF NOT EXISTS auth_config (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  password_hash TEXT,
  signing_secret TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS auth_sessions (
  id TEXT PRIMARY KEY,
  token_hash TEXT NOT NULL,
  user_agent TEXT,
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  last_seen_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_auth_sessions_expires
  ON auth_sessions(expires_at);
`;

function ensureColumn(
  db: DatabaseSync,
  table: string,
  column: string,
  definition: string
): void {
  const columns = db
    .prepare(`PRAGMA table_info(${table})`)
    .all() as Array<{ name?: string }>;
  if (!columns.some((col) => col.name === column)) {
    db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition};`);
  }
}

const initializedDbs = new WeakSet<DatabaseSync>();

/** Runs `initializeSqliteSchema` at most once per `DatabaseSync` instance per module load (HMR-safe). */
export function ensureSqliteSchemaOnce(db: DatabaseSync): void {
  if (initializedDbs.has(db)) return;
  initializeSqliteSchema(db);
  initializedDbs.add(db);
}

/** Configures SQLite pragmas and ensures all tables, indexes, and triggers exist. */
export function initializeSqliteSchema(db: DatabaseSync): void {
  db.exec("PRAGMA journal_mode = WAL;");
  db.exec("PRAGMA synchronous = NORMAL;");
  db.exec("PRAGMA foreign_keys = ON;");
  db.exec("PRAGMA busy_timeout = 5000;");
  db.exec(SQLITE_SCHEMA_SQL);
  ensureColumn(db, "finance_accounts", "description", "TEXT");
  ensureColumn(db, "finance_accounts", "cover", "TEXT");
  ensureColumn(db, "todo_projects", "description", "TEXT");
  ensureColumn(db, "todo_projects", "cover", "TEXT");
  ensureColumn(db, "doc_blocks", "table_json", "TEXT");
  ensureColumn(db, "assets", "growth_rate", "REAL NOT NULL DEFAULT 0");
  ensureColumn(db, "assets", "growth_period", "TEXT");
  ensureColumn(db, "assets", "growth_custom_days", "INTEGER");
  ensureColumn(
    db,
    "workspace_meta",
    "assets_version",
    "INTEGER NOT NULL DEFAULT 1"
  );
  initializedDbs.add(db);
}
