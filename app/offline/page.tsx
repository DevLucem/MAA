"use client";

import Link from "next/link";

export default function OfflinePage() {
  return (
    <div className="flex min-h-full flex-col items-center justify-center px-6 py-16 text-center">
      <div className="w-full max-w-md rounded-xl border border-border bg-surface p-6 shadow-sm">
        <p className="text-xs font-medium tracking-wide text-muted uppercase">
          Offline
        </p>
        <h1 className="mt-2 text-lg font-semibold text-foreground">
          You&apos;re currently offline
        </h1>
        <p className="mt-2 text-sm text-muted">
          MAA couldn&apos;t reach the local server for this page. Reconnect to
          continue syncing your workspace and chatting with Hermes.
        </p>
        <div className="mt-5 flex items-center justify-center gap-2">
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="primary rounded-md px-3.5 py-2 text-sm font-medium transition-opacity hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
          >
            Try again
          </button>
          <Link
            href="/"
            className="secondary rounded-md px-3.5 py-2 text-sm font-medium transition-opacity hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
          >
            Go home
          </Link>
        </div>
      </div>
    </div>
  );
}
