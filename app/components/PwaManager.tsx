"use client";

import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import { Icon } from "../assets/icons";

interface BeforeInstallPromptEvent extends Event {
  readonly platforms: string[];
  readonly userChoice: Promise<{
    outcome: "accepted" | "dismissed";
    platform: string;
  }>;
  prompt: () => Promise<void>;
}

function isRunningStandalone(): boolean {
  if (typeof window === "undefined") return true;
  return (
    window.matchMedia("(display-mode: standalone)").matches ||
    window.matchMedia("(display-mode: window-controls-overlay)").matches ||
    (window.navigator as Navigator & { standalone?: boolean }).standalone ===
      true
  );
}

function subscribeStandalone(onStoreChange: () => void): () => void {
  const standaloneMql = window.matchMedia("(display-mode: standalone)");
  const overlayMql = window.matchMedia(
    "(display-mode: window-controls-overlay)"
  );
  standaloneMql.addEventListener("change", onStoreChange);
  overlayMql.addEventListener("change", onStoreChange);
  window.addEventListener("appinstalled", onStoreChange);
  return () => {
    standaloneMql.removeEventListener("change", onStoreChange);
    overlayMql.removeEventListener("change", onStoreChange);
    window.removeEventListener("appinstalled", onStoreChange);
  };
}

function isIosSafari(): boolean {
  if (typeof window === "undefined") return false;
  const ua = window.navigator.userAgent;
  const isIos =
    /iPad|iPhone|iPod/.test(ua) ||
    (window.navigator.platform === "MacIntel" &&
      window.navigator.maxTouchPoints > 1);
  const isSafari = /Safari/i.test(ua) && !/CriOS|FxiOS|EdgiOS/i.test(ua);
  return isIos && isSafari;
}

function subscribeNever(): () => void {
  return () => {};
}

/** Registers the root service worker for installability and offline fallback support. */
export function PwaRegistrar() {
  useEffect(() => {
    if (
      typeof window === "undefined" ||
      !("serviceWorker" in navigator) ||
      !window.isSecureContext
    ) {
      return;
    }

    let cancelled = false;
    navigator.serviceWorker
      .register("/sw.js", { scope: "/", updateViaCache: "none" })
      .then((registration) => {
        if (cancelled) return;
        registration.update().catch(() => {});
      })
      .catch(() => {
        // Service worker registration can fail in restricted environments; app still works normally.
      });

    return () => {
      cancelled = true;
    };
  }, []);

  return null;
}

/** Sidebar install trigger that surfaces native install prompts or iOS Add-to-Home-Screen guidance. */
export function PwaInstallButton({
  onAction,
}: {
  onAction?: () => void;
}) {
  const [deferredPrompt, setDeferredPrompt] =
    useState<BeforeInstallPromptEvent | null>(null);
  const [installedThisSession, setInstalledThisSession] = useState(false);
  const [showIosHint, setShowIosHint] = useState(false);

  const standalone = useSyncExternalStore(
    subscribeStandalone,
    isRunningStandalone,
    () => true
  );
  const ios = useSyncExternalStore(
    subscribeNever,
    isIosSafari,
    () => false
  );

  useEffect(() => {
    const handleBeforeInstallPrompt = (event: Event) => {
      event.preventDefault();
      setDeferredPrompt(event as BeforeInstallPromptEvent);
    };
    const handleAppInstalled = () => {
      setDeferredPrompt(null);
      setShowIosHint(false);
      setInstalledThisSession(true);
    };

    window.addEventListener("beforeinstallprompt", handleBeforeInstallPrompt);
    window.addEventListener("appinstalled", handleAppInstalled);

    return () => {
      window.removeEventListener(
        "beforeinstallprompt",
        handleBeforeInstallPrompt
      );
      window.removeEventListener("appinstalled", handleAppInstalled);
    };
  }, []);

  const handleInstallClick = useCallback(async () => {
    if (deferredPrompt) {
      await deferredPrompt.prompt();
      const { outcome } = await deferredPrompt.userChoice;
      if (outcome === "accepted") {
        setDeferredPrompt(null);
        onAction?.();
      }
      return;
    }

    if (ios) {
      setShowIosHint((prev) => !prev);
    }
  }, [deferredPrompt, ios, onAction]);

  if (standalone || installedThisSession || (!deferredPrompt && !ios)) {
    return null;
  }

  return (
    <div className="mb-1">
      <button
        type="button"
        onClick={() => void handleInstallClick()}
        className="flex w-full items-center gap-2 rounded-md px-2.5 py-2 text-sm font-medium text-muted transition-colors hover:bg-secondary hover:text-foreground focus-visible:outline-2 focus-visible:outline-primary"
      >
        <Icon name="download" className="size-4 shrink-0" />
        <span>Install App</span>
      </button>

      {showIosHint && ios && (
        <div
          role="note"
          className="mt-1 rounded-md border border-border bg-canvas px-2.5 py-2 text-xs text-muted"
        >
          Tap the Safari <strong className="text-foreground">Share</strong>{" "}
          button, then choose{" "}
          <strong className="text-foreground">Add to Home Screen</strong>.
        </div>
      )}
    </div>
  );
}
