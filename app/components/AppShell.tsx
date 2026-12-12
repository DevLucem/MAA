"use client";

import { usePathname } from "next/navigation";
import { Suspense, useEffect, useId, useState } from "react";
import { Icon } from "../assets/icons";
import { AgentProvider, useAgent } from "../lib/agent-store";
import { AssetsProvider } from "../lib/assets-store";
import { DocsProvider } from "../lib/docs-store";
import { FinanceProvider } from "../lib/finance-store";
import { SidePeekProvider } from "../lib/side-peek-store";
import { TodosProvider } from "../lib/todos-store";
import {
  recordRecentRoute,
  updateUiPrefs,
  useUiPrefs,
} from "../lib/ui-prefs";
import { WorkspaceServerProvider } from "../lib/workspace-server-store";
import {
  AgentFloatingWidget,
  AgentRightSidebar,
} from "./AgentCompanionWidget";
import { AppToolbar } from "./AppToolbar";
import { AssetsSidebar } from "./AssetsSidebar";
import { AssetDialogHost } from "./assets/AssetDialog";
import { DebouncedAutoSave } from "./DebouncedAutoSave";
import { DocTabIconSync } from "./DocTabIconSync";
import { DocsSidebar } from "./DocsSidebar";
import { FinanceSidebar } from "./FinanceSidebar";
import { TransactionDialogHost } from "./finance/TransactionDialog";
import { InlineMentionMenu } from "./InlineMentionMenu";
import { KeyboardShortcutsManager } from "./KeyboardShortcutsManager";
import { PwaInstallButton, PwaRegistrar } from "./PwaManager";
import { SettingsDialog } from "./SettingsDialog";
import { SelectionLinkToolbar } from "./SelectionLinkToolbar";
import { SidePeekPanel } from "./SidePeekPanel";
import { SmartPasteLinkHandler } from "./SmartPasteLinkHandler";
import { TodoDialogsHost } from "./todos/TodoDialogsHost";
import { TodosSidebar } from "./TodosSidebar";
import {
  openWorkspaceSearch,
  WorkspaceSearchDialog,
} from "./WorkspaceSearchDialog";

function RecentRouteTracker() {
  const pathname = usePathname();
  useEffect(() => {
    if (pathname) {
      recordRecentRoute(pathname);
    }
  }, [pathname]);
  return null;
}

function AppShellInner({ children }: { children: React.ReactNode }) {
  const sidebarId = useId();
  const { settingsOpen, openSettings, closeSettings } = useAgent();
  const uiPrefs = useUiPrefs();
  const desktopOpen = uiPrefs.desktopSidebarOpen ?? true;
  const hiddenMenus = uiPrefs.hiddenSidebarMenus ?? [];
  const [mobileOpen, setMobileOpen] = useState(false);

  useEffect(() => {
    if (!mobileOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setMobileOpen(false);
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [mobileOpen]);

  return (
    <>
      <div className="group/shell flex h-dvh bg-canvas">
        {mobileOpen && (
          <div
            aria-hidden="true"
            onClick={() => setMobileOpen(false)}
            className="fixed inset-x-0 top-12 bottom-0 z-30 bg-black/50 md:hidden"
          />
        )}

        <aside
          id={sidebarId}
          aria-label="Sidebar"
          className={`w-64 shrink-0 flex-col overflow-hidden border-e border-border bg-surface group-has-[[data-login-page]]/shell:!hidden ${
            mobileOpen ? "fixed top-12 bottom-0 start-0 z-40 flex" : "hidden"
          } ${
            desktopOpen
              ? "md:static md:inset-auto md:z-auto md:flex"
              : "md:hidden"
          }`}
        >
          <div className="scroll-region min-h-0 flex-1">
            <div className="px-3 pt-3 pb-1">
              <button
                type="button"
                onClick={() => {
                  setMobileOpen(false);
                  openWorkspaceSearch();
                }}
                className="flex w-full items-center justify-between gap-2 rounded-md border border-border bg-canvas px-2.5 py-1.5 text-xs font-medium text-muted transition-colors hover:bg-secondary hover:text-foreground focus-visible:outline-2 focus-visible:outline-primary"
              >
                <span className="flex items-center gap-2">
                  <Icon name="search" className="size-3.5 shrink-0" />
                  <span>Search</span>
                </span>
                <kbd className="rounded bg-surface px-1.5 py-0.5 font-mono text-[10px] text-muted">
                  ⌘K
                </kbd>
              </button>
            </div>
            <Suspense fallback={null}>
              {!hiddenMenus.includes("docs") && (
                <DocsSidebar onNavigate={() => setMobileOpen(false)} />
              )}
              {!hiddenMenus.includes("finance") && (
                <FinanceSidebar onNavigate={() => setMobileOpen(false)} />
              )}
              {!hiddenMenus.includes("todos") && (
                <TodosSidebar onNavigate={() => setMobileOpen(false)} />
              )}
              {!hiddenMenus.includes("assets") && (
                <AssetsSidebar onNavigate={() => setMobileOpen(false)} />
              )}
            </Suspense>
          </div>

          <div className="shrink-0 border-t border-border p-2.5">
            <PwaInstallButton onAction={() => setMobileOpen(false)} />
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => {
                  setMobileOpen(false);
                  openSettings();
                }}
                className="flex min-w-0 flex-1 items-center gap-2 rounded-md px-2.5 py-2 text-sm font-medium text-muted transition-colors hover:bg-secondary hover:text-foreground focus-visible:outline-2 focus-visible:outline-primary"
              >
                <Icon name="settings" className="size-4 shrink-0" />
                <span>Settings</span>
              </button>
              <button
                type="button"
                title="Lock / Sign out"
                aria-label="Lock / Sign out"
                onClick={async () => {
                  setMobileOpen(false);
                  await fetch("/api/auth/logout", { method: "POST" });
                  window.location.replace("/login");
                }}
                className="inline-flex size-8 shrink-0 items-center justify-center rounded-md text-muted transition-colors hover:bg-secondary hover:text-foreground focus-visible:outline-2 focus-visible:outline-primary"
              >
                <Icon name="lock" className="size-4" />
              </button>
            </div>
          </div>
        </aside>

        <div className="flex min-w-0 flex-1 flex-col bg-canvas">
          <div className="group-has-[[data-login-page]]/shell:hidden">
            <Suspense
              fallback={
                <header className="flex h-12 shrink-0 items-center bg-canvas px-3" />
              }
            >
              <AppToolbar
                sidebarId={sidebarId}
                desktopOpen={desktopOpen}
                mobileOpen={mobileOpen}
                onToggleDesktop={() =>
                  updateUiPrefs((prev) => ({
                    ...prev,
                    desktopSidebarOpen: !(prev.desktopSidebarOpen ?? true),
                  }))
                }
                onToggleMobile={() => setMobileOpen((prev) => !prev)}
              />
            </Suspense>
          </div>

          <div className="flex min-h-0 min-w-0 flex-1 overflow-hidden">
            <main className="scroll-region min-w-0 flex-1">{children}</main>
            <Suspense fallback={null}>
              <SidePeekPanel />
            </Suspense>
            <Suspense fallback={null}>
              <AgentRightSidebar />
            </Suspense>
          </div>
        </div>
      </div>

      <Suspense fallback={null}>
        <AgentFloatingWidget />
      </Suspense>
      <SelectionLinkToolbar />
      <SmartPasteLinkHandler />
      <Suspense fallback={null}>
        <InlineMentionMenu />
        <WorkspaceSearchDialog />
      </Suspense>
      <SettingsDialog open={settingsOpen} onClose={closeSettings} />
      <TransactionDialogHost />
      <AssetDialogHost />
      <DebouncedAutoSave />
      <PwaRegistrar />
      <Suspense fallback={null}>
        <RecentRouteTracker />
        <DocTabIconSync />
        <TodoDialogsHost />
        <KeyboardShortcutsManager
          onToggleMobileSidebar={() => setMobileOpen((prev) => !prev)}
        />
      </Suspense>
    </>
  );
}

/** Three-region layout shell with a toggleable sidebar, contextual toolbar, and main canvas. */
export function AppShell({ children }: { children: React.ReactNode }) {
  return (
    <WorkspaceServerProvider>
      <DocsProvider>
        <SidePeekProvider>
          <FinanceProvider>
            <TodosProvider>
              <AssetsProvider>
                <AgentProvider>
                  <AppShellInner>{children}</AppShellInner>
                </AgentProvider>
              </AssetsProvider>
            </TodosProvider>
          </FinanceProvider>
        </SidePeekProvider>
      </DocsProvider>
    </WorkspaceServerProvider>
  );
}
