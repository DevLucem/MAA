"use client";

import { useSearchParams } from "next/navigation";
import { type FormEvent, useEffect, useId, useState } from "react";
import { Icon } from "../assets/icons";

function safeNextPath(raw: string | null): string {
  if (!raw || !raw.startsWith("/") || raw.startsWith("//")) return "/";
  if (raw === "/login" || raw.startsWith("/login?")) return "/";
  return raw;
}

export function LoginForm() {
  const searchParams = useSearchParams();
  const nextPath = safeNextPath(searchParams.get("next"));
  const passwordId = useId();
  const confirmId = useId();

  const [loadingStatus, setLoadingStatus] = useState(true);
  const [configured, setConfigured] = useState<boolean>(true);
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch("/api/auth/status", { cache: "no-store" });
        if (!res.ok) throw new Error("Unable to check authentication status");
        const data = (await res.json()) as {
          configured?: boolean;
          authenticated?: boolean;
        };
        if (cancelled) return;
        if (data.authenticated) {
          window.location.replace(nextPath);
          return;
        }
        setConfigured(Boolean(data.configured));
      } catch (err) {
        if (!cancelled) {
          setError(
            err instanceof Error
              ? err.message
              : "Failed to check authentication status"
          );
        }
      } finally {
        if (!cancelled) setLoadingStatus(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [nextPath]);

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setError(null);

    if (!configured) {
      if (password.length < 4) {
        setError("Password must be at least 4 characters.");
        return;
      }
      if (password !== confirmPassword) {
        setError("Passwords do not match.");
        return;
      }
    } else if (!password) {
      setError("Please enter your password.");
      return;
    }

    setSubmitting(true);
    try {
      const endpoint = configured ? "/api/auth/login" : "/api/auth/setup";
      const res = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ password }),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        setError(data.error || `Authentication failed (HTTP ${res.status})`);
        setSubmitting(false);
        return;
      }
      window.location.assign(nextPath);
    } catch {
      setError("Network error while signing in.");
      setSubmitting(false);
    }
  };

  return (
    <main className="flex min-h-dvh items-center justify-center bg-canvas px-4 py-12">
      <div className="w-full max-w-sm rounded-2xl border border-border bg-surface p-6 shadow-xl sm:p-8">
        <div className="flex items-center gap-3">
          <div className="inline-flex size-10 items-center justify-center rounded-xl bg-primary/10 text-primary">
            <Icon name="lock" className="size-5" />
          </div>
          <div>
            <h1 className="text-lg font-semibold tracking-tight text-foreground">
              {loadingStatus
                ? "MAA"
                : configured
                  ? "Unlock MAA"
                  : "Set up MAA password"}
            </h1>
            <p className="text-xs text-muted">
              {loadingStatus
                ? "Checking workspace security…"
                : configured
                  ? "Enter your workspace password to continue."
                  : "Create a password to protect your docs, tasks, and finances."}
            </p>
          </div>
        </div>

        {loadingStatus ? (
          <div className="mt-6 h-24 animate-pulse rounded-lg bg-canvas" />
        ) : (
          <form onSubmit={handleSubmit} className="mt-6 space-y-4">
            <div className="space-y-1.5">
              <label
                htmlFor={passwordId}
                className="block text-xs font-medium text-muted"
              >
                {configured ? "Password" : "New password"}
              </label>
              <input
                id={passwordId}
                type="password"
                autoFocus
                required
                autoComplete={configured ? "current-password" : "new-password"}
                value={password}
                onChange={(e) => setPassword(e.currentTarget.value)}
                placeholder="Enter password"
                className="h-10 w-full rounded-lg border border-border bg-canvas px-3 text-sm text-foreground placeholder:text-muted/60 focus-visible:outline-2 focus-visible:outline-primary"
              />
            </div>

            {!configured && (
              <div className="space-y-1.5">
                <label
                  htmlFor={confirmId}
                  className="block text-xs font-medium text-muted"
                >
                  Confirm password
                </label>
                <input
                  id={confirmId}
                  type="password"
                  required
                  autoComplete="new-password"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.currentTarget.value)}
                  placeholder="Re-enter password"
                  className="h-10 w-full rounded-lg border border-border bg-canvas px-3 text-sm text-foreground placeholder:text-muted/60 focus-visible:outline-2 focus-visible:outline-primary"
                />
              </div>
            )}

            {error && (
              <p
                role="alert"
                className="rounded-lg border border-danger/30 bg-danger/10 px-3 py-2 text-xs text-danger"
              >
                {error}
              </p>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="primary inline-flex h-10 w-full items-center justify-center rounded-lg px-4 text-sm font-medium transition-opacity hover:opacity-90 disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
            >
              {submitting
                ? configured
                  ? "Signing in…"
                  : "Saving…"
                : configured
                  ? "Sign in"
                  : "Save password & continue"}
            </button>
          </form>
        )}
      </div>
    </main>
  );
}
