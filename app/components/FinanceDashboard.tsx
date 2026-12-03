"use client";

import { useRouter } from "next/navigation";
import { type ChangeEvent, useMemo, useRef, useState } from "react";
import { Icon } from "../assets/icons";
import { parseAccountImport } from "../lib/entity-transfer";
import { buildFinanceAccountHref } from "../lib/entity-urls";
import { useFinance } from "../lib/finance-store";
import { buildAccountTree } from "../lib/finance-utils";
import { AccountBreakdown } from "./finance/AccountBreakdown";
import { FinanceLedger } from "./finance/FinanceLedger";

/** Finance overview: stats across all accounts and the full transaction list. */
export function FinanceDashboard() {
  const router = useRouter();
  const {
    hydrated,
    accounts,
    transactions,
    recurringRules,
    dueOccurrences,
    createAccount,
    importAccount,
  } = useFinance();

  const fileInputRef = useRef<HTMLInputElement>(null);
  const [importError, setImportError] = useState<string | null>(null);

  const roots = useMemo(() => buildAccountTree(accounts).roots, [accounts]);

  const handleCreateAccount = () => {
    const account = createAccount();
    router.push(buildFinanceAccountHref(account));
  };

  const handleImportFile = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = "";
    if (!file) return;
    setImportError(null);
    try {
      const text = await file.text();
      const parsed = parseAccountImport(text);
      if (!parsed.ok) {
        setImportError(parsed.error);
        return;
      }
      const { rootAccount } = importAccount(parsed.bundle);
      if (rootAccount) {
        router.push(buildFinanceAccountHref(rootAccount));
      }
    } catch {
      setImportError("Could not read the selected file.");
    }
  };

  return (
    <div className="mx-auto max-w-6xl space-y-6 px-4 py-6 sm:px-8 lg:px-12">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Finance</h1>
          <p className="mt-1 text-sm text-muted">
            Overall stats and every transaction across your accounts.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <input
            ref={fileInputRef}
            type="file"
            accept=".json,application/json"
            onChange={(e) => void handleImportFile(e)}
            className="sr-only"
          />
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex h-9 items-center gap-1.5 rounded-md border border-border px-3 text-sm font-medium transition-colors hover:bg-secondary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
          >
            <Icon name="upload" className="size-4" />
            Import
          </button>
          <button
            type="button"
            onClick={handleCreateAccount}
            className="inline-flex h-9 items-center gap-1.5 rounded-md border border-border px-3 text-sm font-medium transition-colors hover:bg-secondary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
          >
            <Icon name="wallet" className="size-4" />
            New account
          </button>
        </div>
      </div>

      {importError && (
        <div
          role="alert"
          className="flex items-center justify-between gap-3 rounded-lg border border-danger/40 bg-danger/10 px-3.5 py-2.5 text-xs text-danger"
        >
          <span>{importError}</span>
          <button
            type="button"
            aria-label="Dismiss import error"
            onClick={() => setImportError(null)}
            className="inline-flex size-6 shrink-0 items-center justify-center rounded text-danger hover:bg-danger/15 focus-visible:outline-2 focus-visible:outline-primary"
          >
            <Icon name="x" className="size-3.5" />
          </button>
        </div>
      )}

      {!hydrated ? (
        <p className="text-sm text-muted">Loading…</p>
      ) : (
        <FinanceLedger
          transactions={transactions}
          recurringRules={recurringRules}
          dueOccurrences={dueOccurrences}
          showAccount
          renderAside={(periodTransactions) => (
            <AccountBreakdown
              title="Accounts"
              description="Net per account for the selected period, including sub-accounts."
              accounts={roots}
              transactions={periodTransactions}
            />
          )}
        />
      )}
    </div>
  );
}
