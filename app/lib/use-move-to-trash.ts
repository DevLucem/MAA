"use client";

import { useRouter } from "next/navigation";
import { useCallback } from "react";
import { useDocs } from "./docs-store";
import {
  extractDatabaseIdFromPathname,
  extractDocIdFromPathname,
  isSameLogicalPathname,
} from "./entity-urls";
import { useSidePeek } from "./side-peek-store";
import { useUiPrefs } from "./ui-prefs";

/**
 * Returns a handler that moves a doc to Trash, closes a side peek showing it,
 * and — when the page in view was trashed — returns to the previously visited page.
 */
export function useMoveToTrash() {
  const router = useRouter();
  const { docs, databases, deleteDoc } = useDocs();
  const { peek, closePeek } = useSidePeek();
  const { recentRoutes } = useUiPrefs();

  return useCallback(
    (docId: string) => {
      const { trashedDocIds, trashedDbIds } = deleteDoc(docId);
      const trashedDocs = new Set(trashedDocIds);
      const trashedDbs = new Set(trashedDbIds);

      if (peek && trashedDocs.has(peek.docId)) {
        closePeek();
      }

      const isRouteAlive = (route: string) => {
        const routeDocId = extractDocIdFromPathname(route);
        if (routeDocId) {
          return (
            !trashedDocs.has(routeDocId) &&
            docs.some((d) => d.id === routeDocId)
          );
        }
        const routeDbId = extractDatabaseIdFromPathname(route);
        if (routeDbId) {
          return (
            !trashedDbs.has(routeDbId) &&
            databases.some((db) => db.id === routeDbId)
          );
        }
        return true;
      };

      const current = window.location.pathname;
      if (isRouteAlive(current)) return;

      const previous = (recentRoutes ?? []).find(
        (route) => !isSameLogicalPathname(route, current) && isRouteAlive(route)
      );
      router.replace(previous ?? "/docs");
    },
    [closePeek, databases, deleteDoc, docs, peek, recentRoutes, router]
  );
}
