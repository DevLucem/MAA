"use client";

import {
  type ChangeEvent,
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
} from "react";
import { Icon } from "../assets/icons";
import { useWorkspaceServer } from "../lib/workspace-server-store";
import type { ServerWorkspaceState } from "../lib/workspace-store-types";

interface BackupEntry {
  id: string;
  createdAt: string;
  sizeBytes: number;
  version: number;
  imported?: boolean;
  counts: {
    docs: number;
    tasks: number;
    transactions: number;
    sessions: number;
  };
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function formatTimestamp(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
}

/** Lists rolling server backups from `data/backups/` with import, snapshot, download, restore, delete, and max retention controls. */
export function BackupsSettingsPanel({
  active,
  onFeedback,
}: {
  active: boolean;
  onFeedback: (msg: string) => void;
}) {
  const maxInputId = useId();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const { applyServerSnapshot, lastSavedAt } = useWorkspaceServer();

  const [backups, setBackups] = useState<BackupEntry[]>([]);
  const [maxBackups, setMaxBackups] = useState<number>(100);
  const [maxInput, setMaxInput] = useState<string>("100");
  const [savingMax, setSavingMax] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [importing, setImporting] = useState(false);
  const [confirmRestoreId, setConfirmRestoreId] = useState<string | null>(null);

  const fetchBackups = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/data/backups", { cache: "no-store" });
      const data = (await res.json()) as {
        backups?: BackupEntry[];
        maxBackups?: number;
        error?: string;
      };
      if (!res.ok) {
        throw new Error(data.error || `HTTP ${res.status}`);
      }
      setBackups(Array.isArray(data.backups) ? data.backups : []);
      if (typeof data.maxBackups === "number") {
        setMaxBackups(data.maxBackups);
        setMaxInput(String(data.maxBackups));
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load backups");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!active) return;
    let cancelled = false;
    fetch("/data/backups", { cache: "no-store" })
      .then(async (res) => {
        const data = (await res.json()) as {
          backups?: BackupEntry[];
          maxBackups?: number;
          error?: string;
        };
        if (!res.ok) {
          throw new Error(data.error || `HTTP ${res.status}`);
        }
        return data;
      })
      .then((data) => {
        if (cancelled) return;
        setBackups(Array.isArray(data.backups) ? data.backups : []);
        if (typeof data.maxBackups === "number") {
          setMaxBackups(data.maxBackups);
          setMaxInput(String(data.maxBackups));
        }
        setError(null);
      })
      .catch((err) => {
        if (cancelled) return;
        setError(
          err instanceof Error ? err.message : "Failed to load backups"
        );
      });

    return () => {
      cancelled = true;
    };
  }, [active, lastSavedAt]);

  const handleImportFileChange = useCallback(
    async (event: ChangeEvent<HTMLInputElement>) => {
      const file = event.target.files?.[0];
      event.target.value = "";
      if (!file) return;

      setImporting(true);
      setError(null);
      try {
        const text = await file.text();
        let parsed: unknown;
        try {
          parsed = JSON.parse(text);
        } catch {
          throw new Error("Selected file is not valid JSON.");
        }

        const res = await fetch("/data/backups", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "import", payload: parsed }),
        });
        const data = (await res.json()) as {
          backups?: BackupEntry[];
          error?: string;
        };
        if (!res.ok) {
          throw new Error(data.error || `HTTP ${res.status}`);
        }
        if (Array.isArray(data.backups)) {
          setBackups(data.backups);
        }
        onFeedback(
          `Imported "${file.name}" into backups. Click Restore to apply it.`
        );
      } catch (err) {
        setError(
          err instanceof Error ? err.message : "Failed to import backup"
        );
      } finally {
        setImporting(false);
      }
    },
    [onFeedback]
  );

  const handleCreateSnapshot = useCallback(async () => {
    setCreating(true);
    setError(null);
    try {
      const res = await fetch("/data/backups", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "create" }),
      });
      const data = (await res.json()) as {
        backups?: BackupEntry[];
        error?: string;
      };
      if (!res.ok) {
        throw new Error(data.error || `HTTP ${res.status}`);
      }
      if (Array.isArray(data.backups)) {
        setBackups(data.backups);
      }
      onFeedback("Created backup snapshot.");
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to create snapshot"
      );
    } finally {
      setCreating(false);
    }
  }, [onFeedback]);

  const handleSaveMaxBackups = useCallback(async () => {
    const parsed = Math.floor(Number(maxInput));
    if (!Number.isFinite(parsed) || parsed < 1 || parsed > 1000) {
      setError("Maximum backups must be a number between 1 and 1000.");
      return;
    }

    setSavingMax(true);
    setError(null);
    try {
      const res = await fetch("/data/backups", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "config", maxBackups: parsed }),
      });
      const data = (await res.json()) as {
        maxBackups?: number;
        backups?: BackupEntry[];
        error?: string;
      };
      if (!res.ok) {
        throw new Error(data.error || `HTTP ${res.status}`);
      }
      if (typeof data.maxBackups === "number") {
        setMaxBackups(data.maxBackups);
        setMaxInput(String(data.maxBackups));
      }
      if (Array.isArray(data.backups)) {
        setBackups(data.backups);
      }
      onFeedback(
        `Keeping up to ${data.maxBackups ?? parsed} backups (oldest pruned automatically).`
      );
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to update retention limit"
      );
    } finally {
      setSavingMax(false);
    }
  }, [maxInput, onFeedback]);

  const handleRestore = useCallback(
    async (id: string) => {
      setBusyId(id);
      setError(null);
      try {
        const res = await fetch("/data/backups", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "restore", id }),
        });
        const data = (await res.json()) as {
          state?: ServerWorkspaceState;
          backups?: BackupEntry[];
          error?: string;
        };
        if (!res.ok || !data.state) {
          throw new Error(data.error || `HTTP ${res.status}`);
        }
        setConfirmRestoreId(null);
        if (Array.isArray(data.backups)) {
          setBackups(data.backups);
        }
        applyServerSnapshot(data.state);
        onFeedback(
          "Restored workspace from backup (previous state backed up)."
        );
      } catch (err) {
        setError(
          err instanceof Error ? err.message : "Failed to restore backup"
        );
      } finally {
        setBusyId(null);
      }
    },
    [applyServerSnapshot, onFeedback]
  );

  const handleDelete = useCallback(
    async (id: string) => {
      setBusyId(id);
      setError(null);
      try {
        const res = await fetch(
          `/data/backups?id=${encodeURIComponent(id)}`,
          { method: "DELETE" }
        );
        const data = (await res.json()) as {
          backups?: BackupEntry[];
          error?: string;
        };
        if (!res.ok) {
          throw new Error(data.error || `HTTP ${res.status}`);
        }
        if (confirmRestoreId === id) {
          setConfirmRestoreId(null);
        }
        if (Array.isArray(data.backups)) {
          setBackups(data.backups);
        } else {
          setBackups((prev) => prev.filter((b) => b.id !== id));
        }
        onFeedback("Deleted backup.");
      } catch (err) {
        setError(
          err instanceof Error ? err.message : "Failed to delete backup"
        );
      } finally {
        setBusyId(null);
      }
    },
    [confirmRestoreId, onFeedback]
  );

  const maxChanged = String(maxBackups) !== maxInput.trim();

  return (
    <section className="space-y-3 rounded-lg border border-border bg-canvas/50 p-4">
      <input
        ref={fileInputRef}
        type="file"
        accept=".json,application/json"
        onChange={(e) => void handleImportFileChange(e)}
        className="sr-only"
      />

      <div className="space-y-1">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <h3 className="text-sm font-semibold text-foreground">
              Backups (data/backups/)
            </h3>
            <span className="rounded-full bg-secondary px-2 py-0.5 text-[11px] font-medium text-muted">
              {backups.length} / {maxBackups}
            </span>
          </div>
          <button
            type="button"
            disabled={loading}
            aria-label="Refresh backups list"
            onClick={() => void fetchBackups()}
            className="inline-flex size-7 shrink-0 items-center justify-center rounded-md border border-border bg-surface text-muted transition-colors hover:bg-secondary hover:text-foreground disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-primary"
          >
            <Icon name="sync" className="size-3.5" />
          </button>
        </div>
        <p className="text-xs leading-relaxed text-muted">
          Automatic snapshots are saved before each write. Restoring a backup
          saves your current state first.
        </p>
      </div>

      <div className="flex items-center justify-between gap-2">
        <button
          type="button"
          disabled={importing || loading}
          onClick={() => fileInputRef.current?.click()}
          className="inline-flex items-center gap-1.5 rounded-md border border-border bg-surface px-2.5 py-1.5 text-xs font-medium text-foreground transition-colors hover:bg-secondary disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-primary"
        >
          <Icon name="upload" className="size-3.5" />
          <span>{importing ? "Importing…" : "Import"}</span>
        </button>
        <button
          type="button"
          disabled={creating || loading}
          onClick={() => void handleCreateSnapshot()}
          className="inline-flex items-center gap-1.5 rounded-md border border-border bg-surface px-2.5 py-1.5 text-xs font-medium text-foreground transition-colors hover:bg-secondary disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-primary"
        >
          <Icon name="plus" className="size-3.5" />
          <span>{creating ? "Saving…" : "Snapshot"}</span>
        </button>
      </div>

      {/* Retention limit setting */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-border bg-surface/60 px-3 py-2">
        <label
          htmlFor={maxInputId}
          className="text-xs text-muted"
        >
          Maximum backups to keep{" "}
          <span className="text-[11px]">(oldest deleted automatically)</span>
        </label>
        <div className="flex items-center gap-1.5">
          <input
            id={maxInputId}
            type="number"
            min={1}
            max={1000}
            value={maxInput}
            onChange={(e) => setMaxInput(e.currentTarget.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && maxChanged) {
                e.preventDefault();
                void handleSaveMaxBackups();
              }
            }}
            className="h-7 w-20 rounded-md border border-border bg-canvas px-2 text-xs text-foreground focus-visible:outline-2 focus-visible:outline-primary"
          />
          {maxChanged && (
            <button
              type="button"
              disabled={savingMax}
              onClick={() => void handleSaveMaxBackups()}
              className="primary h-7 rounded-md px-2.5 text-xs font-medium transition-opacity hover:opacity-90 disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-primary"
            >
              {savingMax ? "Saving…" : "Save"}
            </button>
          )}
        </div>
      </div>

      {error && (
        <p role="alert" className="text-xs font-medium text-danger">
          {error}
        </p>
      )}

      {loading && backups.length === 0 ? (
        <p className="text-xs text-muted">Loading backups…</p>
      ) : backups.length === 0 ? (
        <p className="rounded-md border border-dashed border-border px-3 py-4 text-center text-xs text-muted">
          No backups yet. Click{" "}
          <strong className="text-foreground">Import</strong> or{" "}
          <strong className="text-foreground">Snapshot</strong> to create one
          now.
        </p>
      ) : (
        <ul className="max-h-72 divide-y divide-border overflow-y-auto rounded-md border border-border bg-canvas">
          {backups.map((backup) => {
            const isBusy = busyId === backup.id;
            const isConfirming = confirmRestoreId === backup.id;

            return (
              <li
                key={backup.id}
                className="flex flex-wrap items-center justify-between gap-2 px-3 py-2.5 text-xs"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="font-medium text-foreground">
                      {formatTimestamp(backup.createdAt)}
                    </span>
                    {backup.imported && (
                      <span className="rounded bg-primary/15 px-1.5 py-0.5 text-[10px] font-medium text-primary">
                        Imported
                      </span>
                    )}
                    <span className="rounded bg-secondary px-1.5 py-0.5 font-mono text-[10px] text-muted">
                      v{backup.version}
                    </span>
                    <span className="text-[11px] text-muted">
                      {formatBytes(backup.sizeBytes)}
                    </span>
                  </div>
                  <p className="mt-0.5 truncate text-[11px] text-muted">
                    {backup.counts.docs} docs · {backup.counts.tasks} tasks ·{" "}
                    {backup.counts.transactions} txns ·{" "}
                    {backup.counts.sessions} chats
                  </p>
                </div>

                <div className="flex shrink-0 items-center gap-1.5">
                  {isConfirming ? (
                    <>
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => void handleRestore(backup.id)}
                        className="primary rounded-md px-2.5 py-1 text-xs font-medium transition-opacity hover:opacity-90 disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-primary"
                      >
                        {isBusy ? "Restoring…" : "Confirm restore"}
                      </button>
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => setConfirmRestoreId(null)}
                        className="secondary rounded-md px-2 py-1 text-xs font-medium transition-opacity hover:opacity-90 disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-primary"
                      >
                        Cancel
                      </button>
                    </>
                  ) : (
                    <>
                      <a
                        href={`/data/backups?download=${encodeURIComponent(backup.id)}`}
                        download={backup.id}
                        aria-label={`Download backup from ${formatTimestamp(backup.createdAt)}`}
                        title="Download JSON"
                        className="inline-flex size-7 items-center justify-center rounded-md border border-border bg-surface text-muted transition-colors hover:bg-secondary hover:text-foreground focus-visible:outline-2 focus-visible:outline-primary"
                      >
                        <Icon name="download" className="size-3.5" />
                      </a>
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => setConfirmRestoreId(backup.id)}
                        className="inline-flex items-center gap-1 rounded-md border border-border bg-surface px-2 py-1 text-xs font-medium text-foreground transition-colors hover:bg-secondary disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-primary"
                      >
                        <Icon name="restore" className="size-3.5" />
                        <span>Restore</span>
                      </button>
                      <button
                        type="button"
                        disabled={isBusy}
                        aria-label={`Delete backup from ${formatTimestamp(backup.createdAt)}`}
                        onClick={() => void handleDelete(backup.id)}
                        className="inline-flex size-7 items-center justify-center rounded-md border border-border bg-surface text-muted transition-colors hover:border-danger/40 hover:bg-danger/10 hover:text-danger disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-primary"
                      >
                        <Icon name="trash" className="size-3.5" />
                      </button>
                    </>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
