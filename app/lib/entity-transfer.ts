import type { InlineDatabase } from "./database-types";
import { collectDeletedTree, normalizeDoc } from "./docs-storage";
import {
  collectSyncGroupIdsFromBlocks,
  parseWorkspaceImport,
  remapImportedBlocks,
  repairAccountHierarchy,
  repairTaskLinks,
  repairWorkspaceReferences,
  sanitizeImportedDatabase,
  WORKSPACE_EXPORT_FORMAT,
  type WorkspaceFinanceExport,
  type WorkspaceTodosExport,
} from "./docs-transfer";
import { createId, type Doc } from "./docs-utils";
import { slugifyEntityName } from "./entity-urls";
import {
  collectAccountSubtree,
  type FinanceAccount,
  type FinanceTransaction,
  normalizeAccount,
  normalizeRecurringRule,
  normalizeTransaction,
  type RecurringRule,
} from "./finance-utils";
import {
  collectProjectSubtree,
  normalizeLabel,
  normalizeLabelName,
  normalizeProject,
  normalizeSection,
  normalizeTask,
  repairProjectHierarchy,
  repairSectionHierarchy,
  type TodoLabel,
  type TodoProject,
  type TodoSection,
  type TodoTask,
} from "./todos-utils";

export const PAGE_EXPORT_FORMAT = "maa-page" as const;
export const ACCOUNT_EXPORT_FORMAT = "maa-account" as const;
export const PROJECT_EXPORT_FORMAT = "maa-project" as const;
export const ENTITY_EXPORT_SCHEMA_VERSION = 1 as const;

export interface PageExportBundle {
  format: typeof PAGE_EXPORT_FORMAT;
  schemaVersion: typeof ENTITY_EXPORT_SCHEMA_VERSION;
  exportedAt: string;
  rootDocId: string;
  docs: Doc[];
  databases: InlineDatabase[];
}

export interface AccountExportBundle {
  format: typeof ACCOUNT_EXPORT_FORMAT;
  schemaVersion: typeof ENTITY_EXPORT_SCHEMA_VERSION;
  exportedAt: string;
  rootAccountId: string;
  accounts: FinanceAccount[];
  transactions: FinanceTransaction[];
  recurring: RecurringRule[];
}

export interface ProjectExportBundle {
  format: typeof PROJECT_EXPORT_FORMAT;
  schemaVersion: typeof ENTITY_EXPORT_SCHEMA_VERSION;
  exportedAt: string;
  rootProjectId: string;
  projects: TodoProject[];
  sections: TodoSection[];
  labels: TodoLabel[];
  tasks: TodoTask[];
}

/** Triggers a browser download for a serialized JSON string. */
export function downloadJsonFile(filename: string, jsonContent: string): void {
  const blob = new Blob([jsonContent], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Builds a date-stamped filename for a single page, account, or project export. */
export function buildEntityExportFilename(
  kind: "page" | "account" | "project",
  name?: string | null,
  date = new Date()
): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  const slug = slugifyEntityName(name, 40) || `untitled-${kind}`;
  return `maa-${kind}-${slug}-${year}-${month}-${day}.json`;
}

// ============================================================================
// Page (Doc) Export & Import
// ============================================================================

/** Builds a self-contained JSON bundle for a page and its full subtree (nested pages & inline databases). */
export function buildPageExportBundle(
  rootDocId: string,
  docs: Doc[],
  databases: InlineDatabase[]
): PageExportBundle | null {
  const rootExists = docs.some((d) => d.id === rootDocId);
  if (!rootExists) return null;

  const { deletedDocIds: subtreeDocIds, deletedDbIds: subtreeDbIds } =
    collectDeletedTree(docs, databases, rootDocId);

  const exportedDocs: Doc[] = docs
    .filter((d) => subtreeDocIds.has(d.id))
    .map((d) => {
      const next: Doc = { ...d };
      delete next.trashedAt;
      if (d.id === rootDocId) {
        delete next.parentId;
        delete next.databaseId;
      }
      return next;
    });

  const exportedDbs: InlineDatabase[] = databases
    .filter((db) => subtreeDbIds.has(db.id))
    .map((db) => {
      const next: InlineDatabase = { ...db };
      delete next.trashedAt;
      return next;
    });

  return {
    format: PAGE_EXPORT_FORMAT,
    schemaVersion: ENTITY_EXPORT_SCHEMA_VERSION,
    exportedAt: new Date().toISOString(),
    rootDocId,
    docs: exportedDocs,
    databases: exportedDbs,
  };
}

export function serializePageExport(bundle: PageExportBundle): string {
  return JSON.stringify(bundle, null, 2);
}

export function parsePageImport(
  rawText: string
): { ok: true; bundle: PageExportBundle } | { ok: false; error: string } {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    return { ok: false, error: "File is not valid JSON." };
  }

  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    return { ok: false, error: "Invalid file: expected a JSON object." };
  }

  const obj = parsed as Record<string, unknown>;

  if (obj.format === ACCOUNT_EXPORT_FORMAT) {
    return {
      ok: false,
      error:
        "This file is a Finance account export. Import it from the Finance page.",
    };
  }
  if (obj.format === PROJECT_EXPORT_FORMAT) {
    return {
      ok: false,
      error: "This file is a Todos project export. Import it from the Todos page.",
    };
  }

  // Also allow importing docs from a full workspace export file.
  if (obj.format === WORKSPACE_EXPORT_FORMAT) {
    const ws = parseWorkspaceImport(rawText);
    if (!ws.ok) return { ok: false, error: ws.error };
    const activeDocs = ws.data.bundle.docs.filter((d) => !d.trashedAt);
    if (activeDocs.length === 0) {
      return {
        ok: false,
        error: "This workspace backup does not contain any active pages.",
      };
    }
    const activeDocIds = new Set(activeDocs.map((d) => d.id));
    const activeDbs = ws.data.bundle.databases.filter(
      (db) => !db.trashedAt && activeDocIds.has(db.parentDocId)
    );
    const rootDoc =
      activeDocs.find((d) => !d.parentId && !d.databaseId) ?? activeDocs[0];
    return {
      ok: true,
      bundle: {
        format: PAGE_EXPORT_FORMAT,
        schemaVersion: ENTITY_EXPORT_SCHEMA_VERSION,
        exportedAt: ws.data.bundle.exportedAt,
        rootDocId: rootDoc.id,
        docs: activeDocs,
        databases: activeDbs,
      },
    };
  }

  if (obj.format !== PAGE_EXPORT_FORMAT) {
    return {
      ok: false,
      error: "Unsupported file format. Expected an MAA page export (.json).",
    };
  }

  if (!Array.isArray(obj.docs)) {
    return { ok: false, error: 'Invalid page export: missing "docs" array.' };
  }
  if (obj.databases !== undefined && !Array.isArray(obj.databases)) {
    return {
      ok: false,
      error: 'Invalid page export: "databases" must be an array.',
    };
  }

  const docs: Doc[] = [];
  const seenDocIds = new Set<string>();
  for (const rawDoc of obj.docs) {
    const norm = normalizeDoc(rawDoc);
    if (!norm || seenDocIds.has(norm.id)) continue;
    delete norm.trashedAt;
    seenDocIds.add(norm.id);
    docs.push(norm);
  }

  if (docs.length === 0) {
    return {
      ok: false,
      error: "This file does not contain any valid page data.",
    };
  }

  const databases: InlineDatabase[] = [];
  const seenDbIds = new Set<string>();
  for (const rawDb of Array.isArray(obj.databases) ? obj.databases : []) {
    const norm = sanitizeImportedDatabase(rawDb);
    if (!norm || seenDbIds.has(norm.id)) continue;
    delete norm.trashedAt;
    seenDbIds.add(norm.id);
    databases.push(norm);
  }

  const rootDocId =
    typeof obj.rootDocId === "string" && seenDocIds.has(obj.rootDocId)
      ? obj.rootDocId
      : (docs.find((d) => !d.parentId && !d.databaseId)?.id ?? docs[0].id);

  return {
    ok: true,
    bundle: {
      format: PAGE_EXPORT_FORMAT,
      schemaVersion: ENTITY_EXPORT_SCHEMA_VERSION,
      exportedAt:
        typeof obj.exportedAt === "string"
          ? obj.exportedAt
          : new Date().toISOString(),
      rootDocId,
      docs,
      databases,
    },
  };
}

/** Remaps IDs and merges a parsed page bundle into existing docs/databases, returning the new root doc. */
export function preparePageImport(
  currentDocs: Doc[],
  currentDatabases: InlineDatabase[],
  bundle: PageExportBundle
): { docs: Doc[]; databases: InlineDatabase[]; rootDoc: Doc | null } {
  const currentDocIds = new Set(currentDocs.map((d) => d.id));
  const currentDbIds = new Set(currentDatabases.map((db) => db.id));
  const docIdMap = new Map<string, string>();
  const dbIdMap = new Map<string, string>();
  const syncGroupIdMap = new Map<string, string>();
  const rawSyncIds = new Set<string>();

  for (const doc of bundle.docs) {
    docIdMap.set(doc.id, createId());
    collectSyncGroupIdsFromBlocks(doc.blocks, rawSyncIds);
  }
  for (const syncId of rawSyncIds) {
    syncGroupIdMap.set(syncId, createId());
  }
  for (const db of bundle.databases) {
    dbIdMap.set(db.id, createId());
  }

  const remappedDbs: InlineDatabase[] = bundle.databases.map((db) => ({
    ...db,
    id: dbIdMap.get(db.id) ?? createId(),
    parentDocId: docIdMap.get(db.parentDocId) ?? db.parentDocId,
    properties: db.properties.map((prop) => {
      if (!prop.relationDatabaseId) return prop;
      const mappedTarget = dbIdMap.get(prop.relationDatabaseId);
      if (mappedTarget) {
        return { ...prop, relationDatabaseId: mappedTarget };
      }
      if (currentDbIds.has(prop.relationDatabaseId)) {
        return prop;
      }
      const nextProp = { ...prop };
      delete nextProp.relationDatabaseId;
      return nextProp;
    }),
  }));

  const dbSchemaByNewId = new Map(remappedDbs.map((db) => [db.id, db]));

  const remappedDocs: Doc[] = bundle.docs.map((doc) => {
    const isRoot = doc.id === bundle.rootDocId;
    const nextId = docIdMap.get(doc.id) ?? createId();
    const nextDbId =
      !isRoot && doc.databaseId ? dbIdMap.get(doc.databaseId) : undefined;
    const nextParentId =
      !isRoot && doc.parentId ? docIdMap.get(doc.parentId) : undefined;

    let nextProperties = doc.properties;
    if (nextProperties && nextDbId) {
      const schema = dbSchemaByNewId.get(nextDbId);
      if (schema) {
        const relationPropIds = new Set(
          schema.properties
            .filter((prop) => prop.type === "relation")
            .map((prop) => prop.id)
        );
        if (relationPropIds.size > 0) {
          const updatedProps = { ...nextProperties };
          for (const propId of relationPropIds) {
            const val = updatedProps[propId];
            if (Array.isArray(val)) {
              updatedProps[propId] = val.map((id) => docIdMap.get(id) ?? id);
            }
          }
          nextProperties = updatedProps;
        }
      }
    }

    const nextDoc: Doc = {
      ...doc,
      id: nextId,
      blocks: remapImportedBlocks(
        doc.blocks,
        docIdMap,
        dbIdMap,
        syncGroupIdMap,
        currentDocIds,
        currentDbIds
      ),
    };
    delete nextDoc.trashedAt;
    if (nextParentId) nextDoc.parentId = nextParentId;
    else delete nextDoc.parentId;
    if (nextDbId) nextDoc.databaseId = nextDbId;
    else delete nextDoc.databaseId;
    if (nextProperties) nextDoc.properties = nextProperties;
    return nextDoc;
  });

  const repaired = repairWorkspaceReferences(
    [...currentDocs, ...remappedDocs],
    [...currentDatabases, ...remappedDbs]
  );

  const newRootId = docIdMap.get(bundle.rootDocId);
  const rootDoc = newRootId
    ? (repaired.docs.find((d) => d.id === newRootId) ?? null)
    : null;

  return { ...repaired, rootDoc };
}

// ============================================================================
// Finance Account Export & Import
// ============================================================================

/** Builds a self-contained JSON bundle for a finance account, its sub-accounts, transactions, and recurring rules. */
export function buildAccountExportBundle(
  rootAccountId: string,
  accounts: FinanceAccount[],
  transactions: FinanceTransaction[],
  recurring: RecurringRule[]
): AccountExportBundle | null {
  const rootExists = accounts.some((a) => a.id === rootAccountId);
  if (!rootExists) return null;

  const subtreeIds = collectAccountSubtree(accounts, rootAccountId);

  const exportedAccounts: FinanceAccount[] = accounts
    .filter((a) => subtreeIds.has(a.id))
    .map((a) => {
      const next: FinanceAccount = { ...a };
      delete next.trashedAt;
      if (a.id === rootAccountId) {
        delete next.parentId;
      }
      return next;
    });

  const exportedTransactions = transactions.filter((t) =>
    subtreeIds.has(t.accountId)
  );
  const exportedRecurring = recurring.filter((r) => subtreeIds.has(r.accountId));

  return {
    format: ACCOUNT_EXPORT_FORMAT,
    schemaVersion: ENTITY_EXPORT_SCHEMA_VERSION,
    exportedAt: new Date().toISOString(),
    rootAccountId,
    accounts: exportedAccounts,
    transactions: exportedTransactions,
    recurring: exportedRecurring,
  };
}

export function serializeAccountExport(bundle: AccountExportBundle): string {
  return JSON.stringify(bundle, null, 2);
}

export function parseAccountImport(
  rawText: string
): { ok: true; bundle: AccountExportBundle } | { ok: false; error: string } {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    return { ok: false, error: "File is not valid JSON." };
  }

  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    return { ok: false, error: "Invalid file: expected a JSON object." };
  }

  const obj = parsed as Record<string, unknown>;

  if (obj.format === PAGE_EXPORT_FORMAT) {
    return {
      ok: false,
      error: "This file is a Docs page export. Import it from the Docs page.",
    };
  }
  if (obj.format === PROJECT_EXPORT_FORMAT) {
    return {
      ok: false,
      error: "This file is a Todos project export. Import it from the Todos page.",
    };
  }

  // Also allow importing finance accounts from a full workspace backup.
  if (obj.format === WORKSPACE_EXPORT_FORMAT) {
    const ws = parseWorkspaceImport(rawText);
    if (!ws.ok) return { ok: false, error: ws.error };
    const fin = ws.data.bundle.finance;
    const activeAccounts = (fin?.accounts ?? []).filter((a) => !a.trashedAt);
    if (!fin || activeAccounts.length === 0) {
      return {
        ok: false,
        error: "This workspace backup does not contain any active accounts.",
      };
    }
    const activeIds = new Set(activeAccounts.map((a) => a.id));
    const rootAcc =
      activeAccounts.find((a) => !a.parentId) ?? activeAccounts[0];
    return {
      ok: true,
      bundle: {
        format: ACCOUNT_EXPORT_FORMAT,
        schemaVersion: ENTITY_EXPORT_SCHEMA_VERSION,
        exportedAt: ws.data.bundle.exportedAt,
        rootAccountId: rootAcc.id,
        accounts: activeAccounts,
        transactions: fin.transactions.filter((t) => activeIds.has(t.accountId)),
        recurring: fin.recurring.filter((r) => activeIds.has(r.accountId)),
      },
    };
  }

  if (obj.format !== ACCOUNT_EXPORT_FORMAT) {
    return {
      ok: false,
      error:
        "Unsupported file format. Expected an MAA finance account export (.json).",
    };
  }

  if (!Array.isArray(obj.accounts)) {
    return {
      ok: false,
      error: 'Invalid account export: missing "accounts" array.',
    };
  }
  if (obj.transactions !== undefined && !Array.isArray(obj.transactions)) {
    return {
      ok: false,
      error: 'Invalid account export: "transactions" must be an array.',
    };
  }
  if (obj.recurring !== undefined && !Array.isArray(obj.recurring)) {
    return {
      ok: false,
      error: 'Invalid account export: "recurring" must be an array.',
    };
  }

  const accounts: FinanceAccount[] = [];
  const seenAccountIds = new Set<string>();
  for (const rawAcc of obj.accounts) {
    const norm = normalizeAccount(rawAcc);
    if (!norm || seenAccountIds.has(norm.id)) continue;
    delete norm.trashedAt;
    seenAccountIds.add(norm.id);
    accounts.push(norm);
  }

  const repairedAccounts = repairAccountHierarchy(accounts);
  if (repairedAccounts.length === 0) {
    return {
      ok: false,
      error: "This file does not contain any valid account data.",
    };
  }

  const validAccountIds = new Set(repairedAccounts.map((a) => a.id));

  const transactions: FinanceTransaction[] = [];
  const seenTxIds = new Set<string>();
  for (const rawTx of Array.isArray(obj.transactions) ? obj.transactions : []) {
    const norm = normalizeTransaction(rawTx);
    if (!norm || seenTxIds.has(norm.id) || !validAccountIds.has(norm.accountId)) {
      continue;
    }
    seenTxIds.add(norm.id);
    transactions.push(norm);
  }

  const recurring: RecurringRule[] = [];
  const seenRuleIds = new Set<string>();
  for (const rawRule of Array.isArray(obj.recurring) ? obj.recurring : []) {
    const norm = normalizeRecurringRule(rawRule);
    if (
      !norm ||
      seenRuleIds.has(norm.id) ||
      !validAccountIds.has(norm.accountId)
    ) {
      continue;
    }
    seenRuleIds.add(norm.id);
    recurring.push(norm);
  }

  const rootAccountId =
    typeof obj.rootAccountId === "string" && validAccountIds.has(obj.rootAccountId)
      ? obj.rootAccountId
      : (repairedAccounts.find((a) => !a.parentId)?.id ?? repairedAccounts[0].id);

  return {
    ok: true,
    bundle: {
      format: ACCOUNT_EXPORT_FORMAT,
      schemaVersion: ENTITY_EXPORT_SCHEMA_VERSION,
      exportedAt:
        typeof obj.exportedAt === "string"
          ? obj.exportedAt
          : new Date().toISOString(),
      rootAccountId,
      accounts: repairedAccounts,
      transactions,
      recurring,
    },
  };
}

/** Remaps IDs and merges a parsed account bundle into existing finance state, returning the new root account. */
export function prepareAccountImport(
  current: WorkspaceFinanceExport,
  bundle: AccountExportBundle
): { state: WorkspaceFinanceExport; rootAccount: FinanceAccount | null } {
  const accountIdMap = new Map<string, string>();
  for (const account of bundle.accounts) {
    accountIdMap.set(account.id, createId());
  }

  const remappedAccounts: FinanceAccount[] = bundle.accounts.map((account) => {
    const isRoot = account.id === bundle.rootAccountId;
    const nextId = accountIdMap.get(account.id) ?? createId();
    const nextParentId =
      !isRoot && account.parentId
        ? accountIdMap.get(account.parentId)
        : undefined;
    const nextAccount: FinanceAccount = { ...account, id: nextId };
    delete nextAccount.trashedAt;
    if (nextParentId && nextParentId !== nextId) {
      nextAccount.parentId = nextParentId;
    } else {
      delete nextAccount.parentId;
    }
    return nextAccount;
  });

  const recurringIdMap = new Map<string, string>();
  const remappedRecurring: RecurringRule[] = [];
  for (const rule of bundle.recurring) {
    const nextAccountId = accountIdMap.get(rule.accountId);
    if (!nextAccountId) continue;
    const nextRuleId = createId();
    recurringIdMap.set(rule.id, nextRuleId);
    remappedRecurring.push({
      ...rule,
      id: nextRuleId,
      accountId: nextAccountId,
    });
  }

  const remappedTransactions: FinanceTransaction[] = [];
  for (const tx of bundle.transactions) {
    const nextAccountId = accountIdMap.get(tx.accountId);
    if (!nextAccountId) continue;
    const mappedRuleId = tx.recurringId
      ? recurringIdMap.get(tx.recurringId)
      : undefined;
    let nextId = createId();
    if (tx.recurringId && mappedRuleId) {
      const prefix = `rec-${tx.recurringId}-`;
      if (tx.id.startsWith(prefix)) {
        nextId = `rec-${mappedRuleId}-${tx.id.slice(prefix.length)}`;
      }
    }
    const nextTx: FinanceTransaction = {
      ...tx,
      id: nextId,
      accountId: nextAccountId,
    };
    if (mappedRuleId) nextTx.recurringId = mappedRuleId;
    else delete nextTx.recurringId;
    remappedTransactions.push(nextTx);
  }

  const mergedAccounts = repairAccountHierarchy([
    ...current.accounts,
    ...remappedAccounts,
  ]);
  const newRootId = accountIdMap.get(bundle.rootAccountId);
  const rootAccount = newRootId
    ? (mergedAccounts.find((a) => a.id === newRootId) ?? null)
    : null;

  return {
    state: {
      accounts: mergedAccounts,
      transactions: [...current.transactions, ...remappedTransactions],
      recurring: [...current.recurring, ...remappedRecurring],
      lastCurrency: current.lastCurrency,
      includeSubAccounts: current.includeSubAccounts,
    },
    rootAccount,
  };
}

// ============================================================================
// Todo Project Export & Import
// ============================================================================

/** Builds a self-contained JSON bundle for a todo project, its sub-projects, sections, tasks, and used labels. */
export function buildProjectExportBundle(
  rootProjectId: string,
  projects: TodoProject[],
  sections: TodoSection[],
  labels: TodoLabel[],
  tasks: TodoTask[]
): ProjectExportBundle | null {
  const rootExists = projects.some((p) => p.id === rootProjectId);
  if (!rootExists) return null;

  const subtreeIds = collectProjectSubtree(projects, rootProjectId);

  const exportedProjects: TodoProject[] = projects
    .filter((p) => subtreeIds.has(p.id))
    .map((p) => {
      const next: TodoProject = { ...p };
      delete next.trashedAt;
      if (p.id === rootProjectId) {
        delete next.parentId;
      }
      return next;
    });

  const exportedSections = sections.filter(
    (s) => s.projectId !== null && subtreeIds.has(s.projectId)
  );
  const exportedTasks = tasks.filter(
    (t) => t.projectId !== null && subtreeIds.has(t.projectId)
  );

  const usedLabelNames = new Set<string>();
  for (const task of exportedTasks) {
    for (const lbl of task.labels) {
      const norm = normalizeLabelName(lbl);
      if (norm) usedLabelNames.add(norm);
    }
  }
  const exportedLabels = labels.filter((l) =>
    usedLabelNames.has(normalizeLabelName(l.name))
  );

  return {
    format: PROJECT_EXPORT_FORMAT,
    schemaVersion: ENTITY_EXPORT_SCHEMA_VERSION,
    exportedAt: new Date().toISOString(),
    rootProjectId,
    projects: exportedProjects,
    sections: exportedSections,
    labels: exportedLabels,
    tasks: exportedTasks,
  };
}

export function serializeProjectExport(bundle: ProjectExportBundle): string {
  return JSON.stringify(bundle, null, 2);
}

export function parseProjectImport(
  rawText: string
): { ok: true; bundle: ProjectExportBundle } | { ok: false; error: string } {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    return { ok: false, error: "File is not valid JSON." };
  }

  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    return { ok: false, error: "Invalid file: expected a JSON object." };
  }

  const obj = parsed as Record<string, unknown>;

  if (obj.format === PAGE_EXPORT_FORMAT) {
    return {
      ok: false,
      error: "This file is a Docs page export. Import it from the Docs page.",
    };
  }
  if (obj.format === ACCOUNT_EXPORT_FORMAT) {
    return {
      ok: false,
      error:
        "This file is a Finance account export. Import it from the Finance page.",
    };
  }

  // Also allow importing projects from a full workspace backup.
  if (obj.format === WORKSPACE_EXPORT_FORMAT) {
    const ws = parseWorkspaceImport(rawText);
    if (!ws.ok) return { ok: false, error: ws.error };
    const todos = ws.data.bundle.todos;
    const activeProjects = (todos?.projects ?? []).filter((p) => !p.trashedAt);
    if (!todos || activeProjects.length === 0) {
      return {
        ok: false,
        error: "This workspace backup does not contain any active projects.",
      };
    }
    const activeIds = new Set(activeProjects.map((p) => p.id));
    const rootProj =
      activeProjects.find((p) => !p.parentId) ?? activeProjects[0];
    return {
      ok: true,
      bundle: {
        format: PROJECT_EXPORT_FORMAT,
        schemaVersion: ENTITY_EXPORT_SCHEMA_VERSION,
        exportedAt: ws.data.bundle.exportedAt,
        rootProjectId: rootProj.id,
        projects: activeProjects,
        sections: todos.sections.filter(
          (s) => s.projectId !== null && activeIds.has(s.projectId)
        ),
        labels: todos.labels,
        tasks: todos.tasks.filter(
          (t) => t.projectId !== null && activeIds.has(t.projectId)
        ),
      },
    };
  }

  if (obj.format !== PROJECT_EXPORT_FORMAT) {
    return {
      ok: false,
      error:
        "Unsupported file format. Expected an MAA todo project export (.json).",
    };
  }

  if (!Array.isArray(obj.projects)) {
    return {
      ok: false,
      error: 'Invalid project export: missing "projects" array.',
    };
  }
  for (const key of ["sections", "labels", "tasks"] as const) {
    if (obj[key] !== undefined && !Array.isArray(obj[key])) {
      return {
        ok: false,
        error: `Invalid project export: "${key}" must be an array.`,
      };
    }
  }

  const projectsList: TodoProject[] = [];
  const seenProjectIds = new Set<string>();
  for (const rawProj of obj.projects) {
    const norm = normalizeProject(rawProj);
    if (!norm || seenProjectIds.has(norm.id)) continue;
    delete norm.trashedAt;
    seenProjectIds.add(norm.id);
    projectsList.push(norm);
  }

  const repairedProjects = repairProjectHierarchy(projectsList);
  if (repairedProjects.length === 0) {
    return {
      ok: false,
      error: "This file does not contain any valid project data.",
    };
  }

  const validProjectIds = new Set(repairedProjects.map((p) => p.id));

  const sections: TodoSection[] = [];
  const seenSectionIds = new Set<string>();
  for (const rawSec of Array.isArray(obj.sections) ? obj.sections : []) {
    const norm = normalizeSection(rawSec);
    if (
      !norm ||
      seenSectionIds.has(norm.id) ||
      norm.projectId === null ||
      !validProjectIds.has(norm.projectId)
    ) {
      continue;
    }
    seenSectionIds.add(norm.id);
    sections.push(norm);
  }
  const repairedSections = repairSectionHierarchy(sections);
  const sectionById = new Map(repairedSections.map((s) => [s.id, s]));

  const labelsMap = new Map<string, TodoLabel>();
  for (const rawLbl of Array.isArray(obj.labels) ? obj.labels : []) {
    const norm = normalizeLabel(rawLbl);
    if (norm && !labelsMap.has(norm.name)) {
      labelsMap.set(norm.name, norm);
    }
  }

  const tasksList: TodoTask[] = [];
  const seenTaskIds = new Set<string>();
  for (const rawTask of Array.isArray(obj.tasks) ? obj.tasks : []) {
    const norm = normalizeTask(rawTask);
    if (
      !norm ||
      seenTaskIds.has(norm.id) ||
      norm.projectId === null ||
      !validProjectIds.has(norm.projectId)
    ) {
      continue;
    }
    seenTaskIds.add(norm.id);
    tasksList.push(norm);
  }

  const rootProjectId =
    typeof obj.rootProjectId === "string" &&
    validProjectIds.has(obj.rootProjectId)
      ? obj.rootProjectId
      : (repairedProjects.find((p) => !p.parentId)?.id ??
        repairedProjects[0].id);

  return {
    ok: true,
    bundle: {
      format: PROJECT_EXPORT_FORMAT,
      schemaVersion: ENTITY_EXPORT_SCHEMA_VERSION,
      exportedAt:
        typeof obj.exportedAt === "string"
          ? obj.exportedAt
          : new Date().toISOString(),
      rootProjectId,
      projects: repairedProjects,
      sections: repairedSections,
      labels: [...labelsMap.values()],
      tasks: repairTaskLinks(tasksList, validProjectIds, sectionById),
    },
  };
}

/** Remaps IDs and merges a parsed project bundle into existing todos state, returning the new root project. */
export function prepareProjectImport(
  current: WorkspaceTodosExport,
  bundle: ProjectExportBundle
): { state: WorkspaceTodosExport; rootProject: TodoProject | null } {
  const projectIdMap = new Map<string, string>();
  for (const project of bundle.projects) {
    projectIdMap.set(project.id, createId());
  }

  const remappedProjects: TodoProject[] = bundle.projects.map((project) => {
    const isRoot = project.id === bundle.rootProjectId;
    const nextId = projectIdMap.get(project.id) ?? createId();
    const nextParentId =
      !isRoot && project.parentId
        ? projectIdMap.get(project.parentId)
        : undefined;
    const next: TodoProject = { ...project, id: nextId };
    delete next.trashedAt;
    if (nextParentId && nextParentId !== nextId) {
      next.parentId = nextParentId;
    } else {
      delete next.parentId;
    }
    return next;
  });

  const sectionIdMap = new Map<string, string>();
  const keptSections: Array<{ section: TodoSection; nextProjectId: string }> = [];
  for (const section of bundle.sections) {
    if (!section.projectId) continue;
    const nextProjectId = projectIdMap.get(section.projectId);
    if (!nextProjectId) continue;
    const nextId = createId();
    sectionIdMap.set(section.id, nextId);
    keptSections.push({ section, nextProjectId });
  }
  const remappedSections: TodoSection[] = keptSections.map(
    ({ section, nextProjectId }) => {
      const nextId = sectionIdMap.get(section.id)!;
      const nextParentId = section.parentId
        ? sectionIdMap.get(section.parentId)
        : undefined;
      const next: TodoSection = {
        ...section,
        id: nextId,
        projectId: nextProjectId,
      };
      if (nextParentId && nextParentId !== nextId) {
        next.parentId = nextParentId;
      } else {
        delete next.parentId;
      }
      return next;
    }
  );

  const taskIdMap = new Map<string, string>();
  for (const task of bundle.tasks) {
    taskIdMap.set(task.id, createId());
  }

  const remappedTasks: TodoTask[] = [];
  for (const task of bundle.tasks) {
    const nextId = taskIdMap.get(task.id) ?? createId();
    if (!task.projectId) continue;
    const nextProjectId = projectIdMap.get(task.projectId);
    if (!nextProjectId) continue;
    const nextSectionId = task.sectionId
      ? sectionIdMap.get(task.sectionId)
      : undefined;
    const nextParentId = task.parentId
      ? taskIdMap.get(task.parentId)
      : undefined;
    const nextTask: TodoTask = {
      ...task,
      id: nextId,
      projectId: nextProjectId,
      ...(task.comments
        ? {
            comments: task.comments.map((c) => ({
              ...c,
              id: createId(),
            })),
          }
        : {}),
    };
    if (nextSectionId) nextTask.sectionId = nextSectionId;
    else delete nextTask.sectionId;
    if (nextParentId && nextParentId !== nextId) nextTask.parentId = nextParentId;
    else delete nextTask.parentId;
    remappedTasks.push(nextTask);
  }

  const mergedProjects = repairProjectHierarchy([
    ...current.projects,
    ...remappedProjects,
  ]);
  const mergedSections = repairSectionHierarchy([
    ...current.sections,
    ...remappedSections,
  ]);
  const validProjectIds = new Set(mergedProjects.map((p) => p.id));
  const sectionById = new Map(mergedSections.map((s) => [s.id, s]));

  const labelByName = new Map<string, TodoLabel>();
  for (const lbl of current.labels) {
    const key = normalizeLabelName(lbl.name);
    if (key) labelByName.set(key, lbl);
  }
  for (const lbl of bundle.labels) {
    const key = normalizeLabelName(lbl.name);
    if (key && !labelByName.has(key)) {
      labelByName.set(key, { ...lbl, id: createId(), name: key });
    }
  }

  const newRootId = projectIdMap.get(bundle.rootProjectId);
  const rootProject = newRootId
    ? (mergedProjects.find((p) => p.id === newRootId) ?? null)
    : null;

  return {
    state: {
      projects: mergedProjects,
      sections: mergedSections,
      labels: [...labelByName.values()],
      tasks: repairTaskLinks(
        [...current.tasks, ...remappedTasks],
        validProjectIds,
        sectionById
      ),
    },
    rootProject,
  };
}
