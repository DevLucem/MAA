"use client";

import { useMemo } from "react";
import { useDocs } from "./docs-store";
import { useFinance } from "./finance-store";
import { collectWorkspaceTags } from "./inline-mentions";
import { useTodos } from "./todos-store";

export interface WorkspaceTagEntry {
  tag: string;
  count: number;
}

/** Returns all unique `#tags` used anywhere in the workspace (pages, accounts, transactions, tasks, sections), sorted by frequency. */
export function useWorkspaceTags(): {
  tagEntries: WorkspaceTagEntry[];
  tags: string[];
} {
  const { docs, databases } = useDocs();
  const { accounts, transactions, recurringRules } = useFinance();
  const { projects, sections, tasks, labels } = useTodos();

  return useMemo(() => {
    const base = collectWorkspaceTags({
      docs,
      databases,
      accounts,
      transactions,
      projects,
      sections,
      tasks,
    });
    const counts = new Map<string, number>();
    for (const item of base) {
      counts.set(item.tag, item.count);
    }
    for (const rule of recurringRules) {
      for (const raw of rule.tags) {
        const norm = raw.trim().toLowerCase();
        if (norm) counts.set(norm, (counts.get(norm) ?? 0) + 1);
      }
    }
    for (const lbl of labels) {
      const norm = lbl.name.trim().toLowerCase();
      if (norm && !counts.has(norm)) {
        counts.set(norm, 0);
      }
    }
    const tagEntries = Array.from(counts.entries())
      .map(([tag, count]) => ({ tag, count }))
      .sort((a, b) => b.count - a.count || a.tag.localeCompare(b.tag));
    return {
      tagEntries,
      tags: tagEntries.map((e) => e.tag),
    };
  }, [
    accounts,
    databases,
    docs,
    labels,
    projects,
    recurringRules,
    sections,
    tasks,
    transactions,
  ]);
}
