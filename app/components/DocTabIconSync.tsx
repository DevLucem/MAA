"use client";

import { usePathname } from "next/navigation";
import { useEffect, useMemo } from "react";
import { useDocs } from "../lib/docs-store";
import {
  extractDatabaseIdFromPathname,
  extractDocIdFromPathname,
} from "../lib/entity-urls";
import { buildIconFaviconHref } from "../lib/icon-utils";

const MANAGED_LINK_ATTR = "data-doc-tab-icon";
const ORIG_REL_ATTR = "data-doc-orig-rel";
const PAUSED_REL_VALUE = "doc-paused-icon";

function restoreDefaultFavicons(head: HTMLHeadElement) {
  head.querySelector(`link[${MANAGED_LINK_ATTR}="true"]`)?.remove();
  const pausedLinks = head.querySelectorAll<HTMLLinkElement>(`link[${ORIG_REL_ATTR}]`);
  for (const link of pausedLinks) {
    const origRel = link.getAttribute(ORIG_REL_ATTR);
    if (origRel) {
      link.setAttribute("rel", origRel);
    }
    link.removeAttribute(ORIG_REL_ATTR);
  }
}

/** Syncs the browser tab favicon to the icon of the document or database currently being viewed. */
export function DocTabIconSync() {
  const pathname = usePathname();
  const { docs, getDatabase } = useDocs();

  const activeIcon = useMemo(() => {
    const dbId = extractDatabaseIdFromPathname(pathname);
    if (dbId) {
      return getDatabase(dbId)?.icon;
    }
    const docId = extractDocIdFromPathname(pathname);
    if (docId) {
      return docs.find((d) => d.id === docId)?.icon;
    }
    return undefined;
  }, [docs, getDatabase, pathname]);

  const faviconHref = useMemo(
    () => buildIconFaviconHref(activeIcon),
    [activeIcon]
  );

  useEffect(() => {
    const head = document.head;
    if (!head) return;

    if (!faviconHref) {
      restoreDefaultFavicons(head);
      return;
    }

    const staticIcons = head.querySelectorAll<HTMLLinkElement>(
      `link[rel*="icon"]:not([${MANAGED_LINK_ATTR}])`
    );
    for (const link of staticIcons) {
      if (!link.hasAttribute(ORIG_REL_ATTR)) {
        const currentRel = link.getAttribute("rel");
        if (currentRel && currentRel !== PAUSED_REL_VALUE) {
          link.setAttribute(ORIG_REL_ATTR, currentRel);
        }
      }
      link.setAttribute("rel", PAUSED_REL_VALUE);
    }

    let managed = head.querySelector<HTMLLinkElement>(
      `link[${MANAGED_LINK_ATTR}="true"]`
    );
    if (!managed) {
      managed = document.createElement("link");
      managed.setAttribute(MANAGED_LINK_ATTR, "true");
      managed.setAttribute("rel", "icon");
      head.appendChild(managed);
    }
    if (faviconHref.startsWith("data:image/svg+xml,")) {
      managed.setAttribute("type", "image/svg+xml");
      managed.setAttribute("sizes", "any");
    } else {
      managed.removeAttribute("type");
      managed.removeAttribute("sizes");
    }
    managed.setAttribute("href", faviconHref);
  }, [faviconHref]);

  useEffect(() => {
    return () => {
      if (document.head) {
        restoreDefaultFavicons(document.head);
      }
    };
  }, []);

  return null;
}
