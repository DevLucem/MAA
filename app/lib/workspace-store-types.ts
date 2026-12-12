import {
  type AssetItem,
  type AssetProject,
  normalizeAssetItem,
  normalizeAssetProject,
  repairAssetProjectHierarchy,
} from "./assets-utils";
import type { InlineDatabase } from "./database-types";
import {
  normalizeDatabase,
  normalizeDoc,
  type NormalizeDocOptions,
} from "./docs-storage";
import {
  repairAccountHierarchy,
  repairWorkspaceReferences,
  WORKSPACE_EXPORT_FORMAT,
  WORKSPACE_EXPORT_SCHEMA_VERSION,
  type WorkspaceAgentExport,
  type WorkspaceAssetsExport,
  type WorkspaceFinanceExport,
  type WorkspaceTodosExport,
} from "./docs-transfer";
import type { Doc } from "./docs-utils";
import {
  type FinanceAccount,
  type FinanceTransaction,
  normalizeAccount,
  normalizeRecurringRule,
  normalizeTransaction,
  type RecurringRule,
} from "./finance-utils";
import {
  DEFAULT_HERMES_AGENT,
  DEFAULT_HERMES_CONFIG,
  normalizeAgentProfiles,
  normalizeAgentSessions,
  normalizeHermesConfig,
} from "./hermes-client";
import {
  normalizeLabel,
  normalizeLabelName,
  normalizeProject,
  normalizeSection,
  normalizeSlot,
  normalizeTask,
  repairProjectHierarchy,
  repairSectionHierarchy,
  type TodoLabel,
  type TodoProject,
  type TodoSection,
  type TodoSlot,
  type TodoTask,
} from "./todos-utils";

export type WorkspaceDomain = "docs" | "finance" | "todos" | "assets" | "agent";
export type DomainVersions = Record<WorkspaceDomain, number>;

export interface ServerWorkspaceState {
  format: typeof WORKSPACE_EXPORT_FORMAT;
  schemaVersion: typeof WORKSPACE_EXPORT_SCHEMA_VERSION;
  version: number;
  domainVersions: DomainVersions;
  updatedAt: string;
  docs: Doc[];
  databases: InlineDatabase[];
  finance: WorkspaceFinanceExport;
  todos: WorkspaceTodosExport;
  assets: WorkspaceAssetsExport;
  agent: WorkspaceAgentExport;
}

const DEFAULT_UPDATED_AT = "2026-11-22T00:00:00.000Z";

function normalizePositiveInt(raw: unknown, fallback: number): number {
  if (typeof raw === "number" && Number.isFinite(raw) && raw >= 1) {
    return Math.floor(raw);
  }
  return fallback;
}

export function normalizeDomainVersions(
  raw: unknown,
  fallbackVersion = 1
): DomainVersions {
  const obj =
    raw && typeof raw === "object" && !Array.isArray(raw)
      ? (raw as Record<string, unknown>)
      : {};
  return {
    docs: normalizePositiveInt(obj.docs, fallbackVersion),
    finance: normalizePositiveInt(obj.finance, fallbackVersion),
    todos: normalizePositiveInt(obj.todos, fallbackVersion),
    assets: normalizePositiveInt(obj.assets, fallbackVersion),
    agent: normalizePositiveInt(obj.agent, fallbackVersion),
  };
}

export function createEmptyWorkspaceState(
  updatedAt = DEFAULT_UPDATED_AT
): ServerWorkspaceState {
  return {
    format: WORKSPACE_EXPORT_FORMAT,
    schemaVersion: WORKSPACE_EXPORT_SCHEMA_VERSION,
    version: 1,
    domainVersions: { docs: 1, finance: 1, todos: 1, assets: 1, agent: 1 },
    updatedAt,
    docs: [],
    databases: [],
    finance: {
      accounts: [],
      transactions: [],
      recurring: [],
    },
    todos: {
      projects: [],
      sections: [],
      labels: [],
      tasks: [],
    },
    assets: {
      projects: [],
      assets: [],
    },
    agent: {
      config: { ...DEFAULT_HERMES_CONFIG },
      agents: [{ ...DEFAULT_HERMES_AGENT }],
      sessions: [],
    },
  };
}

function repairTodoTaskRefs(
  tasks: TodoTask[],
  validProjectIds: ReadonlySet<string>,
  sectionById: ReadonlyMap<string, TodoSection>
): TodoTask[] {
  const cleaned = tasks
    .filter((t) => t.projectId === null || validProjectIds.has(t.projectId))
    .map((t) => {
      const next: TodoTask = { ...t };
      if (next.sectionId) {
        const sec = sectionById.get(next.sectionId);
        if (!sec || sec.projectId !== next.projectId) {
          delete next.sectionId;
        }
      }
      return next;
    });

  const byId = new Map(cleaned.map((t) => [t.id, t]));
  for (const task of cleaned) {
    if (!task.parentId) continue;
    if (!byId.has(task.parentId) || task.parentId === task.id) {
      delete task.parentId;
      continue;
    }
    const seen = new Set<string>([task.id]);
    let curr = byId.get(task.parentId);
    while (curr) {
      if (seen.has(curr.id)) {
        delete task.parentId;
        break;
      }
      seen.add(curr.id);
      curr = curr.parentId ? byId.get(curr.parentId) : undefined;
    }
  }

  return cleaned;
}

/** Validates and normalizes an untrusted workspace state object for server or client use. */
export function normalizeServerWorkspaceState(
  raw: unknown,
  options?: NormalizeDocOptions
): ServerWorkspaceState {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return createEmptyWorkspaceState();
  }

  const obj = raw as Record<string, unknown>;
  const version = normalizePositiveInt(obj.version, 1);
  const domainVersions = normalizeDomainVersions(obj.domainVersions, version);
  const updatedAt =
    typeof obj.updatedAt === "string" && obj.updatedAt.trim()
      ? obj.updatedAt
      : DEFAULT_UPDATED_AT;

  // Docs & Databases
  const docsRaw = Array.isArray(obj.docs) ? obj.docs : [];
  const docsList: Doc[] = [];
  const seenDocIds = new Set<string>();
  for (const rawDoc of docsRaw) {
    const doc = normalizeDoc(rawDoc, options);
    if (!doc || seenDocIds.has(doc.id)) continue;
    seenDocIds.add(doc.id);
    docsList.push(doc);
  }

  const dbsRaw = Array.isArray(obj.databases) ? obj.databases : [];
  const dbsList: InlineDatabase[] = [];
  const seenDbIds = new Set<string>();
  for (const rawDb of dbsRaw) {
    const db = normalizeDatabase(rawDb);
    if (!db || seenDbIds.has(db.id)) continue;
    seenDbIds.add(db.id);
    dbsList.push(db);
  }

  const repairedDocsState = repairWorkspaceReferences(docsList, dbsList);

  // Finance
  const finObj =
    obj.finance && typeof obj.finance === "object" && !Array.isArray(obj.finance)
      ? (obj.finance as Record<string, unknown>)
      : {};
  const accountsList: FinanceAccount[] = [];
  const seenAccountIds = new Set<string>();
  for (const rawAcc of Array.isArray(finObj.accounts) ? finObj.accounts : []) {
    const acc = normalizeAccount(rawAcc);
    if (!acc || seenAccountIds.has(acc.id)) continue;
    seenAccountIds.add(acc.id);
    accountsList.push(acc);
  }
  const repairedAccounts = repairAccountHierarchy(accountsList);
  const validAccountIds = new Set(repairedAccounts.map((a) => a.id));

  const txList: FinanceTransaction[] = [];
  const seenTxIds = new Set<string>();
  for (const rawTx of Array.isArray(finObj.transactions)
    ? finObj.transactions
    : []) {
    const tx = normalizeTransaction(rawTx);
    if (!tx || seenTxIds.has(tx.id) || !validAccountIds.has(tx.accountId)) {
      continue;
    }
    seenTxIds.add(tx.id);
    txList.push(tx);
  }

  const recurringList: RecurringRule[] = [];
  const seenRuleIds = new Set<string>();
  for (const rawRule of Array.isArray(finObj.recurring)
    ? finObj.recurring
    : []) {
    const rule = normalizeRecurringRule(rawRule);
    if (
      !rule ||
      seenRuleIds.has(rule.id) ||
      !validAccountIds.has(rule.accountId)
    ) {
      continue;
    }
    seenRuleIds.add(rule.id);
    recurringList.push(rule);
  }

  const finance: WorkspaceFinanceExport = {
    accounts: repairedAccounts,
    transactions: txList,
    recurring: recurringList,
  };

  // Todos
  const todosObj =
    obj.todos && typeof obj.todos === "object" && !Array.isArray(obj.todos)
      ? (obj.todos as Record<string, unknown>)
      : {};
  const projectsList: TodoProject[] = [];
  const seenProjectIds = new Set<string>();
  for (const rawProj of Array.isArray(todosObj.projects)
    ? todosObj.projects
    : []) {
    const proj = normalizeProject(rawProj);
    if (!proj || seenProjectIds.has(proj.id)) continue;
    seenProjectIds.add(proj.id);
    projectsList.push(proj);
  }
  const repairedProjects = repairProjectHierarchy(projectsList);
  const validProjectIds = new Set(repairedProjects.map((p) => p.id));

  const sectionsList: TodoSection[] = [];
  const seenSectionIds = new Set<string>();
  for (const rawSec of Array.isArray(todosObj.sections)
    ? todosObj.sections
    : []) {
    const sec = normalizeSection(rawSec);
    if (
      !sec ||
      seenSectionIds.has(sec.id) ||
      (sec.projectId !== null && !validProjectIds.has(sec.projectId))
    ) {
      continue;
    }
    seenSectionIds.add(sec.id);
    sectionsList.push(sec);
  }
  const repairedSections = repairSectionHierarchy(sectionsList);
  const sectionById = new Map(repairedSections.map((s) => [s.id, s]));

  const labelByName = new Map<string, TodoLabel>();
  for (const rawLbl of Array.isArray(todosObj.labels) ? todosObj.labels : []) {
    const lbl = normalizeLabel(rawLbl);
    const cleanName = lbl ? normalizeLabelName(lbl.name) : "";
    if (lbl && cleanName && !labelByName.has(cleanName)) {
      labelByName.set(cleanName, { ...lbl, name: cleanName });
    }
  }

  const tasksList: TodoTask[] = [];
  const seenTaskIds = new Set<string>();
  for (const rawTask of Array.isArray(todosObj.tasks) ? todosObj.tasks : []) {
    const task = normalizeTask(rawTask);
    if (
      !task ||
      seenTaskIds.has(task.id) ||
      (task.projectId !== null && !validProjectIds.has(task.projectId))
    ) {
      continue;
    }
    seenTaskIds.add(task.id);
    tasksList.push(task);
  }

  const repairedTasks = repairTodoTaskRefs(
    tasksList,
    validProjectIds,
    sectionById
  );
  const validTaskIds = new Set(repairedTasks.map((t) => t.id));
  const slotsList: TodoSlot[] = [];
  const seenSlotIds = new Set<string>();
  for (const rawSlot of Array.isArray(todosObj.slots) ? todosObj.slots : []) {
    const slot = normalizeSlot(rawSlot);
    if (!slot || seenSlotIds.has(slot.id)) continue;
    seenSlotIds.add(slot.id);
    if (slot.taskIds) {
      const kept = slot.taskIds.filter((id) => validTaskIds.has(id));
      if (kept.length > 0) slot.taskIds = kept;
      else delete slot.taskIds;
    }
    slotsList.push(slot);
  }

  const todos: WorkspaceTodosExport = {
    projects: repairedProjects,
    sections: repairedSections,
    labels: [...labelByName.values()],
    tasks: repairedTasks,
    ...(slotsList.length > 0 ? { slots: slotsList } : {}),
  };

  // Assets
  const assetsObj =
    obj.assets && typeof obj.assets === "object" && !Array.isArray(obj.assets)
      ? (obj.assets as Record<string, unknown>)
      : {};
  const assetProjectsList: AssetProject[] = [];
  const seenAssetProjectIds = new Set<string>();
  for (const rawProj of Array.isArray(assetsObj.projects)
    ? assetsObj.projects
    : []) {
    const proj = normalizeAssetProject(rawProj);
    if (!proj || seenAssetProjectIds.has(proj.id)) continue;
    seenAssetProjectIds.add(proj.id);
    assetProjectsList.push(proj);
  }
  const repairedAssetProjects = repairAssetProjectHierarchy(assetProjectsList);
  const validAssetProjectIds = new Set(repairedAssetProjects.map((p) => p.id));

  const assetItemsList: AssetItem[] = [];
  const seenAssetIds = new Set<string>();
  for (const rawItem of Array.isArray(assetsObj.assets)
    ? assetsObj.assets
    : []) {
    const item = normalizeAssetItem(rawItem);
    if (!item || seenAssetIds.has(item.id)) continue;
    if (!validAssetProjectIds.has(item.projectId)) continue;
    seenAssetIds.add(item.id);
    assetItemsList.push(item);
  }
  const assets: WorkspaceAssetsExport = {
    projects: repairedAssetProjects,
    assets: assetItemsList,
  };

  // Agent
  const agentObj =
    obj.agent && typeof obj.agent === "object" && !Array.isArray(obj.agent)
      ? (obj.agent as Record<string, unknown>)
      : {};
  const agentsList = normalizeAgentProfiles(agentObj.agents, agentObj.config);
  const defaultAgent = agentsList.find((a) => a.isDefault) ?? agentsList[0];
  const agent: WorkspaceAgentExport = {
    config: normalizeHermesConfig(defaultAgent ?? agentObj.config),
    agents: agentsList,
    sessions: normalizeAgentSessions(agentObj.sessions),
  };

  return {
    format: WORKSPACE_EXPORT_FORMAT,
    schemaVersion: WORKSPACE_EXPORT_SCHEMA_VERSION,
    version,
    domainVersions,
    updatedAt,
    docs: repairedDocsState.docs,
    databases: repairedDocsState.databases,
    finance,
    todos,
    assets,
    agent,
  };
}

/** Returns true only when all workspace domains have no user content and default agent settings. */
export function isWorkspaceStateEmpty(state: ServerWorkspaceState): boolean {
  const hasDocs = state.docs.length > 0 || state.databases.length > 0;
  const hasFinance =
    state.finance.accounts.length > 0 ||
    state.finance.transactions.length > 0 ||
    state.finance.recurring.length > 0;
  const hasTodos =
    state.todos.projects.length > 0 ||
    state.todos.sections.length > 0 ||
    state.todos.labels.length > 0 ||
    state.todos.tasks.length > 0 ||
    (state.todos.slots?.length ?? 0) > 0;
  const hasAssets =
    state.assets.projects.length > 0 || state.assets.assets.length > 0;
  const hasAgentMessages = state.agent.sessions.some(
    (s) => s.messages.length > 0
  );
  const cfg = state.agent.config;
  const agents = state.agent.agents ?? [];
  const hasMultipleAgents = agents.length > 1;
  const hasCustomAgentName =
    agents.length === 1 && agents[0].username !== DEFAULT_HERMES_AGENT.username;
  const hasCustomConfig =
    hasMultipleAgents ||
    hasCustomAgentName ||
    cfg.baseUrl !== DEFAULT_HERMES_CONFIG.baseUrl ||
    cfg.apiKey !== DEFAULT_HERMES_CONFIG.apiKey ||
    cfg.model !== DEFAULT_HERMES_CONFIG.model ||
    cfg.routingMode !== DEFAULT_HERMES_CONFIG.routingMode ||
    cfg.endpointMode !== DEFAULT_HERMES_CONFIG.endpointMode ||
    cfg.systemPrompt !== DEFAULT_HERMES_CONFIG.systemPrompt;

  return !(
    hasDocs ||
    hasFinance ||
    hasTodos ||
    hasAssets ||
    hasAgentMessages ||
    hasCustomConfig
  );
}