"use client";

import {
  useParams,
  usePathname,
  useRouter,
  useSearchParams,
} from "next/navigation";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import { Icon } from "../assets/icons";
import { resolveCoverBackground } from "../lib/docs-utils";
import {
  buildFinanceAccountHref,
  extractEntityId,
  extractFinanceAccountIdFromPathname,
} from "../lib/entity-urls";
import { useFinance } from "../lib/finance-store";
import {
  buildAccountTree,
  collectAccountSubtree,
  extractTags,
  trailingTagFragment,
} from "../lib/finance-utils";
import { useCanonicalUrl } from "../lib/use-canonical-url";
import { useDismissible } from "../lib/use-dismissible";
import {
  ADD_DESCRIPTION_EVENT,
  type EntityHeaderActionDetail,
  OPEN_COVER_PICKER_EVENT,
  useEntityDescriptionVisible,
} from "../lib/ui-prefs";
import { EntityTagsBar } from "./EntityTagsBar";
import { RichDescriptionEditor } from "./RichDescriptionEditor";
import { InlineLinkChips } from "./RichLinkText";
import { AccountBreakdown } from "./finance/AccountBreakdown";
import { FinanceLedger } from "./finance/FinanceLedger";
import { CoverPickerPopover, PageCoverBanner } from "./editor/PageCoverHeader";
import { IconPickerPopover } from "./IconPickerPopover";
import { ItemIcon } from "./ItemIcon";

/** Single account page: editable cover/name/icon/description, its stats, and its transactions. */
export function FinanceAccountView() {
  const params = useParams<{ accountId: string }>();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const accountId =
    extractFinanceAccountIdFromPathname(pathname) ??
    extractEntityId(params.accountId ?? "");
  const router = useRouter();
  const nameId = useId();
  const descId = useId();
  const {
    hydrated,
    accounts,
    transactions,
    recurringRules,
    dueOccurrences,
    getAccount,
    updateAccount,
    getIncludeSubAccounts,
  } = useFinance();

  const includeSubAccounts = getIncludeSubAccounts(accountId);

  const account = getAccount(accountId);
  const rawTxParam = searchParams.get("tx");
  const focusedTx = useMemo(() => {
    if (!rawTxParam) return undefined;
    const txId = extractEntityId(rawTxParam);
    return transactions.find((tx) => tx.id === txId);
  }, [rawTxParam, transactions]);
  const canonicalAccountHref = account
    ? buildFinanceAccountHref(
        account,
        rawTxParam ? (focusedTx ?? rawTxParam) : undefined
      )
    : null;
  useCanonicalUrl(account?.id, canonicalAccountHref);
  const [iconPickerOpen, setIconPickerOpen] = useState(false);
  const [coverPickerOpen, setCoverPickerOpen] = useState(false);
  const [nameFocused, setNameFocused] = useState(false);
  const iconWrapRef = useRef<HTMLDivElement>(null);
  const coverPickerRef = useRef<HTMLDivElement>(null);
  const changeCoverBtnRef = useRef<HTMLButtonElement>(null);
  const nameInputRef = useRef<HTMLInputElement>(null);
  const descWrapRef = useRef<HTMLDivElement>(null);

  const hasDescription = Boolean(account?.description?.trim());
  const showDescription = useEntityDescriptionVisible(
    "account",
    accountId,
    hasDescription
  );

  useDismissible(iconPickerOpen, [iconWrapRef], () => setIconPickerOpen(false));
  useDismissible(
    coverPickerOpen,
    [coverPickerRef, changeCoverBtnRef],
    (reason) => {
      setCoverPickerOpen(false);
      if (reason === "escape" && account?.cover) {
        changeCoverBtnRef.current?.focus();
      }
    }
  );

  useEffect(() => {
    const handleOpenCover = (event: Event) => {
      const detail = (event as CustomEvent<EntityHeaderActionDetail>).detail;
      if (detail?.entityType === "account" && detail.entityId === accountId) {
        setCoverPickerOpen(true);
      }
    };
    const handleAddDescription = (event: Event) => {
      const detail = (event as CustomEvent<EntityHeaderActionDetail>).detail;
      if (detail?.entityType === "account" && detail.entityId === accountId) {
        requestAnimationFrame(() => {
          descWrapRef.current
            ?.querySelector<HTMLElement>('[contenteditable="true"]')
            ?.focus();
        });
      }
    };
    window.addEventListener(OPEN_COVER_PICKER_EVENT, handleOpenCover);
    window.addEventListener(ADD_DESCRIPTION_EVENT, handleAddDescription);
    return () => {
      window.removeEventListener(OPEN_COVER_PICKER_EVENT, handleOpenCover);
      window.removeEventListener(ADD_DESCRIPTION_EVENT, handleAddDescription);
    };
  }, [accountId]);

  const children = useMemo(
    () => buildAccountTree(accounts).childrenByParent.get(accountId) ?? [],
    [accounts, accountId]
  );
  const hasChildren = children.length > 0;
  const showSubtree = includeSubAccounts && hasChildren;

  const scopeIds = useMemo(
    () =>
      showSubtree ? collectAccountSubtree(accounts, accountId) : new Set([accountId]),
    [accountId, accounts, showSubtree]
  );
  const scopedTransactions = useMemo(
    () => transactions.filter((tx) => scopeIds.has(tx.accountId)),
    [scopeIds, transactions]
  );
  const scopedDue = useMemo(
    () => dueOccurrences.filter((item) => scopeIds.has(item.rule.accountId)),
    [dueOccurrences, scopeIds]
  );
  const scopedRules = useMemo(
    () => recurringRules.filter((rule) => scopeIds.has(rule.accountId)),
    [recurringRules, scopeIds]
  );

  if (!hydrated) {
    return (
      <div className="mx-auto max-w-6xl px-4 py-6 text-sm text-muted sm:px-8 lg:px-12">
        Loading…
      </div>
    );
  }

  if (!account) {
    return (
      <div className="mx-auto max-w-6xl px-4 py-12 text-center sm:px-8 lg:px-12">
        <p className="text-sm font-medium text-foreground">Account not found</p>
        <p className="mt-1 text-xs text-muted">It may have been moved to trash.</p>
        <button
          type="button"
          onClick={() => router.push("/finance")}
          className="mt-4 h-9 rounded-md border border-border px-3 text-sm font-medium hover:bg-secondary focus-visible:outline-2 focus-visible:outline-primary"
        >
          Back to Finance
        </button>
      </div>
    );
  }

  const coverBg = resolveCoverBackground(account.cover);

  return (
    <div className="min-h-full">
      {coverBg && (
        <PageCoverBanner
          coverBg={coverBg}
          containerClassName="max-w-6xl px-4 sm:px-8 lg:px-12"
          changeBtnRef={changeCoverBtnRef}
          onTogglePicker={() => setCoverPickerOpen((prev) => !prev)}
          onRemove={() => {
            updateAccount(account.id, { cover: undefined });
            setCoverPickerOpen(false);
          }}
        />
      )}

      <div className="mx-auto max-w-6xl space-y-6 px-4 py-6 sm:px-8 lg:px-12">
        <div className="relative space-y-2">
          {coverPickerOpen && (
            <CoverPickerPopover
              coverPickerRef={coverPickerRef}
              currentCover={account.cover}
              onSelectCover={(cover) => {
                updateAccount(account.id, { cover });
                setCoverPickerOpen(false);
              }}
            />
          )}

          <div className="flex min-w-0 items-center gap-2">
          <div ref={iconWrapRef} className="relative">
            <button
              type="button"
              aria-label="Change account icon"
              aria-expanded={iconPickerOpen}
              onClick={() => setIconPickerOpen((prev) => !prev)}
              className="inline-flex size-11 items-center justify-center rounded-lg text-2xl transition-colors hover:bg-secondary focus-visible:outline-2 focus-visible:outline-primary"
            >
              <ItemIcon
                icon={account.icon}
                imageClassName="size-7 rounded-md"
                textClassName="leading-none"
                compactTextClassName="text-sm font-bold leading-none"
                fallback={<Icon name="wallet" className="size-6 text-muted" />}
              />
            </button>
            {iconPickerOpen && (
              <IconPickerPopover
                selectedIcon={account.icon}
                label="Choose account icon"
                onSelect={(emoji) => {
                  updateAccount(account.id, { icon: emoji });
                  setIconPickerOpen(false);
                }}
              />
            )}
          </div>
          <label htmlFor={nameId} className="sr-only">
            Account name
          </label>
          <input
            ref={nameInputRef}
            id={nameId}
            key={account.id}
            type="text"
            data-linkable="markdown"
            autoFocus={!account.name}
            autoComplete="off"
            value={account.name}
            onFocus={() => setNameFocused(true)}
            onBlur={() => {
              setNameFocused(false);
              const { text, tags: found } = extractTags(account.name, false);
              if (found.length > 0) {
                const existing = account.tags ?? [];
                const merged = [
                  ...existing,
                  ...found.filter((t) => !existing.includes(t)),
                ];
                updateAccount(account.id, { name: text, tags: merged });
              }
            }}
            onChange={(e) => {
              const { text, tags: found } = extractTags(e.target.value, true);
              if (found.length > 0) {
                const existing = account.tags ?? [];
                const merged = [
                  ...existing,
                  ...found.filter((t) => !existing.includes(t)),
                ];
                updateAccount(account.id, { name: text, tags: merged });
              } else {
                updateAccount(account.id, { name: e.target.value });
              }
            }}
            placeholder="Untitled account"
            className="min-w-0 flex-1 rounded-md bg-transparent px-1 py-1 text-2xl font-bold tracking-tight text-foreground placeholder:text-muted/60 focus-visible:outline-2 focus-visible:outline-primary"
          />
        </div>
        <InlineLinkChips text={account.name} />
        <EntityTagsBar
          tags={account.tags ?? []}
          onChange={(nextTags) => updateAccount(account.id, { tags: nextTags })}
          trailingFragment={
            nameFocused ? trailingTagFragment(account.name) : null
          }
            onPickTrailingSuggestion={(tag) => {
              const cleaned = account.name.replace(/(^|\s)#[^\s#]*$/u, "$1");
              const existing = account.tags ?? [];
              const merged = existing.includes(tag) ? existing : [...existing, tag];
              updateAccount(account.id, { name: cleaned, tags: merged });
              nameInputRef.current?.focus();
            }}
          />
          {showDescription && (
            <div ref={descWrapRef}>
              <RichDescriptionEditor
                key={`${account.id}-desc`}
                id={descId}
                ariaLabel="Account description"
                value={account.description ?? ""}
                onChange={(next) =>
                  updateAccount(account.id, { description: next })
                }
                onCommit={(next) =>
                  updateAccount(account.id, {
                    description: next.trim() ? next : undefined,
                  })
                }
                placeholder="Add a description…"
                className="min-h-7 w-full rounded-md bg-transparent px-1 py-0.5 text-sm text-muted focus-within:outline-2 focus-within:outline-primary"
              />
            </div>
          )}
        </div>

        <FinanceLedger
        key={account.id}
        transactions={scopedTransactions}
        recurringRules={scopedRules}
        dueOccurrences={scopedDue}
        defaultAccountId={account.id}
        showAccount={showSubtree}
        emptyHint={
          showSubtree
            ? "No transactions in this account or its sub-accounts yet."
            : "Record the first transaction for this account."
        }
        renderAside={
          hasChildren
            ? (_periodTransactions, periodFrom) => (
                <AccountBreakdown
                  title="Sub-accounts"
                  description="Net per sub-account for the selected period, including their own sub-accounts."
                  accounts={children}
                  transactions={
                    periodFrom
                      ? transactions.filter((tx) => tx.occurredAt >= periodFrom)
                      : transactions
                  }
                />
              )
            : undefined
        }
      />
      </div>
    </div>
  );
}
