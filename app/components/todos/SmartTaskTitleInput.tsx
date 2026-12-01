"use client";

import {
  type ChangeEvent,
  type KeyboardEvent,
  type Ref,
  useEffect,
  useMemo,
  useRef,
} from "react";
import type { ParsedQuickTodoToken } from "../../lib/todos-utils";

export interface SmartTaskTitleInputProps {
  id?: string;
  inputRef?: Ref<HTMLTextAreaElement>;
  value: string;
  tokens: ReadonlyArray<ParsedQuickTodoToken>;
  placeholder?: string;
  autoFocus?: boolean;
  className?: string;
  textareaClassName?: string;
  taskProjectId?: string | null;
  canMoveProject?: boolean;
  onMentionMove?: (move: {
    projectId?: string | null;
    sectionId?: string | null;
  }) => void;
  onChange: (nextValue: string) => void;
  onDismissToken: (token: ParsedQuickTodoToken) => void;
  onSubmit?: () => void;
  onEscape?: () => void;
  onBlur?: () => void;
}

/**
 * Single-task-title auto-wrapping input with Todoist-style mirrored token background highlights.
 * Pressing Backspace at the end of or inside a highlighted token dismisses smart parsing on that span.
 */
export function SmartTaskTitleInput({
  id,
  inputRef,
  value,
  tokens,
  placeholder,
  autoFocus = false,
  className = "p-0 text-sm leading-6 font-medium",
  textareaClassName = "text-foreground placeholder:text-muted/70",
  taskProjectId = null,
  canMoveProject = true,
  onMentionMove,
  onChange,
  onDismissToken,
  onSubmit,
  onEscape,
  onBlur,
}: SmartTaskTitleInputProps) {
  const wrapperRef = useRef<HTMLDivElement>(null);
  const onMentionMoveRef = useRef(onMentionMove);

  useEffect(() => {
    onMentionMoveRef.current = onMentionMove;
  }, [onMentionMove]);

  useEffect(() => {
    const el = wrapperRef.current;
    if (!el) return;
    const handleMentionMove = (event: Event) => {
      const detail = (
        event as CustomEvent<{
          projectId?: string | null;
          sectionId?: string | null;
        }>
      ).detail;
      if (detail && typeof detail === "object") {
        onMentionMoveRef.current?.(detail);
      }
    };
    el.addEventListener("maa-task-mention-move", handleMentionMove);
    return () => {
      el.removeEventListener("maa-task-mention-move", handleMentionMove);
    };
  }, []);
  const segments = useMemo(() => {
    const out: Array<{ key: string; text: string; highlighted: boolean }> = [];
    if (!value) return out;
    let cursor = 0;
    for (const token of tokens) {
      const start = Math.max(cursor, Math.min(value.length, token.start));
      const end = Math.max(start, Math.min(value.length, token.end));
      if (start > cursor) {
        out.push({
          key: `p-${cursor}-${start}`,
          text: value.slice(cursor, start),
          highlighted: false,
        });
      }
      if (end > start) {
        out.push({
          key: `t-${token.kind}-${start}-${end}`,
          text: value.slice(start, end),
          highlighted: true,
        });
      }
      cursor = end;
    }
    if (cursor < value.length) {
      out.push({
        key: `p-${cursor}-${value.length}`,
        text: value.slice(cursor),
        highlighted: false,
      });
    }
    return out;
  }, [tokens, value]);

  const handleChange = (event: ChangeEvent<HTMLTextAreaElement>) => {
    const next = event.target.value.replace(/\r?\n/g, " ");
    onChange(next);
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (
      event.key === "Backspace" &&
      !event.metaKey &&
      !event.ctrlKey &&
      !event.altKey &&
      !event.nativeEvent.isComposing
    ) {
      const start = event.currentTarget.selectionStart;
      const end = event.currentTarget.selectionEnd;
      if (start !== null && start === end) {
        const hit = tokens.find(
          (token) => start > token.start && start <= token.end
        );
        if (hit) {
          event.preventDefault();
          onDismissToken(hit);
          return;
        }
      }
    }

    if (
      event.key === "Enter" &&
      !event.shiftKey &&
      !event.nativeEvent.isComposing
    ) {
      event.preventDefault();
      onSubmit?.();
      return;
    }

    if (event.key === "Escape" && onEscape) {
      event.preventDefault();
      event.stopPropagation();
      onEscape();
    }
  };

  return (
    <div ref={wrapperRef} className="grid w-full">
      <div
        aria-hidden="true"
        className={`pointer-events-none col-start-1 row-start-1 m-0 min-w-0 select-none whitespace-pre-wrap break-words border-0 [word-spacing:0.08em] text-transparent ${className}`}
      >
        {segments.map((seg) =>
          seg.highlighted ? (
            <mark key={seg.key} className="smart-token-highlight">
              {seg.text}
            </mark>
          ) : (
            <span key={seg.key}>{seg.text}</span>
          )
        )}
        {"\u200B"}
      </div>

      <textarea
        ref={inputRef}
        id={id}
        rows={1}
        data-linkable="markdown"
        data-task-title="true"
        data-task-can-move={canMoveProject ? "true" : "false"}
        data-task-project-id={taskProjectId ?? ""}
        autoFocus={autoFocus}
        autoComplete="off"
        value={value}
        placeholder={placeholder}
        onChange={handleChange}
        onKeyDown={handleKeyDown}
        onBlur={onBlur}
        className={`col-start-1 row-start-1 m-0 w-full min-w-0 resize-none overflow-hidden whitespace-pre-wrap break-words border-0 bg-transparent [word-spacing:0.08em] caret-foreground focus:outline-none ${className} ${textareaClassName}`}
      />
    </div>
  );
}
