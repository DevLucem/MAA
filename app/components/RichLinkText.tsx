"use client";

import { useRouter } from "next/navigation";
import { Icon } from "../assets/icons";
import {
  extractMarkdownLinks,
  isInternalAppHref,
} from "../lib/inline-links";
import { parseInlineSegments } from "../lib/inline-mentions";
import { openWorkspaceSearch } from "./WorkspaceSearchDialog";

interface RichLinkTextProps {
  text: string;
  /** Optional callback invoked right before navigating an internal link (e.g. to close a modal). */
  onBeforeNavigate?: () => void;
  /** Extra classes applied to rendered link elements. */
  linkClassName?: string;
}

/** Renders plain text containing safe `[label](href)` links and clickable `#tag` chips. */
export function RichLinkText({
  text,
  onBeforeNavigate,
  linkClassName = "",
}: RichLinkTextProps) {
  const router = useRouter();
  const segments = parseInlineSegments(text);

  if (segments.length === 1 && segments[0].type === "text") {
    return <>{text}</>;
  }

  return (
    <>
      {segments.map((seg, index) => {
        if (seg.type === "text") {
          return <span key={index}>{seg.text}</span>;
        }

        if (seg.type === "tag") {
          return (
            <button
              key={`${index}-${seg.tag}`}
              type="button"
              title={`Search ${seg.raw} across workspace`}
              onClick={(event) => {
                event.preventDefault();
                event.stopPropagation();
                onBeforeNavigate?.();
                openWorkspaceSearch(seg.raw);
              }}
              className="pointer-events-auto relative z-10 inline rounded bg-primary/10 px-1 py-0.5 text-[0.92em] font-medium text-primary transition-colors hover:bg-primary/20 focus-visible:outline-2 focus-visible:outline-primary"
            >
              {seg.raw}
            </button>
          );
        }

        const internal = isInternalAppHref(seg.href);
        return (
          <a
            key={`${index}-${seg.href}`}
            href={seg.href}
            target={internal ? undefined : "_blank"}
            rel={internal ? undefined : "noopener noreferrer"}
            onClick={(event) => {
              event.stopPropagation();
              if (internal) {
                event.preventDefault();
                onBeforeNavigate?.();
                router.push(seg.href);
              }
            }}
            className={`pointer-events-auto relative z-10 text-primary underline decoration-primary/50 underline-offset-2 transition-colors hover:decoration-primary focus-visible:outline-2 focus-visible:outline-primary ${linkClassName}`}
          >
            {seg.label}
          </a>
        );
      })}
    </>
  );
}

/** Compact clickable link chips rendered below editable text fields when they contain inline links. */
export function InlineLinkChips({
  text,
  onBeforeNavigate,
}: {
  text: string;
  onBeforeNavigate?: () => void;
}) {
  const router = useRouter();
  const links = extractMarkdownLinks(text);
  if (links.length === 0) return null;

  return (
    <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
      {links.map((link, index) => {
        const internal = isInternalAppHref(link.href);
        return (
          <a
            key={`${index}-${link.href}`}
            href={link.href}
            target={internal ? undefined : "_blank"}
            rel={internal ? undefined : "noopener noreferrer"}
            title={link.href}
            onClick={(event) => {
              event.stopPropagation();
              if (internal) {
                event.preventDefault();
                onBeforeNavigate?.();
                router.push(link.href);
              }
            }}
            className="inline-flex max-w-full items-center gap-1 rounded-md border border-border bg-surface px-2 py-0.5 text-[11px] font-medium text-primary transition-colors hover:border-primary/50 hover:bg-secondary focus-visible:outline-2 focus-visible:outline-primary"
          >
            <Icon name="link" className="size-3 shrink-0" />
            <span className="truncate">{link.label}</span>
            {!internal && (
              <Icon
                name="external-link"
                className="size-2.5 shrink-0 text-muted"
              />
            )}
          </a>
        );
      })}
    </div>
  );
}
