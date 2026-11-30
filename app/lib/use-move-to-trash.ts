"use client";

import { useRouter } from "next/navigation";
import { useCallback } from "react";
import { useDocs } from "./docs-store";
import { useSidePeek } from "./side-peek-store";
import { useUiPrefs } from "./ui-prefs";

const DOC_ROUTE = /^\/docs\/(?!db\/)([^/]+)\/?$/;
const DB_ROUTE = /^\/docs\/db\/([^/]+)\/?$/;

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
        const docMatch = DOC_ROUTE.exec(route);
        if (docMatch) {
          const id = decodeURIComponent(docMatch[1]);
          return !trashedDocs.has(id) && docs.some((d) => d.id === id);
        }
        const dbMatch = DB_ROUTE.exec(route);
        if (dbMatch) {
          const id = decodeURIComponent(dbMatch[1]);
          return !trashedDbs.has(id) && databases.some((db) => db.id === id);
        }
        return true;
      };

      const current = window.location.pathname;
      if (isRouteAlive(current)) return;

      const previous = (recentRoutes ?? []).find(
        (route) => route !== current && isRouteAlive(route)
      );
      router.replace(previous ?? "/docs");
    },
    [closePeek, databases, deleteDoc, docs, peek, recentRoutes, router]
  );
}
