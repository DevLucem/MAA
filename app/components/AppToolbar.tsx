"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Fragment, useCallback, useMemo, useState } from "react";
import { Icon } from "../assets/icons";
import { useAgent } from "../lib/agent-store";
import { useAssets } from "../lib/assets-store";
import {
  assetDisplayName,
  getAssetProjectAncestors,
  projectDisplayName as assetProjectDisplayName,
} from "../lib/assets-utils";
import { useDocs } from "../lib/docs-store";
import { getDocAncestors, getDocStats } from "../lib/docs-utils";
import {
  buildAssetProjectHref,
  buildDatabaseHref,
  buildDocHref,
  buildFinanceAccountHref,
  buildTodoProjectSlugHref,
  extractAssetIdFromPathname,
  extractAssetProjectIdFromPathname,
  extractDatabaseIdFromPathname,
  extractDocIdFromPathname,
  extractFinanceAccountIdFromPathname,
  extractTodoProjectIdFromPathname,
} from "../lib/entity-urls";
import { useFinance } from "../lib/finance-store";
import { accountDisplayName, getAccountAncestors } from "../lib/finance-utils";
import { useTodos } from "../lib/todos-store";
import { getProjectAncestors, projectDisplayName } from "../lib/todos-utils";
import { ItemIcon } from "./ItemIcon";
import { AssetsToolbarActions } from "./toolbar/AssetsToolbarActions";
import { DocToolbarActions } from "./toolbar/DocToolbarActions";
import { FinanceToolbarActions } from "./toolbar/FinanceToolbarActions";
import { TodosToolbarActions } from "./toolbar/TodosToolbarActions";

function SidebarToggleButton({
  open,
  onToggle,
  controlsId,
  className,
}: {
  open: boolean;
  onToggle: () => void;
  controlsId: string;
  className: string;
}) {
  return (
    <button
      type="button"
      aria-label={open ? "Hide sidebar" : "Show sidebar"}
      aria-expanded={open}
      aria-controls={controlsId}
      onClick={onToggle}
      className={`size-8 shrink-0 items-center justify-center rounded-md text-foreground transition-colors hover:bg-secondary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary ${className}`}
    >
      <Icon name="menu" className="size-4" />
    </button>
  );
}

interface AppToolbarProps {
  sidebarId: string;
  desktopOpen: boolean;
  mobileOpen: boolean;
  onToggleDesktop: () => void;
  onToggleMobile: () => void;
}

/** Notion-style top toolbar with breadcrumb navigation and active document/database controls. */
export function AppToolbar({
  sidebarId,
  desktopOpen,
  mobileOpen,
  onToggleDesktop,
  onToggleMobile,
}: AppToolbarProps) {
  const pathname = usePathname();
  const { docs, getDatabase } = useDocs();
  const { accounts: financeAccounts } = useFinance();
  const { projects: assetProjects, getAsset } = useAssets();
  const { projects: todoProjects } = useTodos();
  const { activeSession } = useAgent();

  const [copiedLabel, setCopiedLabel] = useState<string | null>(null);
  const [announcement, setAnnouncement] = useState("");

  const activeRouteDbId = useMemo(
    () => extractDatabaseIdFromPathname(pathname),
    [pathname]
  );

  const activeDocId = useMemo(
    () => extractDocIdFromPathname(pathname),
    [pathname]
  );

  const activeDoc = useMemo(
    () => (activeDocId ? docs.find((d) => d.id === activeDocId) ?? null : null),
    [activeDocId, docs]
  );

  const activeRouteDb = useMemo(
    () => (activeRouteDbId ? getDatabase(activeRouteDbId) ?? null : null),
    [activeRouteDbId, getDatabase]
  );

  const breadcrumbDocs = useMemo(() => {
    if (activeDoc) return getDocAncestors(docs, activeDoc.id);
    if (activeRouteDb) return getDocAncestors(docs, activeRouteDb.parentDocId);
    return [];
  }, [activeDoc, activeRouteDb, docs]);

  const stats = useMemo(
    () => (activeDoc ? getDocStats(activeDoc) : null),
    [activeDoc]
  );

  const announce = useCallback((message: string) => {
    setAnnouncement("");
    requestAnimationFrame(() => setAnnouncement(message));
  }, []);

  const flashCopied = useCallback(
    (label: string) => {
      setCopiedLabel(label);
      announce(label);
      window.setTimeout(() => {
        setCopiedLabel((curr) => (curr === label ? null : curr));
      }, 1800);
    },
    [announce]
  );

  const isDocsRoute = pathname === "/docs" || pathname.startsWith("/docs/");
  const isFinanceRoute =
    pathname === "/finance" || pathname.startsWith("/finance/");

  const financeAccountId = extractFinanceAccountIdFromPathname(pathname);
  const financeBreadcrumbs = useMemo(
    () =>
      financeAccountId
        ? getAccountAncestors(financeAccounts, financeAccountId)
        : [],
    [financeAccountId, financeAccounts]
  );
  const activeFinanceAccount =
    financeBreadcrumbs.length > 0 &&
    financeBreadcrumbs[financeBreadcrumbs.length - 1].id === financeAccountId
      ? financeBreadcrumbs[financeBreadcrumbs.length - 1]
      : null;

  const isTodosRoute =
    pathname === "/todos" || pathname.startsWith("/todos/");
  const todoProjectId = extractTodoProjectIdFromPathname(pathname);
  const todoProjectBreadcrumbs = useMemo(
    () =>
      todoProjectId ? getProjectAncestors(todoProjects, todoProjectId) : [],
    [todoProjectId, todoProjects]
  );
  const activeTodoProject =
    todoProjectBreadcrumbs.length > 0 &&
    todoProjectBreadcrumbs[todoProjectBreadcrumbs.length - 1].id ===
      todoProjectId
      ? todoProjectBreadcrumbs[todoProjectBreadcrumbs.length - 1]
      : null;

  const isAssetsRoute =
    pathname === "/assets" || pathname.startsWith("/assets/");
  const assetProjectId = extractAssetProjectIdFromPathname(pathname);
  const assetId = extractAssetIdFromPathname(pathname);
  const assetBreadcrumbs = useMemo(
    () =>
      assetProjectId
        ? getAssetProjectAncestors(assetProjects, assetProjectId)
        : [],
    [assetProjectId, assetProjects]
  );
  const activeAssetItem = assetId ? getAsset(assetId) : undefined;
  const activeAssetProject =
    assetBreadcrumbs.length > 0 &&
    assetBreadcrumbs[assetBreadcrumbs.length - 1].id === assetProjectId
      ? assetBreadcrumbs[assetBreadcrumbs.length - 1]
      : null;

  const handleCopyLink = useCallback(async () => {
    try {
      const origin = window.location.origin;
      const suffix = `${window.location.search}${window.location.hash}`;
      const canonicalPath = activeDoc
        ? buildDocHref(activeDoc)
        : activeRouteDb
          ? buildDatabaseHref(activeRouteDb)
          : activeFinanceAccount
            ? buildFinanceAccountHref(activeFinanceAccount)
            : activeTodoProject
              ? buildTodoProjectSlugHref(activeTodoProject)
              : null;
      const urlToCopy = canonicalPath
        ? `${origin}${canonicalPath}${suffix}`
        : window.location.href;
      await navigator.clipboard.writeText(urlToCopy);
      flashCopied("Copied link");
    } catch {
      flashCopied("Copy failed");
    }
  }, [
    activeDoc,
    activeFinanceAccount,
    activeRouteDb,
    activeTodoProject,
    flashCopied,
  ]);

  const todosSubViewLabel = pathname === "/todos/inbox" ? "Inbox" : null;

  return (
    <header className="flex h-12 shrink-0 items-center justify-between gap-2 bg-canvas px-3">
      {/* Left side: Hamburger toggle + Breadcrumb */}
      <div className="flex min-w-0 items-center gap-1.5">
        <SidebarToggleButton
          open={mobileOpen}
          onToggle={onToggleMobile}
          controlsId={sidebarId}
          className="inline-flex md:hidden"
        />
        <SidebarToggleButton
          open={desktopOpen}
          onToggle={onToggleDesktop}
          controlsId={sidebarId}
          className="hidden md:inline-flex"
        />

        <nav
          aria-label="Breadcrumb"
          className="flex min-w-0 items-center gap-1 text-sm"
        >
          <Link
            href="/"
            aria-current={pathname === "/" ? "page" : undefined}
            className="shrink-0 rounded px-1.5 py-1 font-medium text-foreground transition-colors hover:bg-secondary focus-visible:outline-2 focus-visible:outline-primary"
          >
            MAA
          </Link>

          {pathname === "/" && (
            <>
              <span aria-hidden="true" className="text-muted">
                /
              </span>
              <span className="inline-flex min-w-0 items-center gap-1.5 truncate rounded px-1.5 py-1 font-medium text-foreground">
                <Icon name="bot" className="size-3.5 shrink-0 text-primary" />
                <span className="truncate">
                  {activeSession.title || "Hermes Agent"}
                </span>
              </span>
            </>
          )}

          {isDocsRoute && (
            <>
              <span aria-hidden="true" className="text-muted">
                /
              </span>
              {pathname === "/docs" ? (
                <span
                  aria-current="page"
                  className="truncate rounded px-1.5 py-1 font-medium text-foreground"
                >
                  Docs
                </span>
              ) : (
                <Link
                  href="/docs"
                  className="shrink-0 rounded px-1.5 py-1 text-muted transition-colors hover:bg-secondary hover:text-foreground focus-visible:outline-2 focus-visible:outline-primary"
                >
                  Docs
                </Link>
              )}
            </>
          )}

          {isFinanceRoute && (
            <>
              <span aria-hidden="true" className="text-muted">
                /
              </span>
              {pathname === "/finance" ? (
                <span
                  aria-current="page"
                  className="truncate rounded px-1.5 py-1 font-medium text-foreground"
                >
                  Finance
                </span>
              ) : (
                <Link
                  href="/finance"
                  className="shrink-0 rounded px-1.5 py-1 text-muted transition-colors hover:bg-secondary hover:text-foreground focus-visible:outline-2 focus-visible:outline-primary"
                >
                  Finance
                </Link>
              )}
              {financeBreadcrumbs.map((account, idx) => {
                const isLast = idx === financeBreadcrumbs.length - 1;
                const label = accountDisplayName(account);
                return (
                  <Fragment key={account.id}>
                    <span aria-hidden="true" className="text-muted">
                      /
                    </span>
                    {isLast ? (
                      <span
                        aria-current="page"
                        className="inline-flex min-w-0 items-center gap-1.5 truncate rounded px-1.5 py-1 font-medium text-foreground"
                      >
                        <ItemIcon
                          icon={account.icon}
                          imageClassName="size-3.5 rounded-sm"
                          textClassName="leading-none"
                          compactTextClassName="text-[10px] font-semibold leading-none"
                        />
                        <span className="truncate">{label}</span>
                      </span>
                    ) : (
                      <Link
                        href={buildFinanceAccountHref(account)}
                        className="inline-flex max-w-36 items-center gap-1.5 truncate rounded px-1.5 py-1 text-muted transition-colors hover:bg-secondary hover:text-foreground focus-visible:outline-2 focus-visible:outline-primary"
                      >
                        <ItemIcon
                          icon={account.icon}
                          imageClassName="size-3.5 rounded-sm"
                          textClassName="leading-none"
                          compactTextClassName="text-[10px] font-semibold leading-none"
                        />
                        <span className="truncate">{label}</span>
                      </Link>
                    )}
                  </Fragment>
                );
              })}
            </>
          )}

          {isAssetsRoute && (
            <>
              <span aria-hidden="true" className="text-muted">
                /
              </span>
              {pathname === "/assets" ? (
                <span
                  aria-current="page"
                  className="truncate rounded px-1.5 py-1 font-medium text-foreground"
                >
                  Assets
                </span>
              ) : (
                <Link
                  href="/assets"
                  className="shrink-0 rounded px-1.5 py-1 text-muted transition-colors hover:bg-secondary hover:text-foreground focus-visible:outline-2 focus-visible:outline-primary"
                >
                  Assets
                </Link>
              )}
              {assetBreadcrumbs.map((proj, idx) => {
                const isLast =
                  idx === assetBreadcrumbs.length - 1 && !activeAssetItem;
                const label = assetProjectDisplayName(proj);
                return (
                  <Fragment key={proj.id}>
                    <span aria-hidden="true" className="text-muted">
                      /
                    </span>
                    {isLast ? (
                      <span
                        aria-current="page"
                        className="inline-flex min-w-0 items-center gap-1.5 truncate rounded px-1.5 py-1 font-medium text-foreground"
                      >
                        <ItemIcon
                          icon={proj.icon}
                          imageClassName="size-3.5 rounded-sm"
                          textClassName="leading-none"
                          compactTextClassName="text-[10px] font-semibold leading-none"
                        />
                        <span className="truncate">{label}</span>
                      </span>
                    ) : (
                      <Link
                        href={buildAssetProjectHref(proj)}
                        className="inline-flex max-w-36 items-center gap-1.5 truncate rounded px-1.5 py-1 text-muted transition-colors hover:bg-secondary hover:text-foreground focus-visible:outline-2 focus-visible:outline-primary"
                      >
                        <ItemIcon
                          icon={proj.icon}
                          imageClassName="size-3.5 rounded-sm"
                          textClassName="leading-none"
                          compactTextClassName="text-[10px] font-semibold leading-none"
                        />
                        <span className="truncate">{label}</span>
                      </Link>
                    )}
                  </Fragment>
                );
              })}
              {activeAssetItem && (
                <>
                  <span aria-hidden="true" className="text-muted">
                    /
                  </span>
                  <span
                    aria-current="page"
                    className="truncate rounded px-1.5 py-1 font-medium text-foreground"
                  >
                    {assetDisplayName(activeAssetItem)}
                  </span>
                </>
              )}
            </>
          )}

          {isTodosRoute && (
            <>
              <span aria-hidden="true" className="text-muted">
                /
              </span>
              {pathname === "/todos" ? (
                <span
                  aria-current="page"
                  className="truncate rounded px-1.5 py-1 font-medium text-foreground"
                >
                  Todos
                </span>
              ) : (
                <Link
                  href="/todos"
                  className="shrink-0 rounded px-1.5 py-1 text-muted transition-colors hover:bg-secondary hover:text-foreground focus-visible:outline-2 focus-visible:outline-primary"
                >
                  Todos
                </Link>
              )}

              {todosSubViewLabel && (
                <>
                  <span aria-hidden="true" className="text-muted">
                    /
                  </span>
                  <span
                    aria-current="page"
                    className="truncate rounded px-1.5 py-1 font-medium text-foreground"
                  >
                    {todosSubViewLabel}
                  </span>
                </>
              )}

              {todoProjectBreadcrumbs.map((proj, idx) => {
                const isLast = idx === todoProjectBreadcrumbs.length - 1;
                const label = projectDisplayName(proj);
                return (
                  <Fragment key={proj.id}>
                    <span aria-hidden="true" className="text-muted">
                      /
                    </span>
                    {isLast ? (
                      <span
                        aria-current="page"
                        className="inline-flex min-w-0 items-center gap-1.5 truncate rounded px-1.5 py-1 font-medium text-foreground"
                      >
                        {proj.icon ? (
                          <ItemIcon
                            icon={proj.icon}
                            imageClassName="size-3.5 rounded-sm"
                            textClassName="leading-none"
                            compactTextClassName="text-[10px] font-semibold leading-none"
                          />
                        ) : (
                          <span
                            aria-hidden="true"
                            className="inline-flex size-3.5 shrink-0 items-center justify-center"
                            style={{ color: `var(--notion-${proj.color})` }}
                          >
                            <Icon name="hash" className="size-3.5" />
                          </span>
                        )}
                        <span className="truncate">{label}</span>
                      </span>
                    ) : (
                      <Link
                        href={buildTodoProjectSlugHref(proj)}
                        className="inline-flex max-w-36 items-center gap-1.5 truncate rounded px-1.5 py-1 text-muted transition-colors hover:bg-secondary hover:text-foreground focus-visible:outline-2 focus-visible:outline-primary"
                      >
                        {proj.icon ? (
                          <ItemIcon
                            icon={proj.icon}
                            imageClassName="size-3.5 rounded-sm"
                            textClassName="leading-none"
                            compactTextClassName="text-[10px] font-semibold leading-none"
                          />
                        ) : (
                          <span
                            aria-hidden="true"
                            className="inline-flex size-3.5 shrink-0 items-center justify-center"
                            style={{ color: `var(--notion-${proj.color})` }}
                          >
                            <Icon name="hash" className="size-3.5" />
                          </span>
                        )}
                        <span className="truncate">{label}</span>
                      </Link>
                    )}
                  </Fragment>
                );
              })}
            </>
          )}

          {breadcrumbDocs.map((item, idx) => {
            const isLastDoc =
              Boolean(activeDoc) && idx === breadcrumbDocs.length - 1;
            const title = item.title.trim() || "Untitled";
            const itemDb = item.databaseId
              ? getDatabase(item.databaseId)
              : undefined;
            return (
              <Fragment key={item.id}>
                {itemDb && (
                  <>
                    <span aria-hidden="true" className="text-muted">
                      /
                    </span>
                    <Link
                      href={buildDatabaseHref(itemDb)}
                      className="inline-flex max-w-36 items-center gap-1.5 truncate rounded px-1.5 py-1 text-muted transition-colors hover:bg-secondary hover:text-foreground focus-visible:outline-2 focus-visible:outline-primary"
                    >
                      {itemDb.icon ? (
                        <ItemIcon
                          icon={itemDb.icon}
                          imageClassName="size-3.5 rounded-sm"
                          textClassName="leading-none"
                          compactTextClassName="text-[10px] font-semibold leading-none"
                        />
                      ) : (
                        <Icon
                          name="database"
                          className="size-3.5 shrink-0 text-muted"
                        />
                      )}
                      <span className="truncate">{itemDb.title}</span>
                    </Link>
                  </>
                )}
                <span aria-hidden="true" className="text-muted">
                  /
                </span>
                {isLastDoc ? (
                  <span
                    aria-current="page"
                    className="inline-flex min-w-0 items-center gap-1.5 truncate rounded px-1.5 py-1 font-medium text-foreground"
                  >
                    <ItemIcon
                      icon={item.icon}
                      imageClassName="size-3.5 rounded-sm"
                      textClassName="leading-none"
                      compactTextClassName="text-[10px] font-semibold leading-none"
                    />
                    <span className="truncate">{title}</span>
                  </span>
                ) : (
                  <Link
                    href={buildDocHref(item)}
                    className="inline-flex max-w-36 items-center gap-1.5 truncate rounded px-1.5 py-1 text-muted transition-colors hover:bg-secondary hover:text-foreground focus-visible:outline-2 focus-visible:outline-primary"
                  >
                    <ItemIcon
                      icon={item.icon}
                      imageClassName="size-3.5 rounded-sm"
                      textClassName="leading-none"
                      compactTextClassName="text-[10px] font-semibold leading-none"
                    />
                    <span className="truncate">{title}</span>
                  </Link>
                )}
              </Fragment>
            );
          })}

          {activeRouteDb && (
            <>
              <span aria-hidden="true" className="text-muted">
                /
              </span>
              <span
                aria-current="page"
                className="inline-flex min-w-0 items-center gap-1.5 truncate rounded px-1.5 py-1 font-medium text-foreground"
              >
                {activeRouteDb.icon ? (
                  <ItemIcon
                    icon={activeRouteDb.icon}
                    imageClassName="size-3.5 rounded-sm"
                    textClassName="leading-none"
                    compactTextClassName="text-[10px] font-semibold leading-none"
                  />
                ) : (
                  <Icon
                    name="database"
                    className="size-3.5 shrink-0 text-muted"
                  />
                )}
                <span className="truncate">{activeRouteDb.title}</span>
              </span>
            </>
          )}
        </nav>
      </div>

      {/* Right side: Doc or Database actions */}
      {activeDoc && stats && (
        <DocToolbarActions
          activeDoc={activeDoc}
          stats={stats}
          copiedLabel={copiedLabel}
          onCopyLink={handleCopyLink}
          onFlashLabel={flashCopied}
        />
      )}

      {!activeDoc && activeRouteDb && (
        <div className="flex shrink-0 items-center gap-1">
          {copiedLabel && (
            <span className="rounded-full bg-secondary px-2 py-0.5 text-xs font-medium text-foreground">
              {copiedLabel}
            </span>
          )}

          <button
            type="button"
            aria-label="Copy link"
            onClick={() => void handleCopyLink()}
            className="inline-flex size-8 items-center justify-center rounded-md text-foreground transition-colors hover:bg-secondary focus-visible:outline-2 focus-visible:outline-primary"
          >
            <Icon name="link" className="size-4" />
          </button>
        </div>
      )}

      {!activeDoc && !activeRouteDb && activeFinanceAccount && (
        <FinanceToolbarActions
          account={activeFinanceAccount}
          copiedLabel={copiedLabel}
          onCopyLink={handleCopyLink}
          onFlashLabel={flashCopied}
        />
      )}

      {!activeDoc && !activeRouteDb && !activeFinanceAccount && isTodosRoute && (
        <TodosToolbarActions
          project={activeTodoProject}
          defaultProjectId={
            activeTodoProject
              ? activeTodoProject.id
              : pathname === "/todos/inbox"
                ? null
                : undefined
          }
          copiedLabel={copiedLabel}
          onCopyLink={handleCopyLink}
          onFlashLabel={flashCopied}
        />
      )}

      {!activeDoc &&
        !activeRouteDb &&
        !activeFinanceAccount &&
        !isTodosRoute &&
        isAssetsRoute &&
        activeAssetProject &&
        !activeAssetItem && (
          <AssetsToolbarActions
            project={activeAssetProject}
            copiedLabel={copiedLabel}
            onCopyLink={handleCopyLink}
          />
        )}

      <span role="status" aria-live="polite" className="sr-only">
        {announcement}
      </span>
    </header>
  );
}
