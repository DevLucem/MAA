"use client";

import { type FormEvent, useCallback, useEffect, useId, useState } from "react";

interface SessionItem {
  id: string;
  userAgent: string | null;
  createdAt: string;
  expiresAt: string;
  lastSeenAt: string;
  current: boolean;
}

export function SecuritySettingsPanel({
  onFeedback,
}: {
  onFeedback: (msg: string) => void;
}) {
  const currentId = useId();
  const nextId = useId();
  const confirmId = useId();

  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [savingPassword, setSavingPassword] = useState(false);
  const [passwordError, setPasswordError] = useState<string | null>(null);

  const [sessions, setSessions] = useState<SessionItem[]>([]);
  const [loadingSessions, setLoadingSessions] = useState(true);

  const loadSessions = useCallback(async () => {
    try {
      const res = await fetch("/api/auth/sessions", { cache: "no-store" });
      if (!res.ok) return;
      const data = (await res.json()) as { sessions?: SessionItem[] };
      setSessions(Array.isArray(data.sessions) ? data.sessions : []);
    } finally {
      setLoadingSessions(false);
    }
  }, []);

  useEffect(() => {
    void loadSessions();
  }, [loadSessions]);

  const handleChangePassword = async (e: FormEvent) => {
    e.preventDefault();
    setPasswordError(null);
    if (newPassword.length < 4) {
      setPasswordError("New password must be at least 4 characters.");
      return;
    }
    if (newPassword !== confirmPassword) {
      setPasswordError("New passwords do not match.");
      return;
    }
    setSavingPassword(true);
    try {
      const res = await fetch("/api/auth/password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ currentPassword, newPassword }),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        setPasswordError(data.error || "Failed to update password.");
        return;
      }
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
      onFeedback("Password updated (other sessions signed out)");
      void loadSessions();
    } finally {
      setSavingPassword(false);
    }
  };

  const handleSignOutOthers = async () => {
    const res = await fetch("/api/auth/sessions", { method: "DELETE" });
    if (res.ok) {
      onFeedback("Signed out all other sessions");
      void loadSessions();
    }
  };

  const handleRevokeSession = async (id: string) => {
    const res = await fetch(
      `/api/auth/sessions?id=${encodeURIComponent(id)}`,
      { method: "DELETE" }
    );
    if (res.ok) {
      onFeedback("Session revoked");
      void loadSessions();
    }
  };

  const handleSignOutCurrent = async () => {
    await fetch("/api/auth/logout", { method: "POST" });
    window.location.replace("/login");
  };

  const otherSessionsCount = sessions.filter((s) => !s.current).length;

  return (
    <div className="space-y-6">
      <section className="rounded-xl border border-border bg-canvas p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-semibold text-foreground">
              Workspace lock
            </h3>
            <p className="text-xs text-muted">
              Sign out of this browser and require your password to re-enter.
            </p>
          </div>
          <button
            type="button"
            onClick={() => void handleSignOutCurrent()}
            className="inline-flex h-8 items-center rounded-md border border-border bg-surface px-3 text-xs font-medium text-foreground transition-colors hover:bg-secondary focus-visible:outline-2 focus-visible:outline-primary"
          >
            Lock / Sign out
          </button>
        </div>
      </section>

      <section className="rounded-xl border border-border bg-canvas p-4">
        <h3 className="text-sm font-semibold text-foreground">
          Change password
        </h3>
        <p className="mt-0.5 text-xs text-muted">
          Updating your password automatically signs out other active sessions.
        </p>

        <form onSubmit={handleChangePassword} className="mt-4 space-y-3">
          <div className="space-y-1">
            <label
              htmlFor={currentId}
              className="block text-xs font-medium text-muted"
            >
              Current password
            </label>
            <input
              id={currentId}
              type="password"
              required
              autoComplete="current-password"
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.currentTarget.value)}
              className="h-9 w-full rounded-md border border-border bg-surface px-3 text-sm text-foreground focus-visible:outline-2 focus-visible:outline-primary"
            />
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="space-y-1">
              <label
                htmlFor={nextId}
                className="block text-xs font-medium text-muted"
              >
                New password
              </label>
              <input
                id={nextId}
                type="password"
                required
                autoComplete="new-password"
                value={newPassword}
                onChange={(e) => setNewPassword(e.currentTarget.value)}
                className="h-9 w-full rounded-md border border-border bg-surface px-3 text-sm text-foreground focus-visible:outline-2 focus-visible:outline-primary"
              />
            </div>
            <div className="space-y-1">
              <label
                htmlFor={confirmId}
                className="block text-xs font-medium text-muted"
              >
                Confirm new password
              </label>
              <input
                id={confirmId}
                type="password"
                required
                autoComplete="new-password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.currentTarget.value)}
                className="h-9 w-full rounded-md border border-border bg-surface px-3 text-sm text-foreground focus-visible:outline-2 focus-visible:outline-primary"
              />
            </div>
          </div>

          {passwordError && (
            <p className="text-xs text-danger" role="alert">
              {passwordError}
            </p>
          )}

          <div className="flex justify-end">
            <button
              type="submit"
              disabled={savingPassword}
              className="primary inline-flex h-8 items-center rounded-md px-3.5 text-xs font-medium transition-opacity hover:opacity-90 disabled:opacity-50"
            >
              {savingPassword ? "Updating…" : "Update password"}
            </button>
          </div>
        </form>
      </section>

      <section className="rounded-xl border border-border bg-canvas p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-semibold text-foreground">
              Active sessions
            </h3>
            <p className="text-xs text-muted">
              Browsers currently signed in to this workspace.
            </p>
          </div>
          {otherSessionsCount > 0 && (
            <button
              type="button"
              onClick={() => void handleSignOutOthers()}
              className="inline-flex h-8 items-center rounded-md border border-border bg-surface px-3 text-xs font-medium text-danger transition-colors hover:bg-secondary"
            >
              Sign out other devices
            </button>
          )}
        </div>

        <div className="mt-3 space-y-2">
          {loadingSessions ? (
            <p className="text-xs text-muted">Loading sessions…</p>
          ) : sessions.length === 0 ? (
            <p className="text-xs text-muted">No active sessions found.</p>
          ) : (
            sessions.map((s) => (
              <div
                key={s.id}
                className="flex items-center justify-between gap-3 rounded-lg border border-border bg-surface px-3 py-2 text-xs"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="truncate font-medium text-foreground">
                      {s.userAgent || "Browser session"}
                    </span>
                    {s.current && (
                      <span className="shrink-0 rounded-full bg-primary/15 px-2 py-0.5 text-[10px] font-medium text-primary">
                        Current
                      </span>
                    )}
                  </div>
                  <p className="mt-0.5 text-[11px] text-muted">
                    Last active {new Date(s.lastSeenAt).toLocaleString()}
                  </p>
                </div>
                {!s.current && (
                  <button
                    type="button"
                    onClick={() => void handleRevokeSession(s.id)}
                    className="shrink-0 rounded border border-border px-2 py-1 text-[11px] font-medium text-muted hover:bg-canvas hover:text-danger"
                  >
                    Revoke
                  </button>
                )}
              </div>
            ))
          )}
        </div>
      </section>
    </div>
  );
}
