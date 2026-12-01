"use client";

import { useEffect, useRef } from "react";

/**
 * Synchronizes the browser address bar with the canonical `<name-slug>-<id>` URL
 * via `window.history.replaceState` without triggering route reloads or disrupting focus.
 * - Canonicalizes immediately when opening or switching to an entity (e.g. from a bare-ID link).
 * - Debounces updates by 250ms while the user is actively editing the entity's title/name.
 */
export function useCanonicalUrl(
  entityId: string | null | undefined,
  canonicalHref: string | null | undefined,
  options?: {
    disabled?: boolean;
    preserveOtherSearchParams?: string[];
  }
): void {
  const prevEntityIdRef = useRef<string | null>(null);
  const preserveKeysKey = options?.preserveOtherSearchParams?.join(",") ?? "";

  useEffect(() => {
    if (options?.disabled || !entityId || !canonicalHref) return;

    const apply = () => {
      const targetUrl = new URL(canonicalHref, window.location.origin);
      const currentParams = new URLSearchParams(window.location.search);

      if (preserveKeysKey) {
        for (const key of preserveKeysKey.split(",")) {
          if (!key) continue;
          const existingVal = currentParams.get(key);
          if (existingVal !== null && !targetUrl.searchParams.has(key)) {
            targetUrl.searchParams.set(key, existingVal);
          }
        }
      } else if (!targetUrl.search && window.location.search) {
        targetUrl.search = window.location.search;
      }

      const nextRelative = `${targetUrl.pathname}${targetUrl.search}${window.location.hash}`;
      const currentRelative = `${window.location.pathname}${window.location.search}${window.location.hash}`;
      if (nextRelative === currentRelative) return;

      window.history.replaceState(null, "", nextRelative);
    };

    const isEntitySwitch = prevEntityIdRef.current !== entityId;
    prevEntityIdRef.current = entityId;

    if (isEntitySwitch) {
      apply();
      return;
    }

    const timer = window.setTimeout(apply, 250);
    return () => window.clearTimeout(timer);
  }, [canonicalHref, entityId, options?.disabled, preserveKeysKey]);
}
