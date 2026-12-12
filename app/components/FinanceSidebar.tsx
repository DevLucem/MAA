"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import type React from "react";
import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { Icon } from "../assets/icons";
import {
  buildFinanceAccountHref,
  extractFinanceAccountIdFromPathname,
  isSameLogicalPathname,
} from "../lib/entity-urls";
import { useFinance } from "../lib/finance-store";
import {
  accountDisplayName,
  buildAccountTree,
  collectAccountSubtree,
  type FinanceAccount,
  getAccountAncestors,
} from "../lib/finance-utils";
import { updateUiPrefs, useUiPrefs } from "../lib/ui-prefs";
import { ItemIcon } from "./ItemIcon";
import {
  type MoveTreeTarget,
  useSidebarTreeDrag,
} from "./sidebar/useSidebarTreeDrag";

function getRowIndent(level: number): string {
  return `${1 + level * 0.75}rem`;
}

function getDropRowClass(
  itemId: string,
  dropTarget: MoveTreeTarget | null
): string {
  if (!dropTarget || dropTarget.type !== "item" || dropTarget.targetId !== itemId) {
    return "";
  }
  if (dropTarget.placement === "before") return "border-t-2 border-primary";
  if (dropTarget.placement === "after") return "border-b-2 border-primary";
  return "bg-secondary ring-2 ring-primary";
}

interface AccountTreeNodeProps {
  account: FinanceAccount;
  childrenByParent: Map<string, FinanceAccount[]>;
  depth: number;
  pathname: string;
  collapsedIds: Set<string>;
  txCountByAccount: Map<string, number>;
  draggedId: string | null;
  dropTarget: MoveTreeTarget | null;
  grabbedId: string | null;
  onToggle: (id: string) => void;
  onNewTransaction: (accountId: string) => void;
  onStartPointerDrag: (
    accountId: string,
    event: React.PointerEvent<HTMLElement>,
    fromHandle: boolean
  ) => void;
  onRegisterHandleRef: (id: string, el: HTMLButtonElement | null) => void;
  onHandleKeyDown: (
    account: FinanceAccount,
    event: React.KeyboardEvent<HTMLButtonElement>
  ) => void;
  onHandleBlur: (accountId: string) => void;
  onNavigate?: () => void;
}

function AccountTreeNode({
  account,
  childrenByParent,
  depth,
  pathname,
  collapsedIds,
  txCountByAccount,
  draggedId,
  dropTarget,
  grabbedId,
  onToggle,
  onNewTransaction,
  onStartPointerDrag,
  onRegisterHandleRef,
  onHandleKeyDown,
  onHandleBlur,
  onNavigate,
}: AccountTreeNodeProps) {
  const handleRef = useRef<HTMLButtonElement>(null);
  const children = childrenByParent.get(account.id) ?? [];
  const hasChildren = children.length > 0;
  const isExpanded = !collapsedIds.has(account.id);
  const href = buildFinanceAccountHref(account);
  const isActive = extractFinanceAccountIdFromPathname(pathname) === account.id;
  const name = accountDisplayName(account);
  const txCount = txCountByAccount.get(account.id) ?? 0;
  const isBeingDragged = draggedId === account.id;
  const isGrabbed = grabbedId === account.id;

  useEffect(() => {
    onRegisterHandleRef(account.id, handleRef.current);
    return () => onRegisterHandleRef(account.id, null);
  }, [account.id, onRegisterHandleRef]);

  return (
    <li>
      <div
        data-tree-drop-id={account.id}
        onPointerDown={(e) => onStartPointerDrag(account.id, e, false)}
        className={`group flex items-center gap-0.5 rounded-md pe-1 transition-colors ${
          isActive
            ? "bg-secondary font-medium text-foreground"
            : "text-muted hover:bg-secondary/70 hover:text-foreground"
        } ${isBeingDragged ? "opacity-50" : ""} ${
          isGrabbed ? "ring-2 ring-primary" : ""
        } ${getDropRowClass(account.id, dropTarget)}`}
        style={{ paddingInlineStart: getRowIndent(depth) }}
      >
        {hasChildren ? (
          <button
            type="button"
            aria-label={`Toggle ${name} sub-accounts`}
            aria-expanded={isExpanded}
            onClick={() => onToggle(account.id)}
            className="inline-flex size-6 shrink-0 items-center justify-center rounded text-muted hover:bg-secondary hover:text-foreground focus-visible:outline-2 focus-visible:outline-primary"
          >
            <Icon
              name="chevron-right"
              className={`size-3.5 transition-transform ${
                isExpanded ? "rotate-90" : ""
              }`}
            />
          </button>
        ) : (
          <span aria-hidden="true" className="size-6 shrink-0" />
        )}

        <Link
          href={href}
          draggable={false}
          onClick={onNavigate}
          aria-current={isActive ? "page" : undefined}
          className="flex min-w-0 flex-1 items-center gap-1.5 rounded py-1.5 text-sm focus-visible:outline-2 focus-visible:outline-primary"
        >
          {account.icon ? (
            <span className="inline-flex size-4 shrink-0 items-center justify-center text-sm leading-none">
              <ItemIcon
                icon={account.icon}
                imageClassName="size-4 rounded-sm"
                textClassName="leading-none"
                compactTextClassName="text-[10px] font-semibold leading-none"
              />
            </span>
          ) : (
            <Icon name="wallet" className="size-4 shrink-0 text-muted" />
          )}
          <span className="truncate">{name}</span>
        </Link>

        {txCount > 0 && (
          <span
            className="shrink-0 px-1 text-[11px] tabular-nums text-muted group-focus-within:hidden group-hover:hidden"
            aria-label={`${txCount} ${txCount === 1 ? "transaction" : "transactions"}`}
          >
            {txCount}
          </span>
        )}

        <button
          ref={handleRef}
          type="button"
          aria-label={`Reorder or nest ${name}`}
          aria-pressed={isGrabbed}
          title="Drag to reorder or nest"
          onPointerDown={(e) => {
            e.stopPropagation();
            onStartPointerDrag(account.id, e, true);
          }}
          onKeyDown={(e) => onHandleKeyDown(account, e)}
          onBlur={() => onHandleBlur(account.id)}
          className={`doc-drag-handle inline-flex size-6 shrink-0 cursor-grab items-center justify-center rounded text-muted transition-opacity hover:bg-secondary hover:text-foreground focus-visible:opacity-100 focus-visible:outline-2 focus-visible:outline-primary active:cursor-grabbing ${
            isGrabbed
              ? "opacity-100 text-primary"
              : "opacity-0 group-focus-within:opacity-100 group-hover:opacity-100"
          }`}
        >
          <Icon name="grip" className="size-3.5" />
        </button>

        <button
          type="button"
          aria-label={`New transaction in ${name}`}
          title="New transaction"
          onClick={() => onNewTransaction(account.id)}
          className="inline-flex size-6 shrink-0 items-center justify-center rounded text-muted opacity-0 transition-opacity group-focus-within:opacity-100 group-hover:opacity-100 hover:bg-secondary hover:text-foreground focus-visible:opacity-100 focus-visible:outline-2 focus-visible:outline-primary"
        >
          <Icon name="plus" className="size-3.5" />
        </button>
      </div>

      {hasChildren && isExpanded && (
        <ul className="mt-0.5 space-y-0.5">
          {children.map((child) => (
            <AccountTreeNode
              key={child.id}
              account={child}
              childrenByParent={childrenByParent}
              depth={depth + 1}
              pathname={pathname}
              collapsedIds={collapsedIds}
              txCountByAccount={txCountByAccount}
              draggedId={draggedId}
              dropTarget={dropTarget}
              grabbedId={grabbedId}
              onToggle={onToggle}
              onNewTransaction={onNewTransaction}
              onStartPointerDrag={onStartPointerDrag}
              onRegisterHandleRef={onRegisterHandleRef}
              onHandleKeyDown={onHandleKeyDown}
              onHandleBlur={onHandleBlur}
              onNavigate={onNavigate}
            />
          ))}
        </ul>
      )}
    </li>
  );
}

/** Collapsible Finance navigation section with nested accounts and drag-and-drop reordering/nesting. */
export function FinanceSidebar({ onNavigate }: { onNavigate?: () => void }) {
  const listId = useId();
  const navRef = useRef<HTMLElement>(null);
  const pathname = usePathname();
  const router = useRouter();
  const {
    accounts,
    transactions,
    createAccount,
    moveAccount,
    openTransactionDialog,
  } = useFinance();

  const uiPrefs = useUiPrefs();
  const expanded = uiPrefs.financeSectionExpanded ?? true;
  const collapsedIds = useMemo(
    () => new Set(uiPrefs.financeCollapsedIds ?? []),
    [uiPrefs.financeCollapsedIds]
  );
  const [userClosedOnPath, setUserClosedOnPath] = useState<{
    path: string;
    ids: Set<string>;
  }>({ path: "", ids: new Set() });
  const [announcement, setAnnouncement] = useState("");

  const isOverview = pathname === "/finance";
  const activeAccountId = extractFinanceAccountIdFromPathname(pathname);

  const { roots, childrenByParent } = useMemo(
    () => buildAccountTree(accounts),
    [accounts]
  );

  const txCountByAccount = useMemo(() => {
    const map = new Map<string, number>();
    for (const tx of transactions) {
      map.set(tx.accountId, (map.get(tx.accountId) ?? 0) + 1);
    }
    return map;
  }, [transactions]);

  // Keep the active account's ancestors open unless the user closed them on this route.
  const effectiveCollapsedIds = useMemo(() => {
    if (!activeAccountId) return collapsedIds;
    const manuallyClosed = isSameLogicalPathname(userClosedOnPath.path, pathname)
      ? userClosedOnPath.ids
      : null;
    const next = new Set(collapsedIds);
    let changed = false;
    for (const ancestor of getAccountAncestors(accounts, activeAccountId)) {
      if (ancestor.id === activeAccountId) continue;
      if (next.has(ancestor.id) && !manuallyClosed?.has(ancestor.id)) {
        next.delete(ancestor.id);
        changed = true;
      }
    }
    return changed ? next : collapsedIds;
  }, [accounts, activeAccountId, collapsedIds, pathname, userClosedOnPath]);

  const announce = useCallback((message: string) => {
    setAnnouncement("");
    requestAnimationFrame(() => setAnnouncement(message));
  }, []);

  const expandAccountBranch = useCallback((id: string) => {
    updateUiPrefs((prev) => {
      const next = new Set(prev.financeCollapsedIds ?? []);
      next.delete(id);
      return {
        ...prev,
        financeSectionExpanded: true,
        financeCollapsedIds: Array.from(next),
      };
    });
  }, []);

  const isAccountDescendant = useCallback(
    (candidateId: string, ancestorId: string) =>
      collectAccountSubtree(accounts, ancestorId).has(candidateId),
    [accounts]
  );

  const {
    draggedId,
    dropTarget,
    grabbedId,
    registerHandleRef,
    handleStartPointerDrag,
    handleKeyboardReorder,
    handleHandleBlur,
    handleNavClickCapture,
  } = useSidebarTreeDrag({
    items: accounts,
    roots,
    childrenByParent,
    navRef,
    rootLabel: "Finance",
    getLabel: accountDisplayName,
    isDescendant: isAccountDescendant,
    moveItem: moveAccount,
    onExpandItem: expandAccountBranch,
    announce,
  });

  const handleToggle = (id: string) => {
    const nextCollapsed = !effectiveCollapsedIds.has(id);
    if (nextCollapsed) {
      const subtreeIds = collectAccountSubtree(accounts, id);
      updateUiPrefs((prev) => {
        const next = new Set(prev.financeCollapsedIds ?? []);
        for (const accId of subtreeIds) next.add(accId);
        return { ...prev, financeCollapsedIds: Array.from(next) };
      });
      setUserClosedOnPath((prev) => {
        const ids = new Set(
          isSameLogicalPathname(prev.path, pathname) ? prev.ids : []
        );
        for (const accId of subtreeIds) ids.add(accId);
        return { path: pathname, ids };
      });
      return;
    }

    updateUiPrefs((prev) => {
      const next = new Set(prev.financeCollapsedIds ?? []);
      next.delete(id);
      return { ...prev, financeCollapsedIds: Array.from(next) };
    });
    setUserClosedOnPath((prev) => {
      const ids = new Set(
        isSameLogicalPathname(prev.path, pathname) ? prev.ids : []
      );
      ids.delete(id);
      return { path: pathname, ids };
    });
  };

  const handleCreate = () => {
    const account = createAccount();
    updateUiPrefs((prev) => ({ ...prev, financeSectionExpanded: true }));
    onNavigate?.();
    router.push(buildFinanceAccountHref(account));
  };

  const handleNewTransaction = (accountId: string) => {
    onNavigate?.();
    openTransactionDialog({ mode: "new", accountId });
  };

  return (
    <nav
      ref={navRef}
      aria-label="Finance"
      onClickCapture={handleNavClickCapture}
      className="px-3 pb-3"
    >
      <div
        className={`flex items-center gap-1 rounded-md px-1 py-1 transition-colors ${
          isOverview ? "bg-secondary" : ""
        }`}
      >
        <button
          type="button"
          aria-label="Toggle Finance accounts"
          aria-expanded={expanded}
          aria-controls={listId}
          onClick={() =>
            updateUiPrefs((prev) => ({
              ...prev,
              financeSectionExpanded: !(prev.financeSectionExpanded ?? true),
            }))
          }
          className="inline-flex size-7 shrink-0 items-center justify-center rounded-md text-muted transition-colors hover:bg-secondary hover:text-foreground focus-visible:outline-2 focus-visible:outline-primary"
        >
          <Icon
            name="chevron-right"
            className={`size-4 transition-transform ${expanded ? "rotate-90" : ""}`}
          />
        </button>

        <Link
          href="/finance"
          onClick={onNavigate}
          aria-current={isOverview ? "page" : undefined}
          className="min-w-0 flex-1 truncate rounded-md px-1.5 py-1 text-sm font-semibold text-foreground transition-colors hover:bg-secondary focus-visible:outline-2 focus-visible:outline-primary"
        >
          Finance
        </Link>

        <button
          type="button"
          aria-label="New account"
          onClick={() => handleCreate()}
          className="inline-flex size-7 shrink-0 items-center justify-center rounded-md text-muted transition-colors hover:bg-secondary hover:text-foreground focus-visible:outline-2 focus-visible:outline-primary"
        >
          <Icon name="plus" className="size-4" />
        </button>
      </div>

      {expanded && (
        <ul id={listId} className="mt-1 space-y-0.5">
          {draggedId && (
            <li
              data-tree-root-top
              aria-hidden="true"
              className={`h-2 rounded-sm transition-colors ${
                dropTarget?.type === "root" && dropTarget.position === "start"
                  ? "border-t-2 border-primary bg-primary/10"
                  : ""
              }`}
            />
          )}

          {roots.length === 0 ? (
            <li className="ps-10 pe-3 py-1.5 text-xs text-muted">
              No accounts yet
            </li>
          ) : (
            roots.map((account) => (
              <AccountTreeNode
                key={account.id}
                account={account}
                childrenByParent={childrenByParent}
                depth={0}
                pathname={pathname}
                collapsedIds={effectiveCollapsedIds}
                txCountByAccount={txCountByAccount}
                draggedId={draggedId}
                dropTarget={dropTarget}
                grabbedId={grabbedId}
                onToggle={handleToggle}
                onNewTransaction={handleNewTransaction}
                onStartPointerDrag={handleStartPointerDrag}
                onRegisterHandleRef={registerHandleRef}
                onHandleKeyDown={handleKeyboardReorder}
                onHandleBlur={handleHandleBlur}
                onNavigate={onNavigate}
              />
            ))
          )}

          {draggedId && (
            <li
              data-tree-root-bottom
              aria-hidden="true"
              className={`h-3 rounded-sm transition-colors ${
                dropTarget?.type === "root" && dropTarget.position === "end"
                  ? "border-b-2 border-primary bg-primary/10"
                  : ""
              }`}
            />
          )}
        </ul>
      )}

      <span role="status" aria-live="polite" className="sr-only">
        {announcement}
      </span>
    </nav>
  );
}
