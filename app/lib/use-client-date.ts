"use client";

import { useSyncExternalStore } from "react";
import { formatPlainDate, todayPlainDate } from "./database-types";

const emptySubscribe = () => () => {};
const getServerSnapshot = () => null;
const getClientTodayIso = () => formatPlainDate(todayPlainDate());

function formatCurrentHm(): string {
  const now = new Date();
  return `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`;
}

let cachedNowHm: string | null = null;
const timeListeners = new Set<() => void>();
let timeIntervalId: number | null = null;

function subscribeNowTime(listener: () => void): () => void {
  timeListeners.add(listener);
  if (typeof window !== "undefined" && timeIntervalId === null) {
    cachedNowHm = formatCurrentHm();
    timeIntervalId = window.setInterval(() => {
      const next = formatCurrentHm();
      if (next !== cachedNowHm) {
        cachedNowHm = next;
        for (const fn of timeListeners) fn();
      }
    }, 15000);
  }
  return () => {
    timeListeners.delete(listener);
    if (timeListeners.size === 0 && timeIntervalId !== null) {
      window.clearInterval(timeIntervalId);
      timeIntervalId = null;
    }
  };
}

function getClientNowHm(): string {
  const current = formatCurrentHm();
  if (cachedNowHm !== current) {
    cachedNowHm = current;
  }
  return cachedNowHm;
}

/** Returns today's local YYYY-MM-DD string on the client and null during SSR. */
export function useTodayIsoDate(): string | null {
  return useSyncExternalStore(
    emptySubscribe,
    getClientTodayIso,
    getServerSnapshot
  );
}

/** Returns the current local HH:MM (24h) string on the client (updating live) and null during SSR. */
export function useNowTimeHm(): string | null {
  return useSyncExternalStore(
    subscribeNowTime,
    getClientNowHm,
    getServerSnapshot
  );
}
