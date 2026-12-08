"use client";

import { useEffect, useRef } from "react";
import { useDocs } from "../lib/docs-store";
import { useFinance } from "../lib/finance-store";
import {
  applyMarkdownLinkToRange,
  setNativeInputValue,
} from "../lib/inline-links";
import {
  escapeMarkdownLinkLabel,
  fetchExternalLinkTitle,
  formatFallbackLinkLabel,
  type InternalTitleStores,
  parsePastedStandaloneUrl,
  resolveInternalLinkTitle,
} from "../lib/link-title";
import { useTodos } from "../lib/todos-store";

const EXCLUDED_INPUT_TYPES = new Set([
  "url",
  "search",
  "email",
  "password",
  "number",
  "date",
  "time",
  "datetime-local",
  "color",
  "range",
]);

/**
 * Global paste interceptor for `[data-linkable="markdown"]` inputs and textareas
 * (page titles, account/project/section names, task titles, transaction names, comments, cells).
 * Turns any pasted standalone URL into `[Page Title](url)`, fetching the page title asynchronously.
 */
export function SmartPasteLinkHandler() {
  const { docs, databases } = useDocs();
  const { accounts, transactions } = useFinance();
  const { projects, sections, tasks } = useTodos();

  const storesRef = useRef<InternalTitleStores>({
    docs,
    databases,
    accounts,
    transactions,
    projects,
    sections,
    tasks,
  });

  useEffect(() => {
    storesRef.current = {
      docs,
      databases,
      accounts,
      transactions,
      projects,
      sections,
      tasks,
    };
  }, [accounts, databases, docs, projects, sections, tasks, transactions]);

  useEffect(() => {
    const onPaste = (event: ClipboardEvent) => {
      if (event.defaultPrevented) return;
      const target = event.target;
      if (
        !(
          target instanceof HTMLInputElement ||
          target instanceof HTMLTextAreaElement
        )
      ) {
        return;
      }
      if (target.readOnly || target.disabled) return;
      if (target.dataset.linkable !== "markdown") return;
      if (
        target instanceof HTMLInputElement &&
        EXCLUDED_INPUT_TYPES.has(target.type.toLowerCase())
      ) {
        return;
      }

      const plain = event.clipboardData?.getData("text/plain") ?? "";
      const pasted = parsePastedStandaloneUrl(plain, window.location.origin);
      if (!pasted) return;

      const start = target.selectionStart;
      const end = target.selectionEnd;
      if (start === null || end === null) return;

      event.preventDefault();

      const currentVal = target.value;
      const selected = currentVal.slice(start, end);

      // If text is selected, turn that selection into a link preserving its label.
      if (start !== end && selected.trim().length > 0) {
        const applied = applyMarkdownLinkToRange(
          currentVal,
          start,
          end,
          pasted.href
        );
        setNativeInputValue(target, applied.nextValue);
        target.setSelectionRange(applied.nextEnd, applied.nextEnd);
        return;
      }

      const internalTitle = pasted.isInternal
        ? resolveInternalLinkTitle(pasted.href, storesRef.current)
        : null;
      const initialLabel =
        escapeMarkdownLinkLabel(
          internalTitle || formatFallbackLinkLabel(pasted.href)
        ) || pasted.href;
      const placeholderToken = `[${initialLabel}](${pasted.href})`;

      const nextValue =
        currentVal.slice(0, start) + placeholderToken + currentVal.slice(end);
      const caretAfter = start + placeholderToken.length;
      setNativeInputValue(target, nextValue);
      target.setSelectionRange(caretAfter, caretAfter);

      if (pasted.externalUrl) {
        void fetchExternalLinkTitle(pasted.externalUrl).then((fetchedTitle) => {
          if (!fetchedTitle || !target.isConnected) return;
          const cleanTitle = escapeMarkdownLinkLabel(fetchedTitle);
          if (!cleanTitle || cleanTitle === initialLabel) return;

          const liveVal = target.value;
          const tokenIdx = liveVal.indexOf(placeholderToken);
          if (tokenIdx === -1) return;

          const replacementToken = `[${cleanTitle}](${pasted.href})`;
          const updatedVal =
            liveVal.slice(0, tokenIdx) +
            replacementToken +
            liveVal.slice(tokenIdx + placeholderToken.length);

          const isFocused = document.activeElement === target;
          const prevStart = target.selectionStart;
          const prevEnd = target.selectionEnd;
          const delta = replacementToken.length - placeholderToken.length;
          const tokenEnd = tokenIdx + placeholderToken.length;

          setNativeInputValue(target, updatedVal);

          if (isFocused && prevStart !== null && prevEnd !== null) {
            const adjStart =
              prevStart >= tokenEnd
                ? prevStart + delta
                : prevStart > tokenIdx
                  ? tokenIdx + replacementToken.length
                  : prevStart;
            const adjEnd =
              prevEnd >= tokenEnd
                ? prevEnd + delta
                : prevEnd > tokenIdx
                  ? tokenIdx + replacementToken.length
                  : prevEnd;
            target.setSelectionRange(adjStart, adjEnd);
          }
        });
      }
    };

    document.addEventListener("paste", onPaste);
    return () => document.removeEventListener("paste", onPaste);
  }, []);

  return null;
}
