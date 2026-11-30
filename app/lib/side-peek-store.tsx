"use client";

import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useState,
} from "react";

interface SidePeekState {
  docId: string;
  /** Route the peek was opened from; the peek auto-hides once the user navigates away. */
  pathname: string;
}

interface SidePeekContextValue {
  peek: SidePeekState | null;
  openPeek: (docId: string) => void;
  closePeek: () => void;
}

const SidePeekContext = createContext<SidePeekContextValue | null>(null);

/** Holds the Notion-style side peek target (a doc opened beside the current page). */
export function SidePeekProvider({ children }: { children: React.ReactNode }) {
  const [peek, setPeek] = useState<SidePeekState | null>(null);

  const openPeek = useCallback((docId: string) => {
    setPeek({ docId, pathname: window.location.pathname });
  }, []);

  const closePeek = useCallback(() => setPeek(null), []);

  const value = useMemo(
    () => ({ peek, openPeek, closePeek }),
    [closePeek, openPeek, peek]
  );

  return (
    <SidePeekContext.Provider value={value}>{children}</SidePeekContext.Provider>
  );
}

export function useSidePeek(): SidePeekContextValue {
  const ctx = useContext(SidePeekContext);
  if (!ctx) {
    throw new Error("useSidePeek must be used within SidePeekProvider");
  }
  return ctx;
}
