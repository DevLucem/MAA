"use client";

import { type FormEvent, useId, useState } from "react";
import { Icon } from "../assets/icons";
import { useAgent } from "../lib/agent-store";
import {
  DEFAULT_HERMES_CONFIG,
  type HermesConnectionTestResult,
  type HermesEndpointMode,
  testHermesConnection,
} from "../lib/hermes-client";

interface AgentSettingsPanelProps {
  onFeedback: (message: string) => void;
}

const ENDPOINT_OPTIONS: Array<{
  value: HermesEndpointMode;
  label: string;
  endpoint: string;
  description: string;
}> = [
  {
    value: "chat",
    label: "Chat Completions (OpenAI-compatible)",
    endpoint: "POST /v1/chat/completions",
    description:
      "Standard multi-turn chat requests with SSE streaming and inline tool progress updates.",
  },
  {
    value: "runs",
    label: "Agent Runs (Interactive Run Control)",
    endpoint: "POST /v1/runs",
    description:
      "Streaming-friendly agent runs with run control (/v1/runs/{id}/stop, /approval, and /clarify).",
  },
  {
    value: "responses",
    label: "Multi-turn Responses",
    endpoint: "POST /v1/responses",
    description:
      "Stateful multi-turn responses API maintaining response chains across turns.",
  },
];

/** Hermes Agent configuration panel inside Settings -> Agent section. */
export function AgentSettingsPanel({ onFeedback }: AgentSettingsPanelProps) {
  const baseId = useId();
  const usernameId = `${baseId}-username`;
  const baseUrlId = `${baseId}-base-url`;
  const baseUrlHelpId = `${baseId}-base-url-help`;
  const apiKeyId = `${baseId}-api-key`;
  const apiKeyHelpId = `${baseId}-api-key-help`;
  const toggleWarningId = `${baseId}-toggle-warning`;
  const modelId = `${baseId}-model`;
  const systemPromptId = `${baseId}-system-prompt`;

  const {
    agents,
    defaultAgent,
    createAgent,
    updateAgent,
    deleteAgent,
    setDefaultAgent,
  } = useAgent();

  const [selectedAgentId, setSelectedAgentId] = useState<string>(
    () => defaultAgent.id
  );
  const editingAgent =
    agents.find((a) => a.id === selectedAgentId) ?? defaultAgent;

  const [showApiKey, setShowApiKey] = useState(false);
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] =
    useState<HermesConnectionTestResult | null>(null);
  const [urlError, setUrlError] = useState<string | null>(null);

  const validateBaseUrl = (value: string): boolean => {
    const trimmed = value.trim();
    if (!trimmed) {
      setUrlError("Please enter the Hermes API Server URL (e.g. http://127.0.0.1:8642).");
      return false;
    }
    try {
      const parsed = new URL(trimmed);
      if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
        setUrlError("URL must start with http:// or https://.");
        return false;
      }
      setUrlError(null);
      return true;
    } catch {
      setUrlError("Please enter a valid URL including http:// or https://.");
      return false;
    }
  };

  const handleTestConnection = async () => {
    if (!validateBaseUrl(editingAgent.baseUrl)) return;
    setTesting(true);
    setTestResult(null);
    try {
      const result = await testHermesConnection(editingAgent);
      setTestResult(result);
    } finally {
      setTesting(false);
    }
  };

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!validateBaseUrl(editingAgent.baseUrl)) return;
    onFeedback(
      `Saved configuration for agent "${editingAgent.username.trim() || "Hermes"}".`
    );
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-5" noValidate>
      {/* Multi-Agent Roster & Profile Identity */}
      <section className="space-y-4 rounded-lg border border-border bg-canvas/50 p-4">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="space-y-0.5">
            <h3 className="text-sm font-semibold text-foreground">
              Configured Agents
            </h3>
            <p className="text-xs text-muted">
              Select an agent to edit its settings. The{" "}
              <strong className="font-medium text-foreground">Default</strong>{" "}
              agent is automatically used whenever you start a new chat.
            </p>
          </div>

          <button
            type="button"
            onClick={() => {
              const created = createAgent();
              setSelectedAgentId(created.id);
              setTestResult(null);
              setUrlError(null);
              onFeedback(`Created agent "${created.username}".`);
            }}
            className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-md border border-border bg-surface px-3 text-xs font-medium text-foreground transition-colors hover:bg-secondary focus-visible:outline-2 focus-visible:outline-primary"
          >
            <Icon name="plus" className="size-3.5" />
            <span>Add agent</span>
          </button>
        </div>

        {/* Agent Tabs / Switcher Pills */}
        <div
          role="group"
          aria-label="Select agent to configure"
          className="flex flex-wrap items-center gap-1.5"
        >
          {agents.map((agent) => {
            const isSelected = agent.id === editingAgent.id;
            return (
              <button
                key={agent.id}
                type="button"
                aria-pressed={isSelected}
                onClick={() => {
                  setSelectedAgentId(agent.id);
                  setTestResult(null);
                  setUrlError(null);
                }}
                className={`inline-flex h-8 items-center gap-1.5 rounded-md border px-2.5 text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-primary ${
                  isSelected
                    ? "border-primary bg-primary/10 text-foreground"
                    : "border-border bg-surface text-muted hover:bg-secondary hover:text-foreground"
                }`}
              >
                <Icon
                  name="bot"
                  className={`size-3.5 ${
                    isSelected ? "text-primary" : "text-muted"
                  }`}
                />
                <span>{agent.username.trim() || "Hermes"}</span>
                {agent.isDefault && (
                  <span className="rounded-full bg-primary/15 px-1.5 py-0.5 text-[10px] font-semibold text-primary">
                    Default
                  </span>
                )}
              </button>
            );
          })}
        </div>

        {/* Selected Agent Username + Default & Delete Actions */}
        <div className="space-y-3 border-t border-border/60 pt-3">
          <div className="space-y-1">
            <label
              htmlFor={usernameId}
              className="block text-xs font-medium text-foreground"
            >
              Agent Username
            </label>
            <input
              id={usernameId}
              name="username"
              type="text"
              value={editingAgent.username}
              placeholder="Hermes"
              onChange={(e) =>
                updateAgent(editingAgent.id, { username: e.currentTarget.value })
              }
              className="h-9 w-full rounded-md border border-border bg-surface px-3 text-xs text-foreground placeholder:text-muted focus-visible:outline-2 focus-visible:outline-primary"
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              {editingAgent.isDefault ? (
                <span className="inline-flex h-7 items-center gap-1.5 rounded-md border border-primary/40 bg-primary/10 px-2.5 text-xs font-medium text-foreground">
                  <Icon name="check-circle" className="size-3.5 text-primary" />
                  <span>Default agent for new chats</span>
                </span>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    setDefaultAgent(editingAgent.id);
                    onFeedback(
                      `Set "${editingAgent.username.trim() || "Hermes"}" as the default agent for new chats.`
                    );
                  }}
                  className="inline-flex h-7 items-center gap-1.5 rounded-md border border-border bg-surface px-2.5 text-xs font-medium text-foreground transition-colors hover:bg-secondary focus-visible:outline-2 focus-visible:outline-primary"
                >
                  <span>Set as default</span>
                </button>
              )}
            </div>

            {agents.length > 1 && (
              <button
                type="button"
                onClick={() => {
                  const deletedName = editingAgent.username.trim() || "Hermes";
                  deleteAgent(editingAgent.id);
                  setTestResult(null);
                  setUrlError(null);
                  onFeedback(`Removed agent "${deletedName}".`);
                }}
                className="inline-flex h-7 items-center gap-1 rounded-md border border-danger/40 bg-danger/10 px-2.5 text-xs font-medium text-danger transition-colors hover:bg-danger/20 focus-visible:outline-2 focus-visible:outline-danger"
              >
                <Icon name="trash" className="size-3.5" />
                <span>Delete agent</span>
              </button>
            )}
          </div>
        </div>
      </section>

      {/* Hermes API Server Connection */}
      <section className="space-y-4 rounded-lg border border-border bg-canvas/50 p-4">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="space-y-0.5">
            <h3 className="text-sm font-semibold text-foreground">
              Hermes Built-in API Server
            </h3>
            <p className="text-xs text-muted">
              Connect to your local or remote{" "}
              <code className="rounded bg-secondary px-1 py-0.5 font-mono text-[11px]">
                hermes gateway
              </code>{" "}
              instance using Bearer token authentication.
            </p>
          </div>

          <button
            type="button"
            disabled={testing}
            onClick={() => void handleTestConnection()}
            className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-md border border-border bg-surface px-3 text-xs font-medium text-foreground transition-colors hover:bg-secondary focus-visible:outline-2 focus-visible:outline-primary disabled:opacity-50"
          >
            <Icon
              name="sync"
              className={`size-3.5 ${testing ? "animate-spin" : ""}`}
            />
            <span>{testing ? "Testing…" : "Test connection"}</span>
          </button>
        </div>

        {testResult && (
          <div
            role={testResult.ok ? "status" : "alert"}
            aria-live="polite"
            className={`rounded-md border px-3 py-2.5 text-xs ${
              testResult.ok
                ? "border-success/40 bg-success/10 text-foreground"
                : "border-danger/40 bg-danger/10 text-danger"
            }`}
          >
            <p className="font-medium">{testResult.message}</p>
          </div>
        )}

        {/* Base URL */}
        <div className="space-y-1">
          <label
            htmlFor={baseUrlId}
            className="block text-xs font-medium text-foreground"
          >
            API Server Base URL
          </label>
          <p id={baseUrlHelpId} className="text-[11px] text-muted">
            Defaults to <code>http://127.0.0.1:8642</code> when running{" "}
            <code>hermes gateway</code> locally.
          </p>
          <input
            id={baseUrlId}
            name="baseUrl"
            type="url"
            required
            value={editingAgent.baseUrl}
            aria-invalid={urlError ? "true" : undefined}
            aria-describedby={
              urlError ? `${baseUrlHelpId} ${baseId}-url-error` : baseUrlHelpId
            }
            autoCorrect="off"
            autoCapitalize="none"
            spellCheck={false}
            placeholder="http://127.0.0.1:8642"
            onChange={(e) => {
              if (urlError) setUrlError(null);
              updateAgent(editingAgent.id, { baseUrl: e.currentTarget.value });
            }}
            onBlur={(e) => validateBaseUrl(e.currentTarget.value)}
            className="h-9 w-full rounded-md border border-border bg-surface px-3 font-mono text-xs text-foreground placeholder:text-muted focus-visible:outline-2 focus-visible:outline-primary"
          />
          {urlError && (
            <p
              id={`${baseId}-url-error`}
              role="alert"
              className="text-xs text-danger"
            >
              {urlError}
            </p>
          )}
        </div>

        {/* Bearer Token / API_SERVER_KEY */}
        <div className="space-y-1">
          <div className="flex items-center justify-between gap-2">
            <label
              htmlFor={apiKeyId}
              className="block text-xs font-medium text-foreground"
            >
              Bearer Token (<code>API_SERVER_KEY</code>)
            </label>
            <button
              type="button"
              aria-pressed={showApiKey}
              aria-describedby={toggleWarningId}
              onClick={() => setShowApiKey((prev) => !prev)}
              className="rounded px-1.5 py-0.5 text-[11px] font-medium text-muted transition-colors hover:bg-secondary hover:text-foreground focus-visible:outline-2 focus-visible:outline-primary"
            >
              {showApiKey ? "Hide key" : "Show key"}
            </button>
            <span id={toggleWarningId} className="sr-only">
              Warning: this will display your API key on the screen.
            </span>
          </div>
          <p id={apiKeyHelpId} className="text-[11px] text-muted">
            Sent as <code>Authorization: Bearer &lt;API_SERVER_KEY&gt;</code>.
          </p>
          <input
            id={apiKeyId}
            name="apiKey"
            type={showApiKey ? "text" : "password"}
            value={editingAgent.apiKey}
            aria-describedby={apiKeyHelpId}
            autoComplete="off"
            autoCorrect="off"
            autoCapitalize="none"
            spellCheck={false}
            placeholder="your-secret-key"
            onChange={(e) =>
              updateAgent(editingAgent.id, { apiKey: e.currentTarget.value })
            }
            className="h-9 w-full rounded-md border border-border bg-surface px-3 font-mono text-xs text-foreground placeholder:text-muted focus-visible:outline-2 focus-visible:outline-primary"
          />
        </div>

        {/* Model Name */}
        <div className="space-y-1">
          <label
            htmlFor={modelId}
            className="block text-xs font-medium text-foreground"
          >
            Agent Model Identifier
          </label>
          <input
            id={modelId}
            name="model"
            type="text"
            value={editingAgent.model}
            autoCorrect="off"
            autoCapitalize="none"
            spellCheck={false}
            placeholder="hermes-agent"
            onChange={(e) =>
              updateAgent(editingAgent.id, { model: e.currentTarget.value })
            }
            className="h-9 w-full rounded-md border border-border bg-surface px-3 font-mono text-xs text-foreground placeholder:text-muted focus-visible:outline-2 focus-visible:outline-primary"
          />
        </div>
      </section>

      {/* Endpoint & Routing Mode */}
      <section className="space-y-4 rounded-lg border border-border bg-canvas/50 p-4">
        <fieldset className="space-y-2">
          <legend className="text-xs font-semibold text-foreground">
            Primary Hermes Endpoint
          </legend>
          <p className="text-[11px] text-muted">
            Choose which Hermes endpoint powers conversation turns on the Home
            page. You can also switch endpoints directly from the chat composer.
          </p>

          <div className="space-y-2 pt-1">
            {ENDPOINT_OPTIONS.map((option) => (
              <label
                key={option.value}
                className="flex cursor-pointer items-start gap-2.5 rounded-md border border-border bg-surface/60 px-3 py-2.5 transition-colors hover:bg-secondary/40"
              >
                <input
                  type="radio"
                  name={`${baseId}-endpoint-mode`}
                  value={option.value}
                  checked={editingAgent.endpointMode === option.value}
                  onChange={() =>
                    updateAgent(editingAgent.id, { endpointMode: option.value })
                  }
                  className="mt-0.5 accent-primary"
                />
                <span className="min-w-0 flex-1 space-y-0.5 text-xs">
                  <span className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-medium text-foreground">
                      {option.label}
                    </span>
                    <code className="rounded bg-secondary px-1.5 py-0.5 font-mono text-[10px] text-secondary-foreground">
                      {option.endpoint}
                    </code>
                  </span>
                  <span className="block text-muted">{option.description}</span>
                </span>
              </label>
            ))}
          </div>
        </fieldset>
      </section>

      {/* System Instructions */}
      <section className="space-y-3 rounded-lg border border-border bg-canvas/50 p-4">
        <div className="space-y-1">
          <label
            htmlFor={systemPromptId}
            className="block text-xs font-semibold text-foreground"
          >
            System Instructions
          </label>
          <textarea
            id={systemPromptId}
            name="systemPrompt"
            value={editingAgent.systemPrompt}
            onChange={(e) =>
              updateAgent(editingAgent.id, {
                systemPrompt: e.currentTarget.value,
              })
            }
            placeholder="Optional system prompt sent to Hermes…"
            className="auto-fit-textarea w-full rounded-md border border-border bg-surface p-2.5 text-xs text-foreground placeholder:text-muted focus-visible:outline-2 focus-visible:outline-primary"
          />
        </div>
      </section>

      <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
        <button
          type="button"
          onClick={() => {
            updateAgent(editingAgent.id, {
              ...DEFAULT_HERMES_CONFIG,
              username: editingAgent.username,
              isDefault: editingAgent.isDefault,
            });
            setTestResult(null);
            setUrlError(null);
            onFeedback(
              `Reset "${editingAgent.username.trim() || "Hermes"}" settings to defaults (${DEFAULT_HERMES_CONFIG.baseUrl}).`
            );
          }}
          className="inline-flex h-8 items-center rounded-md border border-border px-3 text-xs font-medium text-muted transition-colors hover:bg-secondary hover:text-foreground focus-visible:outline-2 focus-visible:outline-primary"
        >
          Reset to defaults
        </button>

        <button
          type="submit"
          className="primary inline-flex h-8 items-center gap-1.5 rounded-md px-3.5 text-xs font-medium transition-opacity hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
        >
          Save changes
        </button>
      </div>
    </form>
  );
}
