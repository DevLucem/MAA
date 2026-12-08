import type { InlineDatabase } from "./database-types";
import type { Doc, DocBlock } from "./docs-utils";
import {
  buildDatabaseHref,
  buildDocHref,
  buildFinanceAccountHref,
  buildTodoProjectSlugHref,
  buildTodoTaskHref,
} from "./entity-urls";
import {
  accountDisplayName,
  type FinanceAccount,
  type FinanceTransaction,
  formatMoney,
  transactionNet,
} from "./finance-utils";
import { parseMarkdownLinks, stripMarkdownLinks } from "./inline-links";
import {
  buildTodoInboxHref,
  buildTodoProjectHref,
  getSectionPathLabel,
  projectDisplayName,
  type TodoProject,
  type TodoSection,
  type TodoTask,
} from "./todos-utils";

export type MentionTriggerKind = "#" | "/";

export interface DetectedInlineMentionTrigger {
  trigger: MentionTriggerKind;
  triggerOffset: number;
  query: string;
}

export type InlineRichSegment =
  | { type: "text"; text: string }
  | { type: "link"; label: string; href: string }
  | { type: "tag"; tag: string; raw: string };

export interface WorkspaceSearchResult {
  id: string;
  kind:
    | "page"
    | "heading"
    | "database"
    | "account"
    | "transaction"
    | "project"
    | "section"
    | "task";
  badge: string;
  label: string;
  subtitle?: string;
  snippet?: string;
  href: string;
  icon?: string;
  taskId?: string;
  score: number;
}

export interface WorkspaceSearchCorpus {
  docs: Doc[];
  databases: InlineDatabase[];
  accounts: FinanceAccount[];
  transactions: FinanceTransaction[];
  projects: TodoProject[];
  sections: TodoSection[];
  tasks: TodoTask[];
}

const INLINE_TAG_RE =
  /(^|\s)(#([a-zA-Z0-9][a-zA-Z0-9_-]{0,48}))(?=$|[\s,.;:!?)\]])/g;

const MAX_MENTION_LOOKBACK = 50;

/**
 * Detects an active `#` or `/` inline mention trigger immediately before the caret.
 * Never triggers at the start of a line/block or immediately after sentence-ending punctuation.
 */
export function detectInlineMentionTrigger(
  textBeforeCaret: string
): DetectedInlineMentionTrigger | null {
  if (!textBeforeCaret) return null;

  const minIdx = Math.max(0, textBeforeCaret.length - MAX_MENTION_LOOKBACK);
  let triggerIdx = -1;
  let triggerChar: MentionTriggerKind | null = null;

  for (let i = textBeforeCaret.length - 1; i >= minIdx; i -= 1) {
    const ch = textBeforeCaret[i];
    if (ch === "\n" || ch === "[" || ch === "]" || ch === "(" || ch === ")") {
      return null;
    }
    if (ch === "#" || ch === "/") {
      triggerIdx = i;
      triggerChar = ch;
      break;
    }
  }

  if (triggerIdx === -1 || !triggerChar) return null;

  const before = textBeforeCaret.slice(0, triggerIdx);
  const lineStart = before.lastIndexOf("\n") + 1;
  const lineBefore = before.slice(lineStart);

  // Must not be at the start of a line/input, must follow whitespace, and must not start a sentence.
  if (lineBefore.trim().length === 0) return null;
  if (!/\s$/.test(lineBefore)) return null;
  if (/[.!?]["')\]]*\s+$/.test(lineBefore)) return null;

  const query = textBeforeCaret.slice(triggerIdx + 1);
  if (query.length > 0 && /^\s/.test(query)) return null;
  if (/[#\/]/.test(query)) return null;

  return {
    trigger: triggerChar,
    triggerOffset: triggerIdx,
    query,
  };
}

/** Strips HTML tags and common entities into plain single-space text without requiring DOM APIs. */
export function stripHtmlToText(html: string): string {
  if (!html) return "";
  return html
    .replace(/<br\s*\/?>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/\s+/g, " ")
    .trim();
}

/** Splits text into plain text, safe Markdown links `[label](href)`, and `#tag` tokens. */
export function parseInlineSegments(text: string): InlineRichSegment[] {
  if (!text) return [{ type: "text", text }];

  const linkSegments = parseMarkdownLinks(text);
  const out: InlineRichSegment[] = [];

  for (const seg of linkSegments) {
    if (seg.type === "link") {
      out.push(seg);
      continue;
    }

    const chunk = seg.text;
    if (!chunk.includes("#")) {
      out.push(seg);
      continue;
    }

    let lastIdx = 0;
    INLINE_TAG_RE.lastIndex = 0;
    let match = INLINE_TAG_RE.exec(chunk);
    while (match !== null) {
      const lead = match[1] ?? "";
      const rawTag = match[2];
      const tagName = match[3].toLowerCase();
      const tagStart = match.index + lead.length;
      const tagEnd = tagStart + rawTag.length;

      if (tagStart > lastIdx) {
        out.push({ type: "text", text: chunk.slice(lastIdx, tagStart) });
      }
      out.push({ type: "tag", tag: tagName, raw: rawTag });
      lastIdx = tagEnd;
      match = INLINE_TAG_RE.exec(chunk);
    }

    if (lastIdx === 0) {
      out.push(seg);
    } else if (lastIdx < chunk.length) {
      out.push({ type: "text", text: chunk.slice(lastIdx) });
    }
  }

  return out.length > 0 ? out : [{ type: "text", text }];
}

/** Extracts unique lowercase `#tag` names from plain text, Markdown links, or HTML content. */
export function extractInlineTags(rawOrHtml: string): string[] {
  if (!rawOrHtml || !rawOrHtml.includes("#")) return [];
  const plain = rawOrHtml.includes("<")
    ? stripHtmlToText(rawOrHtml)
    : rawOrHtml;
  const tags = new Set<string>();
  for (const seg of parseInlineSegments(plain)) {
    if (seg.type === "tag") {
      tags.add(seg.tag);
    }
  }
  return Array.from(tags);
}

/** Flattens a DocBlock tree (including columns) into `{ id, type, text }` records. */
export function collectDocBlocksFlat(
  blocks: DocBlock[]
): Array<{ id: string; type: DocBlock["type"]; text: string }> {
  const out: Array<{ id: string; type: DocBlock["type"]; text: string }> = [];
  const walk = (list: DocBlock[]) => {
    for (const block of list) {
      const text = stripHtmlToText(block.content);
      if (text) {
        out.push({ id: block.id, type: block.type, text });
      }
      if (block.columns) {
        for (const col of block.columns) {
          walk(col);
        }
      }
    }
  };
  walk(blocks);
  return out;
}

/** Collects all non-empty heading blocks (`h1`, `h2`, `h3`) from a document block tree. */
export function collectDocHeadings(
  blocks: DocBlock[]
): Array<{ blockId: string; level: 1 | 2 | 3; text: string }> {
  const out: Array<{ blockId: string; level: 1 | 2 | 3; text: string }> = [];
  for (const item of collectDocBlocksFlat(blocks)) {
    if (item.type === "h1" || item.type === "h2" || item.type === "h3") {
      out.push({
        blockId: item.id,
        level: item.type === "h1" ? 1 : item.type === "h2" ? 2 : 3,
        text: item.text,
      });
    }
  }
  return out;
}

/** Flattens a doc's title and block text into a single searchable string. */
export function collectDocPlainText(doc: Doc): string {
  const parts = [doc.title.trim()];
  for (const b of collectDocBlocksFlat(doc.blocks)) {
    parts.push(b.text);
  }
  return parts.filter(Boolean).join(" ").trim();
}

function buildSnippet(text: string, needle: string): string {
  const clean = stripMarkdownLinks(text).trim();
  if (!clean) return "";
  if (clean.length <= 96) return clean;
  const idx = clean.toLowerCase().indexOf(needle.toLowerCase());
  if (idx === -1) return `${clean.slice(0, 93)}…`;
  const start = Math.max(0, idx - 32);
  const end = Math.min(clean.length, idx + needle.length + 48);
  return `${start > 0 ? "…" : ""}${clean.slice(start, end)}${end < clean.length ? "…" : ""}`;
}

/** Aggregates all unique `#tags` (including task labels & finance tags) across the workspace sorted by frequency. */
export function collectWorkspaceTags(
  corpus: WorkspaceSearchCorpus
): Array<{ tag: string; count: number }> {
  const counts = new Map<string, number>();
  const bump = (tag: string) => {
    const norm = tag.trim().toLowerCase();
    if (!norm) return;
    counts.set(norm, (counts.get(norm) ?? 0) + 1);
  };

  for (const doc of corpus.docs) {
    if (doc.trashedAt) continue;
    const seenInDoc = new Set<string>([
      ...(doc.tags ?? []).map((t) => t.trim().toLowerCase()).filter(Boolean),
      ...extractInlineTags(doc.title),
    ]);
    for (const block of collectDocBlocksFlat(doc.blocks)) {
      for (const tag of extractInlineTags(block.text)) {
        seenInDoc.add(tag);
      }
    }
    for (const tag of seenInDoc) bump(tag);
  }

  for (const account of corpus.accounts) {
    if (account.trashedAt) continue;
    const seenInAccount = new Set<string>([
      ...(account.tags ?? []).map((t) => t.trim().toLowerCase()).filter(Boolean),
      ...extractInlineTags(account.name),
    ]);
    for (const tag of seenInAccount) bump(tag);
  }

  for (const project of corpus.projects) {
    if (project.trashedAt) continue;
    const seenInProject = new Set<string>([
      ...(project.tags ?? []).map((t) => t.trim().toLowerCase()).filter(Boolean),
      ...extractInlineTags(project.name),
    ]);
    for (const tag of seenInProject) bump(tag);
  }

  for (const section of corpus.sections) {
    const seenInSection = new Set<string>([
      ...(section.tags ?? []).map((t) => t.trim().toLowerCase()).filter(Boolean),
      ...extractInlineTags(section.name),
    ]);
    for (const tag of seenInSection) bump(tag);
  }

  for (const task of corpus.tasks) {
    const seenInTask = new Set<string>(
      task.labels.map((l) => l.trim().toLowerCase()).filter(Boolean)
    );
    for (const t of extractInlineTags(task.title)) seenInTask.add(t);
    if (task.description) {
      for (const t of extractInlineTags(task.description)) seenInTask.add(t);
    }
    for (const comment of task.comments ?? []) {
      for (const t of extractInlineTags(comment.text)) seenInTask.add(t);
    }
    for (const tag of seenInTask) bump(tag);
  }

  for (const tx of corpus.transactions) {
    const seenInTx = new Set<string>(
      tx.tags.map((t) => t.trim().toLowerCase()).filter(Boolean)
    );
    for (const t of extractInlineTags(tx.name)) seenInTx.add(t);
    if (tx.note) {
      for (const t of extractInlineTags(tx.note)) seenInTx.add(t);
    }
    for (const tag of seenInTx) bump(tag);
  }

  return Array.from(counts.entries())
    .map(([tag, count]) => ({ tag, count }))
    .sort((a, b) => b.count - a.count || a.tag.localeCompare(b.tag));
}

/** Searches across Docs pages/headings/databases, Finance accounts/transactions, Todos projects/sections/tasks, and `#tags`. */
export function searchWorkspaceItems(
  rawQuery: string,
  corpus: WorkspaceSearchCorpus
): WorkspaceSearchResult[] {
  const trimmed = rawQuery.trim();
  const isTagSearch = trimmed.startsWith("#");
  const tagNeedle = isTagSearch ? trimmed.slice(1).trim().toLowerCase() : "";
  const q = trimmed.toLowerCase();

  const docsById = new Map(corpus.docs.map((d) => [d.id, d]));
  const accountsById = new Map(corpus.accounts.map((a) => [a.id, a]));
  const projectsById = new Map(corpus.projects.map((p) => [p.id, p]));

  const results: WorkspaceSearchResult[] = [];

  if (isTagSearch) {
    const formatTagsSnippet = (tags: Iterable<string>): string | undefined => {
      const list = Array.from(tags);
      return list.length > 0 ? list.map((t) => `#${t}`).join(" ") : undefined;
    };

    for (const doc of corpus.docs) {
      if (doc.trashedAt) continue;
      const explicitTags = (doc.tags ?? [])
        .map((t) => t.trim().toLowerCase())
        .filter(Boolean);
      const titleTags = extractInlineTags(doc.title);
      const flatBlocks = collectDocBlocksFlat(doc.blocks);
      const matchedExplicit = explicitTags.some((t) =>
        tagNeedle ? t.startsWith(tagNeedle) : true
      );
      const matchedTitle = titleTags.some((t) =>
        tagNeedle ? t.startsWith(tagNeedle) : true
      );
      const matchedBlock = flatBlocks.find((b) =>
        extractInlineTags(b.text).some((t) =>
          tagNeedle ? t.startsWith(tagNeedle) : true
        )
      );
      if (matchedExplicit || matchedTitle || matchedBlock) {
        const snippet = matchedExplicit
          ? formatTagsSnippet(explicitTags)
          : buildSnippet(matchedBlock?.text ?? doc.title, `#${tagNeedle}`);
        results.push({
          id: `tag-doc:${doc.id}`,
          kind: "page",
          badge: "Page",
          label: stripMarkdownLinks(doc.title).trim() || "Untitled",
          snippet,
          href:
            !matchedExplicit && !matchedTitle && matchedBlock
              ? buildDocHref(doc, matchedBlock.id)
              : buildDocHref(doc),
          icon: doc.icon,
          score: matchedExplicit || matchedTitle ? 10 : 8,
        });
      }
    }

    for (const account of corpus.accounts) {
      if (account.trashedAt) continue;
      const tags = new Set([
        ...(account.tags ?? []).map((t) => t.trim().toLowerCase()).filter(Boolean),
        ...extractInlineTags(account.name),
      ]);
      const matches = Array.from(tags).some((t) =>
        tagNeedle ? t.startsWith(tagNeedle) : true
      );
      if (matches) {
        results.push({
          id: `tag-acc:${account.id}`,
          kind: "account",
          badge: "Account",
          label: accountDisplayName(account),
          snippet: formatTagsSnippet(tags),
          href: buildFinanceAccountHref(account),
          icon: account.icon,
          score: 10,
        });
      }
    }

    for (const project of corpus.projects) {
      if (project.trashedAt) continue;
      const tags = new Set([
        ...(project.tags ?? []).map((t) => t.trim().toLowerCase()).filter(Boolean),
        ...extractInlineTags(project.name),
      ]);
      const matches = Array.from(tags).some((t) =>
        tagNeedle ? t.startsWith(tagNeedle) : true
      );
      if (matches) {
        results.push({
          id: `tag-proj:${project.id}`,
          kind: "project",
          badge: "Project",
          label: projectDisplayName(project),
          snippet: formatTagsSnippet(tags),
          href: buildTodoProjectSlugHref(project),
          icon: project.icon,
          score: 10,
        });
      }
    }

    const sectionsByContainer = new Map<string, TodoSection[]>();
    for (const sec of corpus.sections) {
      const key = sec.projectId ?? "__inbox__";
      const list = sectionsByContainer.get(key) ?? [];
      list.push(sec);
      sectionsByContainer.set(key, list);
    }

    for (const sec of corpus.sections) {
      const project =
        sec.projectId !== null ? projectsById.get(sec.projectId) : undefined;
      if (sec.projectId !== null && (!project || project.trashedAt)) continue;
      const tags = new Set([
        ...(sec.tags ?? []).map((t) => t.trim().toLowerCase()).filter(Boolean),
        ...extractInlineTags(sec.name),
      ]);
      const matches = Array.from(tags).some((t) =>
        tagNeedle ? t.startsWith(tagNeedle) : true
      );
      if (matches) {
        const containerSecs =
          sectionsByContainer.get(sec.projectId ?? "__inbox__") ?? [];
        const pathLabel = getSectionPathLabel(containerSecs, sec.id);
        results.push({
          id: `tag-sec:${sec.id}`,
          kind: "section",
          badge: "Section",
          label: pathLabel || sec.name,
          subtitle: project ? projectDisplayName(project) : "Inbox",
          snippet: formatTagsSnippet(tags),
          href: project
            ? buildTodoProjectHref(project, sec)
            : buildTodoInboxHref(sec),
          icon: project?.icon,
          score: 9,
        });
      }
    }

    for (const task of corpus.tasks) {
      const commentText = (task.comments ?? []).map((c) => c.text).join(" ");
      const tags = new Set([
        ...task.labels.map((l) => l.toLowerCase()),
        ...extractInlineTags(task.title),
        ...extractInlineTags(task.description ?? ""),
        ...extractInlineTags(commentText),
      ]);
      const matches = Array.from(tags).some((t) =>
        tagNeedle ? t.startsWith(tagNeedle) : true
      );
      if (matches) {
        const project = task.projectId
          ? projectsById.get(task.projectId)
          : undefined;
        const section =
          task.sectionId && task.projectId
            ? corpus.sections.find(
                (s) => s.id === task.sectionId && s.projectId === task.projectId
              )
            : undefined;
        results.push({
          id: `tag-task:${task.id}`,
          kind: "task",
          badge: task.completed ? "Done task" : "Task",
          label: stripMarkdownLinks(task.title).trim() || "Untitled task",
          subtitle: project ? projectDisplayName(project) : "Inbox",
          snippet: formatTagsSnippet(tags),
          href: buildTodoTaskHref(task, project, section),
          taskId: task.id,
          score: task.completed ? 4 : 9,
        });
      }
    }

    for (const tx of corpus.transactions) {
      const account = accountsById.get(tx.accountId);
      if (!account || account.trashedAt) continue;
      const tags = new Set([
        ...tx.tags.map((t) => t.toLowerCase()),
        ...extractInlineTags(tx.name),
        ...extractInlineTags(tx.note ?? ""),
      ]);
      const matches = Array.from(tags).some((t) =>
        tagNeedle ? t.startsWith(tagNeedle) : true
      );
      if (matches) {
        results.push({
          id: `tag-tx:${tx.id}`,
          kind: "transaction",
          badge: "Transaction",
          label: stripMarkdownLinks(tx.name).trim() || "Untitled transaction",
          subtitle: `${accountDisplayName(account)} · ${formatMoney(
            transactionNet(tx),
            tx.currency,
            { signed: true }
          )}`,
          snippet: formatTagsSnippet(tags),
          href: buildFinanceAccountHref(account, tx),
          icon: account.icon,
          score: 8,
        });
      }
    }

    return results.sort((a, b) => b.score - a.score).slice(0, 30);
  }

  // Plain-text (or empty recent-overview) search across all workspace entities & sub-entities
  for (const doc of corpus.docs) {
    if (doc.trashedAt) continue;
    const label = stripMarkdownLinks(doc.title).trim() || "Untitled";
    const titleHit = !q || label.toLowerCase().includes(q);
    if (titleHit) {
      results.push({
        id: `page:${doc.id}`,
        kind: "page",
        badge: "Page",
        label,
        href: buildDocHref(doc),
        icon: doc.icon,
        score: label.toLowerCase().startsWith(q) ? 12 : 10,
      });
    } else {
      const flatBlocks = collectDocBlocksFlat(doc.blocks);
      const bodyHit = flatBlocks.find((b) => b.text.toLowerCase().includes(q));
      if (bodyHit) {
        results.push({
          id: `page-body:${doc.id}`,
          kind: "page",
          badge: "Page",
          label,
          snippet: buildSnippet(bodyHit.text, q),
          href: buildDocHref(doc, bodyHit.id),
          icon: doc.icon,
          score: 5,
        });
      }
    }

    if (q) {
      for (const h of collectDocHeadings(doc.blocks)) {
        if (h.text.toLowerCase().includes(q)) {
          results.push({
            id: `heading:${doc.id}:${h.blockId}`,
            kind: "heading",
            badge: `H${h.level}`,
            label: h.text,
            subtitle: label,
            href: buildDocHref(doc, h.blockId),
            icon: doc.icon,
            score: 8,
          });
        }
      }
    }
  }

  for (const db of corpus.databases) {
    if (db.trashedAt) continue;
    const label = db.title.trim() || "Untitled database";
    if (!q || label.toLowerCase().includes(q)) {
      const parentDoc = docsById.get(db.parentDocId);
      results.push({
        id: `db:${db.id}`,
        kind: "database",
        badge: "Database",
        label,
        subtitle: parentDoc ? stripMarkdownLinks(parentDoc.title) || "Untitled" : undefined,
        href: buildDatabaseHref(db),
        icon: db.icon,
        score: label.toLowerCase().startsWith(q) ? 11 : 9,
      });
    }
  }

  for (const account of corpus.accounts) {
    if (account.trashedAt) continue;
    const label = accountDisplayName(account);
    if (!q || label.toLowerCase().includes(q)) {
      results.push({
        id: `acc:${account.id}`,
        kind: "account",
        badge: "Account",
        label,
        href: buildFinanceAccountHref(account),
        icon: account.icon,
        score: label.toLowerCase().startsWith(q) ? 11 : 9,
      });
    }
  }

  for (const project of corpus.projects) {
    if (project.trashedAt) continue;
    const label = projectDisplayName(project);
    if (!q || label.toLowerCase().includes(q)) {
      results.push({
        id: `proj:${project.id}`,
        kind: "project",
        badge: "Project",
        label,
        href: buildTodoProjectSlugHref(project),
        icon: project.icon,
        score: label.toLowerCase().startsWith(q) ? 11 : 9,
      });
    }
  }

  if (q) {
    const sectionsByContainer = new Map<string, TodoSection[]>();
    for (const sec of corpus.sections) {
      const key = sec.projectId ?? "__inbox__";
      const list = sectionsByContainer.get(key) ?? [];
      list.push(sec);
      sectionsByContainer.set(key, list);
    }

    for (const sec of corpus.sections) {
      const project =
        sec.projectId !== null ? projectsById.get(sec.projectId) : undefined;
      if (sec.projectId !== null && (!project || project.trashedAt)) continue;
      const containerSecs =
        sectionsByContainer.get(sec.projectId ?? "__inbox__") ?? [];
      const pathLabel = getSectionPathLabel(containerSecs, sec.id);
      if (
        sec.name.toLowerCase().includes(q) ||
        pathLabel.toLowerCase().includes(q)
      ) {
        results.push({
          id: `sec:${sec.id}`,
          kind: "section",
          badge: "Section",
          label: pathLabel || sec.name,
          subtitle: project ? projectDisplayName(project) : "Inbox",
          href: project
            ? buildTodoProjectHref(project, sec)
            : buildTodoInboxHref(sec),
          icon: project?.icon,
          score: 8,
        });
      }
    }

    for (const task of corpus.tasks) {
      const cleanTitle = stripMarkdownLinks(task.title).trim() || "Untitled task";
      const hay = `${cleanTitle} ${task.description ?? ""}`.toLowerCase();
      if (hay.includes(q)) {
        const project = task.projectId
          ? projectsById.get(task.projectId)
          : undefined;
        const section = task.sectionId
          ? corpus.sections.find(
              (s) => s.id === task.sectionId && s.projectId === task.projectId
            )
          : undefined;
        results.push({
          id: `task:${task.id}`,
          kind: "task",
          badge: task.completed ? "Done task" : "Task",
          label: cleanTitle,
          subtitle: project ? projectDisplayName(project) : "Inbox",
          href: buildTodoTaskHref(task, project, section),
          taskId: task.id,
          score: cleanTitle.toLowerCase().includes(q) ? 9 : 6,
        });
      }
    }

    for (const tx of corpus.transactions) {
      const account = accountsById.get(tx.accountId);
      if (!account || account.trashedAt) continue;
      const cleanName = stripMarkdownLinks(tx.name).trim() || "Untitled transaction";
      const hay = `${cleanName} ${tx.note ?? ""} ${tx.currency}`.toLowerCase();
      if (hay.includes(q)) {
        results.push({
          id: `tx:${tx.id}`,
          kind: "transaction",
          badge: "Transaction",
          label: cleanName,
          subtitle: `${accountDisplayName(account)} · ${formatMoney(
            transactionNet(tx),
            tx.currency,
            { signed: true }
          )}`,
          href: buildFinanceAccountHref(account, tx),
          icon: account.icon,
          score: cleanName.toLowerCase().includes(q) ? 8 : 5,
        });
      }
    }
  }

  return results
    .sort((a, b) => b.score - a.score || a.label.localeCompare(b.label))
    .slice(0, 30);
}
