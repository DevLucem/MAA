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
import { useDocs } from "./docs-store";
import { createId, getWorkspaceInsights } from "./docs-utils";
import { useFinance } from "./finance-store";
import { accountDisplayName } from "./finance-utils";
import {
  type AgentChatMessage,
  type AgentChatSession,
  type AgentToolStep,
  DEFAULT_HERMES_AGENT,
  DEFAULT_HERMES_CONFIG,
  type HermesAgentConfig,
  type HermesAgentProfile,
  type HermesApprovalChoice,
  normalizeAgentProfile,
  normalizeAgentProfiles,
  normalizeAgentSessions,
  normalizeHermesConfig,
  sendHermesTurn,
  stopHermesRun,
  submitHermesRunApproval,
  submitHermesRunClarification,
} from "./hermes-client";
import { useTodos } from "./todos-store";
import { projectDisplayName } from "./todos-utils";
import { updateUiPrefs, useUiPrefs } from "./ui-prefs";
import { useTodayIsoDate } from "./use-client-date";
import { useWorkspaceServer } from "./workspace-server-store";

export type SettingsSectionId = "agent" | "data" | "trash";
export type AgentWidgetMode = "closed" | "floating" | "sidebar";

function buildInitialSession(
  title = "New Agent Session",
  customKey?: string,
  agentId?: string
): AgentChatSession {
  const id = createId();
  const now = new Date().toISOString();
  return {
    id,
    sessionKey: customKey || `maa-session-${id}`,
    title,
    createdAt: now,
    updatedAt: now,
    messages: [],
    ...(agentId ? { agentId } : {}),
  };
}

const FALLBACK_SESSION: AgentChatSession = {
  id: "default-session",
  sessionKey: "maa-session-default",
  title: "General Assistant",
  createdAt: "2026-11-22T00:00:00.000Z",
  updatedAt: "2026-11-22T00:00:00.000Z",
  messages: [],
};

interface AgentContextValue {
  hydrated: boolean;
  hydratedRevision: number;
  agents: HermesAgentProfile[];
  defaultAgent: HermesAgentProfile;
  activeAgent: HermesAgentProfile;
  activeAgentId: string;
  setActiveAgentId: (id: string) => void;
  createAgent: (
    partial?: Partial<Omit<HermesAgentProfile, "id">>
  ) => HermesAgentProfile;
  updateAgent: (
    id: string,
    patch: Partial<Omit<HermesAgentProfile, "id">>
  ) => void;
  deleteAgent: (id: string) => void;
  setDefaultAgent: (id: string) => void;
  config: HermesAgentConfig;
  updateConfig: (patch: Partial<HermesAgentConfig>) => void;
  resetConfig: () => void;
  sessions: AgentChatSession[];
  activeSession: AgentChatSession;
  activeSessionId: string;
  setActiveSessionId: (id: string) => void;
  createSession: (title?: string, customSessionKey?: string) => AgentChatSession;
  deleteSession: (id: string) => void;
  renameSession: (id: string, title: string) => void;
  clearSessionMessages: (id: string) => void;
  updateSession: (
    id: string,
    updater: (session: AgentChatSession) => AgentChatSession
  ) => void;
  importAgent: (
    data: {
      config: HermesAgentConfig;
      agents?: HermesAgentProfile[];
      sessions: AgentChatSession[];
    },
    mode: "merge" | "replace"
  ) => { sessionsCount: number; configUpdated: boolean };
  isStreaming: boolean;
  activeRunId: string;
  setActiveRunId: (id: string) => void;
  runControlFeedback: string | null;
  setRunControlFeedback: (msg: string | null) => void;
  connectionState: {
    status: "idle" | "checking" | "connected" | "offline";
    detail?: string;
  };
  setConnectionState: (state: {
    status: "idle" | "checking" | "connected" | "offline";
    detail?: string;
  }) => void;
  sendMessage: (promptText: string) => Promise<void>;
  stopRun: (targetRunId?: string) => Promise<void>;
  approveRun: (
    runId: string,
    choice: HermesApprovalChoice,
    msgId?: string,
    approvalId?: string
  ) => Promise<void>;
  clarifyRun: (runId: string, answer: string, msgId?: string) => Promise<void>;
  widgetMode: AgentWidgetMode;
  setWidgetMode: (mode: AgentWidgetMode) => void;
  settingsOpen: boolean;
  settingsSection: SettingsSectionId;
  openSettings: (section?: SettingsSectionId) => void;
  closeSettings: () => void;
  setSettingsSection: (section: SettingsSectionId) => void;
}

const AgentContext = createContext<AgentContextValue | null>(null);

export function AgentProvider({ children }: { children: React.ReactNode }) {
  const { loaded, loadRevision, initialState } = useWorkspaceServer();
  const uiPrefs = useUiPrefs();
  const { docs, databases } = useDocs();
  const { accounts, transactions } = useFinance();
  const {
    activeTasks: todoActiveTasks,
    projects: todoProjects,
    todayCount: todoTodayCount,
    overdueCount: todoOverdueCount,
  } = useTodos();
  const todayIso = useTodayIsoDate() ?? "";

  const [hydratedRevision, setHydratedRevision] = useState(0);
  const [agents, setAgents] = useState<HermesAgentProfile[]>([
    DEFAULT_HERMES_AGENT,
  ]);
  const [sessions, setSessions] = useState<AgentChatSession[]>([
    FALLBACK_SESSION,
  ]);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsSection, setSettingsSection] =
    useState<SettingsSectionId>("agent");

  const [isStreaming, setIsStreaming] = useState(false);
  const [activeRunId, setActiveRunId] = useState<string>("");
  const [runControlFeedback, setRunControlFeedback] = useState<string | null>(
    null
  );
  const [connectionState, setConnectionState] = useState<{
    status: "idle" | "checking" | "connected" | "offline";
    detail?: string;
  }>({ status: "idle" });

  const abortControllerRef = useRef<AbortController | null>(null);
  const lastAppliedRevisionRef = useRef(0);

  const hydrated = hydratedRevision > 0;
  const widgetMode: AgentWidgetMode = uiPrefs.agentWidgetMode ?? "closed";

  const setWidgetMode = useCallback((mode: AgentWidgetMode) => {
    updateUiPrefs({ agentWidgetMode: mode });
  }, []);

  const setActiveSessionId = useCallback((id: string) => {
    updateUiPrefs({ agentActiveSessionId: id });
  }, []);

  const defaultAgent = useMemo(
    () =>
      agents.find((a) => a.isDefault) ?? agents[0] ?? DEFAULT_HERMES_AGENT,
    [agents]
  );

  const activeSessionId = useMemo(
    () =>
      uiPrefs.agentActiveSessionId &&
      sessions.some((s) => s.id === uiPrefs.agentActiveSessionId)
        ? uiPrefs.agentActiveSessionId
        : (sessions[0]?.id ?? FALLBACK_SESSION.id),
    [sessions, uiPrefs.agentActiveSessionId]
  );

  const activeSession = useMemo(
    () =>
      sessions.find((s) => s.id === activeSessionId) ??
      sessions[0] ??
      FALLBACK_SESSION,
    [activeSessionId, sessions]
  );

  const activeAgentId = useMemo(() => {
    if (
      activeSession.agentId &&
      agents.some((a) => a.id === activeSession.agentId)
    ) {
      return activeSession.agentId;
    }
    for (let i = activeSession.messages.length - 1; i >= 0; i--) {
      const msgAgentId = activeSession.messages[i]?.agentId;
      if (msgAgentId && agents.some((a) => a.id === msgAgentId)) {
        return msgAgentId;
      }
    }
    return defaultAgent.id;
  }, [activeSession.agentId, activeSession.messages, agents, defaultAgent.id]);

  const activeAgent = useMemo(
    () => agents.find((a) => a.id === activeAgentId) ?? defaultAgent,
    [activeAgentId, agents, defaultAgent]
  );

  const config: HermesAgentConfig = activeAgent;

  const setActiveAgentId = useCallback(
    (id: string) => {
      setSessions((prev) =>
        prev.map((s) =>
          s.id === activeSession.id
            ? { ...s, agentId: id, updatedAt: new Date().toISOString() }
            : s
        )
      );
    },
    [activeSession.id]
  );

  useEffect(() => {
    if (!loaded || loadRevision === 0) return;
    if (lastAppliedRevisionRef.current === loadRevision) return;
    lastAppliedRevisionRef.current = loadRevision;

    const agentData = initialState.agent;
    const loadedAgents = normalizeAgentProfiles(
      agentData.agents,
      agentData.config
    );
    const loadedDefault =
      loadedAgents.find((a) => a.isDefault) ??
      loadedAgents[0] ??
      DEFAULT_HERMES_AGENT;

    setAgents(loadedAgents);
    setSessions(
      agentData.sessions.length > 0
        ? agentData.sessions.map((s) => {
            if (s.agentId) return s;
            for (let i = s.messages.length - 1; i >= 0; i--) {
              const msgAgentId = s.messages[i]?.agentId;
              if (msgAgentId) {
                return { ...s, agentId: msgAgentId };
              }
            }
            if (s.messages.length > 0) {
              return { ...s, agentId: loadedDefault.id };
            }
            return s;
          })
        : [{ ...FALLBACK_SESSION, agentId: loadedDefault.id }]
    );
    setHydratedRevision(loadRevision);
  }, [initialState, loadRevision, loaded]);

  const createAgent = useCallback(
    (
      partial?: Partial<Omit<HermesAgentProfile, "id">>
    ): HermesAgentProfile => {
      const id = createId();
      const shouldBeDefault = partial?.isDefault === true;
      const nextNum = agents.length + 1;
      const created: HermesAgentProfile = {
        ...DEFAULT_HERMES_CONFIG,
        ...partial,
        id,
        username:
          typeof partial?.username === "string" && partial.username.trim()
            ? partial.username.trim()
            : `Agent ${nextNum}`,
        isDefault: shouldBeDefault,
      };
      setAgents((prev) => {
        const list = shouldBeDefault
          ? prev.map((a) => ({ ...a, isDefault: false }))
          : prev;
        return normalizeAgentProfiles([...list, created]);
      });
      return created;
    },
    [agents.length]
  );

  const updateAgent = useCallback(
    (id: string, patch: Partial<Omit<HermesAgentProfile, "id">>) => {
      setAgents((prev) => {
        const makingDefault = patch.isDefault === true;
        const mapped = prev.map((agent, idx) => {
          if (agent.id !== id) {
            return makingDefault ? { ...agent, isDefault: false } : agent;
          }
          const merged = {
            ...agent,
            ...patch,
            username:
              patch.username !== undefined
                ? patch.username
                : agent.username,
          };
          const normCfg = normalizeHermesConfig(merged);
          return {
            ...normCfg,
            id: agent.id,
            username:
              typeof merged.username === "string" ? merged.username : `Agent ${idx + 1}`,
            isDefault:
              typeof merged.isDefault === "boolean"
                ? merged.isDefault
                : agent.isDefault,
          };
        });
        let foundDefault = false;
        const enforced = mapped.map((a) => {
          if (a.isDefault && !foundDefault) {
            foundDefault = true;
            return a;
          }
          return a.isDefault ? { ...a, isDefault: false } : a;
        });
        if (!foundDefault && enforced.length > 0) {
          enforced[0] = { ...enforced[0], isDefault: true };
        }
        return enforced;
      });
    },
    []
  );

  const deleteAgent = useCallback((id: string) => {
    setAgents((prev) => {
      if (prev.length <= 1) return prev;
      const remaining = prev.filter((a) => a.id !== id);
      return normalizeAgentProfiles(remaining);
    });
  }, []);

  const setDefaultAgent = useCallback((id: string) => {
    setAgents((prev) =>
      prev.map((a) => ({
        ...a,
        isDefault: a.id === id,
      }))
    );
  }, []);

  const updateConfig = useCallback(
    (patch: Partial<HermesAgentConfig>) => {
      updateAgent(activeAgent.id, patch);
    },
    [activeAgent.id, updateAgent]
  );

  const resetConfig = useCallback(() => {
    updateAgent(activeAgent.id, {
      ...DEFAULT_HERMES_CONFIG,
      username: activeAgent.username,
      isDefault: activeAgent.isDefault,
    });
  }, [activeAgent.id, activeAgent.isDefault, activeAgent.username, updateAgent]);

  const createSession = useCallback(
    (title?: string, customSessionKey?: string): AgentChatSession => {
      const created = buildInitialSession(
        title?.trim() || "New Agent Session",
        customSessionKey,
        defaultAgent.id
      );
      setSessions((prev) => [created, ...prev]);
      setActiveSessionId(created.id);
      return created;
    },
    [defaultAgent.id, setActiveSessionId]
  );

  const deleteSession = useCallback(
    (id: string) => {
      setSessions((prev) => {
        const remaining = prev.filter((s) => s.id !== id);
        return remaining.length > 0
          ? remaining
          : [buildInitialSession("General Assistant", undefined, defaultAgent.id)];
      });
    },
    [defaultAgent.id]
  );

  const renameSession = useCallback((id: string, title: string) => {
    const clean = title.trim() || "Untitled Session";
    setSessions((prev) =>
      prev.map((s) =>
        s.id === id
          ? { ...s, title: clean, updatedAt: new Date().toISOString() }
          : s
      )
    );
  }, []);

  const clearSessionMessages = useCallback((id: string) => {
    setSessions((prev) =>
      prev.map((s) =>
        s.id === id
          ? {
              ...s,
              messages: [],
              activeRunId: undefined,
              lastResponseId: undefined,
              updatedAt: new Date().toISOString(),
            }
          : s
      )
    );
  }, []);

  const updateSession = useCallback(
    (
      id: string,
      updater: (session: AgentChatSession) => AgentChatSession
    ) => {
      setSessions((prev) => prev.map((s) => (s.id === id ? updater(s) : s)));
    },
    []
  );

  const importAgent = useCallback(
    (
      data: {
        config: HermesAgentConfig;
        agents?: HermesAgentProfile[];
        sessions: AgentChatSession[];
      },
      mode: "merge" | "replace"
    ): { sessionsCount: number; configUpdated: boolean } => {
      const normalizedSessions = normalizeAgentSessions(data.sessions);

      if (mode === "replace") {
        const nextAgents = normalizeAgentProfiles(data.agents, data.config);
        setAgents(nextAgents);
        const nextDefault =
          nextAgents.find((a) => a.isDefault) ??
          nextAgents[0] ??
          DEFAULT_HERMES_AGENT;

        const nextSessions =
          normalizedSessions.length > 0
            ? normalizedSessions
            : [buildInitialSession("General Assistant", undefined, nextDefault.id)];
        setSessions(nextSessions);
        setActiveSessionId(nextSessions[0].id);

        return {
          sessionsCount: normalizedSessions.length,
          configUpdated: true,
        };
      }

      if (Array.isArray(data.agents) && data.agents.length > 0) {
        const incomingAgents = data.agents
          .map((item, idx) => normalizeAgentProfile(item, idx))
          .filter((a): a is HermesAgentProfile => a !== null);
        if (incomingAgents.length > 0) {
          setAgents((prev) => {
            const added: HermesAgentProfile[] = [];
            for (const inc of incomingAgents) {
              const isDuplicateDefault =
                inc.username === DEFAULT_HERMES_AGENT.username &&
                inc.baseUrl === DEFAULT_HERMES_CONFIG.baseUrl &&
                inc.model === DEFAULT_HERMES_CONFIG.model &&
                !inc.apiKey;
              if (isDuplicateDefault) continue;
              added.push({
                ...inc,
                id: createId(),
                isDefault: false,
              });
            }
            return added.length > 0
              ? normalizeAgentProfiles([...prev, ...added])
              : prev;
          });
        }
      }

      const meaningful = normalizedSessions.filter(
        (s) => !(s.id === "default-session" && s.messages.length === 0)
      );
      const remapped: AgentChatSession[] = meaningful.map((s) => {
        const freshId = createId();
        return {
          ...s,
          id: freshId,
          sessionKey: `maa-session-${freshId}`,
          activeRunId: undefined,
          messages: s.messages.map((m) => ({
            ...m,
            id: createId(),
          })),
        };
      });

      const base =
        remapped.length > 0
          ? sessions.filter(
              (s) => !(s.id === "default-session" && s.messages.length === 0)
            )
          : sessions;
      const nextSessions =
        base.length > 0 || remapped.length > 0
          ? [...base, ...remapped]
          : [buildInitialSession("General Assistant", undefined, defaultAgent.id)];

      setSessions(nextSessions);
      if (!nextSessions.some((s) => s.id === activeSessionId)) {
        setActiveSessionId(nextSessions[0].id);
      }

      return {
        sessionsCount: remapped.length,
        configUpdated: false,
      };
    },
    [activeSessionId, defaultAgent.id, sessions, setActiveSessionId]
  );

  const workspaceSummaryContext = useMemo(() => {
    const insights = getWorkspaceInsights(docs, todayIso);
    const docTitles = docs
      .slice(0, 12)
      .map((d) => `"${d.title.trim() || "Untitled"}"`)
      .join(", ");
    const openTodosText = insights.openTodos
      .slice(0, 10)
      .map((t) => `- [ ] ${t.text} (in ${t.docTitle})`)
      .join("\n");
    const accountNames = accounts
      .slice(0, 10)
      .map((a) => accountDisplayName(a))
      .join(", ");
    const todoProjectNames = todoProjects
      .slice(0, 10)
      .map((p) => projectDisplayName(p))
      .join(", ");

    return [
      "MAA Workspace Context Snapshot:",
      `- Documents: ${docs.length} total (${databases.length} inline databases). Recent titles: ${docTitles || "none"}.`,
      `- Doc Tasks: ${insights.todoCompleted}/${insights.todoTotal} completed.`,
      openTodosText ? `Open Doc To-dos:\n${openTodosText}` : "",
      `- Todos: ${todoActiveTasks.length} open tasks (${todoTodayCount} due today/overdue, ${todoOverdueCount} overdue), ${todoProjects.length} projects (${todoProjectNames || "Inbox only"}).`,
      `- Finance: ${accounts.length} accounts (${accountNames || "none"}), ${transactions.length} recorded transactions.`,
    ]
      .filter(Boolean)
      .join("\n");
  }, [
    accounts,
    databases.length,
    docs,
    todayIso,
    todoActiveTasks.length,
    todoOverdueCount,
    todoProjects,
    todoTodayCount,
    transactions.length,
  ]);

  const appendOrUpdateAssistantMessage = useCallback(
    (
      sessionId: string,
      assistantMsgId: string,
      updater: (msg: AgentChatMessage) => AgentChatMessage
    ) => {
      updateSession(sessionId, (session) => ({
        ...session,
        updatedAt: new Date().toISOString(),
        messages: session.messages.map((m) =>
          m.id === assistantMsgId ? updater(m) : m
        ),
      }));
    },
    [updateSession]
  );

  const sendMessage = useCallback(
    async (promptText: string) => {
      const trimmed = promptText.trim();
      if (!trimmed || isStreaming) return;

      const sessionId = activeSession.id;
      const sessionKey = activeSession.sessionKey;
      const now = new Date().toISOString();

      const userMsg: AgentChatMessage = {
        id: createId(),
        role: "user",
        content: trimmed,
        createdAt: now,
        status: "done",
      };

      const assistantMsgId = createId();
      const assistantMsg: AgentChatMessage = {
        id: assistantMsgId,
        role: "assistant",
        content: "",
        createdAt: now,
        agentId: activeAgent.id,
        agentUsername: activeAgent.username.trim() || "Hermes",
        endpointUsed: config.endpointMode,
        status: "streaming",
        toolSteps: [],
      };

      const isFirstMessage = activeSession.messages.length === 0;
      const nextTitle = isFirstMessage
        ? trimmed.slice(0, 44) + (trimmed.length > 44 ? "…" : "")
        : activeSession.title;

      updateSession(sessionId, (session) => ({
        ...session,
        agentId: activeAgent.id,
        title: nextTitle,
        updatedAt: now,
        messages: [...session.messages, userMsg, assistantMsg],
      }));

      setIsStreaming(true);
      setRunControlFeedback(null);

      const controller = new AbortController();
      abortControllerRef.current = controller;

      const apiMessages: Array<{
        role: "system" | "user" | "assistant";
        content: string;
      }> = [];

      const systemParts: string[] = [];
      if (config.systemPrompt.trim()) {
        systemParts.push(config.systemPrompt.trim());
      }
      if (config.includeWorkspaceContext) {
        systemParts.push(workspaceSummaryContext);
      }
      if (systemParts.length > 0) {
        apiMessages.push({
          role: "system",
          content: systemParts.join("\n\n"),
        });
      }

      for (const m of activeSession.messages) {
        if (m.role === "user" || m.role === "assistant") {
          if (m.content.trim()) {
            apiMessages.push({ role: m.role, content: m.content });
          }
        }
      }
      apiMessages.push({ role: "user", content: trimmed });

      try {
        await sendHermesTurn({
          config,
          sessionKey,
          messages: apiMessages,
          previousResponseId: activeSession.lastResponseId,
          signal: controller.signal,
          callbacks: {
            onRunId: (runId) => {
              setActiveRunId(runId);
              updateSession(sessionId, (s) => ({
                ...s,
                activeRunId: runId,
                messages: s.messages.map((m) =>
                  m.id === assistantMsgId ? { ...m, runId } : m
                ),
              }));
            },
            onResponseId: (responseId) => {
              updateSession(sessionId, (s) => ({
                ...s,
                lastResponseId: responseId,
                messages: s.messages.map((m) =>
                  m.id === assistantMsgId ? { ...m, responseId } : m
                ),
              }));
            },
            onContentDelta: (delta) => {
              appendOrUpdateAssistantMessage(
                sessionId,
                assistantMsgId,
                (m) => ({
                  ...m,
                  content: m.content + delta,
                })
              );
            },
            onContentReplace: (fullText) => {
              appendOrUpdateAssistantMessage(
                sessionId,
                assistantMsgId,
                (m) => ({
                  ...m,
                  content: fullText,
                })
              );
            },
            onThinkingDelta: (delta) => {
              appendOrUpdateAssistantMessage(
                sessionId,
                assistantMsgId,
                (m) => ({
                  ...m,
                  thinking: (m.thinking || "") + delta,
                })
              );
            },
            onToolStep: (step: AgentToolStep) => {
              appendOrUpdateAssistantMessage(
                sessionId,
                assistantMsgId,
                (m) => {
                  const existing = m.toolSteps ?? [];
                  const idx = existing.findIndex((s) => s.id === step.id);
                  const nextSteps =
                    idx === -1
                      ? [...existing, step]
                      : existing.map((s, i) =>
                          i === idx
                            ? {
                                ...s,
                                ...step,
                                input:
                                  step.input && s.input
                                    ? s.input + step.input
                                    : step.input || s.input,
                              }
                            : s
                        );
                  return { ...m, toolSteps: nextSteps };
                }
              );
            },
            onInteractionRequired: (interaction) => {
              setActiveRunId(interaction.runId);
              appendOrUpdateAssistantMessage(
                sessionId,
                assistantMsgId,
                (m) => ({
                  ...m,
                  status: "waiting",
                  runId: interaction.runId,
                  pendingInteraction: interaction,
                })
              );
            },
          },
        });

        setConnectionState({
          status: "connected",
          detail: `Connected to ${config.baseUrl}`,
        });

        appendOrUpdateAssistantMessage(sessionId, assistantMsgId, (m) => ({
          ...m,
          status: m.pendingInteraction ? "waiting" : "done",
          content:
            m.content ||
            (m.pendingInteraction
              ? m.pendingInteraction.prompt
              : "(Completed with no text output)"),
          toolSteps: m.toolSteps?.map((s) =>
            s.status === "running" ? { ...s, status: "done" } : s
          ),
        }));
      } catch (error) {
        if (controller.signal.aborted) {
          appendOrUpdateAssistantMessage(sessionId, assistantMsgId, (m) => ({
            ...m,
            status: "stopped",
            content: m.content
              ? `${m.content}\n\n[Run stopped by user]`
              : "[Run stopped by user]",
          }));
        } else {
          const message =
            error instanceof Error
              ? error.message
              : "Request to Hermes failed.";
          setConnectionState({ status: "offline", detail: message });
          appendOrUpdateAssistantMessage(sessionId, assistantMsgId, (m) => ({
            ...m,
            status: "error",
            error: message,
          }));
        }
      } finally {
        setIsStreaming(false);
        abortControllerRef.current = null;
      }
    },
    [
      activeAgent.id,
      activeAgent.username,
      activeSession,
      appendOrUpdateAssistantMessage,
      config,
      isStreaming,
      updateSession,
      workspaceSummaryContext,
    ]
  );

  const stopRun = useCallback(
    async (targetRunId?: string) => {
      abortControllerRef.current?.abort();
      const runIdToStop =
        targetRunId?.trim() || activeRunId.trim() || activeSession.activeRunId;
      if (!runIdToStop) {
        setRunControlFeedback("Aborted active stream.");
        return;
      }
      try {
        await stopHermesRun(config, runIdToStop, activeSession.sessionKey);
        setRunControlFeedback(
          `Sent POST /v1/runs/${runIdToStop}/stop to Hermes.`
        );
      } catch (error) {
        const msg =
          error instanceof Error
            ? error.message
            : "Failed to stop remote run.";
        setRunControlFeedback(msg);
      }
    },
    [activeRunId, activeSession.activeRunId, activeSession.sessionKey, config]
  );

  const approveRun = useCallback(
    async (
      runId: string,
      choice: HermesApprovalChoice,
      msgId?: string,
      approvalId?: string
    ) => {
      try {
        await submitHermesRunApproval(config, runId, choice, {
          approvalId,
          sessionKey: activeSession.sessionKey,
        });
        const label =
          choice === "deny"
            ? "Denied"
            : choice === "once"
              ? "Approved once"
              : choice === "session"
                ? "Approved for session"
                : "Always approved";
        setRunControlFeedback(
          `Submitted "${choice}" via POST /v1/runs/${runId}/approval.`
        );
        if (msgId) {
          appendOrUpdateAssistantMessage(activeSession.id, msgId, (m) => ({
            ...m,
            status: isStreaming ? "streaming" : "done",
            pendingInteraction: undefined,
            content: `${m.content}${m.content ? "\n\n" : ""}[${label} for run ${runId}]`,
          }));
        }
      } catch (error) {
        setRunControlFeedback(
          error instanceof Error
            ? error.message
            : "Failed to submit run approval."
        );
      }
    },
    [
      activeSession.id,
      activeSession.sessionKey,
      appendOrUpdateAssistantMessage,
      config,
      isStreaming,
    ]
  );

  const clarifyRun = useCallback(
    async (runId: string, answer: string, msgId?: string) => {
      const clean = answer.trim();
      if (!clean) return;
      try {
        await submitHermesRunClarification(
          config,
          runId,
          clean,
          activeSession.sessionKey
        );
        setRunControlFeedback(
          `Sent clarification via POST /v1/runs/${runId}/clarify.`
        );
        if (msgId) {
          appendOrUpdateAssistantMessage(activeSession.id, msgId, (m) => ({
            ...m,
            status: "done",
            pendingInteraction: undefined,
            content: `${m.content}\n\n[Clarification sent: "${clean}"]`,
          }));
        }
      } catch (error) {
        setRunControlFeedback(
          error instanceof Error
            ? error.message
            : "Failed to submit clarification."
        );
      }
    },
    [
      activeSession.id,
      activeSession.sessionKey,
      appendOrUpdateAssistantMessage,
      config,
    ]
  );

  const openSettings = useCallback((section: SettingsSectionId = "agent") => {
    setSettingsSection(section);
    setSettingsOpen(true);
  }, []);

  const closeSettings = useCallback(() => {
    setSettingsOpen(false);
  }, []);

  const value = useMemo<AgentContextValue>(
    () => ({
      hydrated,
      hydratedRevision,
      agents,
      defaultAgent,
      activeAgent,
      activeAgentId,
      setActiveAgentId,
      createAgent,
      updateAgent,
      deleteAgent,
      setDefaultAgent,
      config,
      updateConfig,
      resetConfig,
      sessions,
      activeSession,
      activeSessionId: activeSession.id,
      setActiveSessionId,
      createSession,
      deleteSession,
      renameSession,
      clearSessionMessages,
      updateSession,
      importAgent,
      isStreaming,
      activeRunId,
      setActiveRunId,
      runControlFeedback,
      setRunControlFeedback,
      connectionState,
      setConnectionState,
      sendMessage,
      stopRun,
      approveRun,
      clarifyRun,
      widgetMode,
      setWidgetMode,
      settingsOpen,
      settingsSection,
      openSettings,
      closeSettings,
      setSettingsSection,
    }),
    [
      hydrated,
      hydratedRevision,
      agents,
      defaultAgent,
      activeAgent,
      activeAgentId,
      setActiveAgentId,
      createAgent,
      updateAgent,
      deleteAgent,
      setDefaultAgent,
      config,
      updateConfig,
      resetConfig,
      sessions,
      activeSession,
      setActiveSessionId,
      createSession,
      deleteSession,
      renameSession,
      clearSessionMessages,
      updateSession,
      importAgent,
      isStreaming,
      activeRunId,
      runControlFeedback,
      connectionState,
      sendMessage,
      stopRun,
      approveRun,
      clarifyRun,
      widgetMode,
      setWidgetMode,
      settingsOpen,
      settingsSection,
      openSettings,
      closeSettings,
    ]
  );

  return (
    <AgentContext.Provider value={value}>{children}</AgentContext.Provider>
  );
}

export function useAgent(): AgentContextValue {
  const ctx = useContext(AgentContext);
  if (!ctx) {
    throw new Error("useAgent must be used within an AgentProvider");
  }
  return ctx;
}
