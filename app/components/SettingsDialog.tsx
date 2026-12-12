"use client";

import { useEffect, useId, useRef, useState } from "react";
import { Icon } from "../assets/icons";
import {
  ACCENT_PRESETS,
  ACCENT_STORAGE_KEY,
  applyAccentColor,
  isValidHexColor,
  readStoredAccent,
  saveAndApplyAccent,
} from "../lib/accent-theme";
import { type SettingsSectionId, useAgent } from "../lib/agent-store";
import { useDocs } from "../lib/docs-store";
import type { ThemePreference } from "../lib/docs-transfer";
import { useFinance } from "../lib/finance-store";
import { playSound } from "../lib/sound-effects";
import { useTodos } from "../lib/todos-store";
import {
  type SidebarMenuId,
  type SoundStyle,
  updateUiPrefs,
  useUiPrefs,
} from "../lib/ui-prefs";
import { useWorkspaceServer } from "../lib/workspace-server-store";
import { AgentSettingsPanel } from "./AgentSettingsPanel";
import { BackupsSettingsPanel } from "./BackupsSettingsPanel";
import { openKeyboardShortcutsDialog } from "./KeyboardShortcutsManager";
import { SecuritySettingsPanel } from "./SecuritySettingsPanel";
import { TrashSettingsPanel } from "./TrashSettingsPanel";

const SETTINGS_SECTIONS: ReadonlyArray<{
  id: SettingsSectionId;
  label: string;
  icon: "bot" | "clock" | "sun" | "lock" | "trash";
}> = [
  { id: "agent", label: "Agent", icon: "bot" },
  { id: "backups", label: "Backups", icon: "clock" },
  { id: "personalisation", label: "Personalisation", icon: "sun" },
  { id: "security", label: "Security", icon: "lock" },
  { id: "trash", label: "Trash", icon: "trash" },
] as const;

type ThemeMode = ThemePreference;

function applyColorSchemeMeta(mode: ThemeMode) {
  if (typeof document === "undefined") return;
  if (mode === "light" || mode === "dark") {
    document.documentElement.dataset.theme = mode;
  } else {
    delete document.documentElement.dataset.theme;
  }

  const targetContent = mode === "system" ? "light dark" : mode;
  const metas = document.querySelectorAll<HTMLMetaElement>(
    'meta[name="color-scheme"]'
  );
  if (metas.length === 0) {
    const meta = document.createElement("meta");
    meta.name = "color-scheme";
    meta.content = targetContent;
    document.head.appendChild(meta);
    return;
  }
  metas.forEach((meta) => {
    if (meta.content !== targetContent) {
      meta.content = targetContent;
    }
  });
}

/** Extensible workspace Settings modal using native <dialog> with Agent, Backups, Personalisation, and Trash sections. */
export function SettingsDialog({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  const titleId = useId();
  const baseId = useId();
  const customColorId = useId();
  const {
    settingsSection: activeSection,
    setSettingsSection: setActiveSection,
  } = useAgent();
  const { trashedDocs, trashedDatabases } = useDocs();
  const { trashedAccounts } = useFinance();
  const { trashedProjects } = useTodos();
  const uiPrefs = useUiPrefs();
  const hiddenMenus = uiPrefs.hiddenSidebarMenus ?? [];
  const soundEnabled = uiPrefs.soundEnabled ?? true;
  const soundVolume = uiPrefs.soundVolume ?? 0.45;
  const soundStyle: SoundStyle = uiPrefs.soundStyle ?? "tactile";
  const {
    saveStatus,
    saveError,
    loadError,
    lastSavedAt,
    reloadFromServer,
  } = useWorkspaceServer();

  const trashCount =
    trashedDocs.length +
    trashedDatabases.length +
    trashedAccounts.length +
    trashedProjects.length;

  const dialogRef = useRef<HTMLDialogElement>(null);

  const [themeMode, setThemeMode] = useState<ThemeMode>("system");
  const [systemIsDark, setSystemIsDark] = useState(false);
  const [accentColor, setAccentColor] = useState<string>("blue");
  const [customHexInput, setCustomHexInput] = useState<string>("#2563eb");
  const [feedback, setFeedback] = useState<string | null>(null);

  useEffect(() => {
    const readStoredTheme = (): ThemeMode => {
      try {
        const stored = localStorage.getItem("color-scheme");
        if (stored === "light" || stored === "dark") return stored;
      } catch {
        // Ignore storage errors
      }
      return "system";
    };

    const initial = readStoredTheme();
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setThemeMode(initial);
    applyColorSchemeMeta(initial);

    const initialAccent = readStoredAccent();
    setAccentColor(initialAccent);
    applyAccentColor(initialAccent);
    if (isValidHexColor(initialAccent)) {
      setCustomHexInput(initialAccent);
    }

    const mediaQuery = window.matchMedia("(prefers-color-scheme: dark)");
    setSystemIsDark(mediaQuery.matches);

    const handleMediaChange = (event: MediaQueryListEvent) => {
      setSystemIsDark(event.matches);
    };

    const handleStorage = (event: StorageEvent) => {
      if (event.key === "color-scheme" || event.key === null) {
        const next = readStoredTheme();
        setThemeMode(next);
        applyColorSchemeMeta(next);
      }
      if (event.key === ACCENT_STORAGE_KEY || event.key === null) {
        const nextAccent = readStoredAccent();
        setAccentColor(nextAccent);
        applyAccentColor(nextAccent);
        if (isValidHexColor(nextAccent)) {
          setCustomHexInput(nextAccent);
        }
      }
    };

    mediaQuery.addEventListener("change", handleMediaChange);
    window.addEventListener("storage", handleStorage);

    // Keep <meta name="color-scheme"> in sync when Next.js reconciles <head> on route transitions.
    const headObserver = new MutationObserver(() => {
      applyColorSchemeMeta(readStoredTheme());
    });
    headObserver.observe(document.head, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ["content"],
    });

    return () => {
      mediaQuery.removeEventListener("change", handleMediaChange);
      window.removeEventListener("storage", handleStorage);
      headObserver.disconnect();
    };
  }, []);

  const handleSelectTheme = (next: ThemeMode) => {
    setThemeMode(next);
    applyColorSchemeMeta(next);
    try {
      if (next === "system") {
        localStorage.removeItem("color-scheme");
      } else {
        localStorage.setItem("color-scheme", next);
      }
    } catch {
      // Ignore storage restriction errors
    }
  };

  const handleToggleSidebarMenu = (menuId: SidebarMenuId) => {
    updateUiPrefs((prev) => {
      const current = new Set(prev.hiddenSidebarMenus ?? []);
      if (current.has(menuId)) current.delete(menuId);
      else current.add(menuId);
      return {
        ...prev,
        hiddenSidebarMenus: Array.from(current),
      };
    });
  };

  const handleSelectAccent = (next: string) => {
    setAccentColor(next);
    saveAndApplyAccent(next);
    if (isValidHexColor(next)) {
      setCustomHexInput(next.toLowerCase());
    }
  };

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (open && !dialog.open) {
      dialog.showModal();
    } else if (!open && dialog.open) {
      dialog.close();
    }
  }, [open]);

  // Progressive enhancement fallback for browsers without native dialog `closedby="any"` (Safari).
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if ("closedBy" in HTMLDialogElement.prototype) return;

    const isOutside = (event: PointerEvent) => {
      const rect = dialog.getBoundingClientRect();
      return (
        event.clientX < rect.left ||
        event.clientX > rect.right ||
        event.clientY < rect.top ||
        event.clientY > rect.bottom
      );
    };

    let pressedOutside = false;
    const handlePointerDown = (event: PointerEvent) => {
      pressedOutside = isOutside(event);
    };
    const handlePointerUp = (event: PointerEvent) => {
      if (pressedOutside && isOutside(event)) {
        dialog.close();
      }
      pressedOutside = false;
    };

    dialog.addEventListener("pointerdown", handlePointerDown);
    dialog.addEventListener("pointerup", handlePointerUp);
    return () => {
      dialog.removeEventListener("pointerdown", handlePointerDown);
      dialog.removeEventListener("pointerup", handlePointerUp);
    };
  }, []);

  const handleNativeClose = () => {
    if (dialogRef.current) {
      dialogRef.current.returnValue = "";
    }
    setFeedback(null);
    onClose();
  };

  const currentSectionMeta =
    SETTINGS_SECTIONS.find((section) => section.id === activeSection) ??
    SETTINGS_SECTIONS[0];

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      {...({ closedby: "any" } as Record<string, string>)}
      onClose={handleNativeClose}
      className="settings-dialog m-auto w-[min(92vw,46rem)] max-h-[min(86dvh,40rem)] overflow-hidden rounded-xl border border-border bg-surface p-0 text-foreground shadow-2xl"
    >
      <div className="flex h-[min(82dvh,36rem)] flex-col sm:flex-row">
        {/* Left Navigation Column */}
        <div className="flex w-full shrink-0 flex-col justify-between border-b border-border bg-canvas/40 p-3 sm:w-52 sm:border-e sm:border-b-0">
          <div>
            <p className="px-2 pb-1.5 text-[11px] font-semibold tracking-wider text-muted uppercase">
              Settings
            </p>
            <div
              role="tablist"
              aria-label="Settings sections"
              className="space-y-0.5"
            >
              {SETTINGS_SECTIONS.map((section) => {
                const isActive = section.id === activeSection;
                return (
                  <button
                    key={section.id}
                    id={`${baseId}-tab-${section.id}`}
                    type="button"
                    role="tab"
                    aria-selected={isActive}
                    aria-controls={`${baseId}-panel-${section.id}`}
                    onClick={() => {
                      setActiveSection(section.id);
                      setFeedback(null);
                    }}
                    className={`flex w-full items-center justify-between gap-2 rounded-md px-2.5 py-2 text-start text-sm transition-colors focus-visible:outline-2 focus-visible:outline-primary ${
                      isActive
                        ? "bg-secondary font-medium text-foreground"
                        : "text-muted hover:bg-secondary/70 hover:text-foreground"
                    }`}
                  >
                    <span className="flex min-w-0 items-center gap-2">
                      <Icon name={section.icon} className="size-4 shrink-0" />
                      <span className="truncate">{section.label}</span>
                    </span>
                    {section.id === "trash" && trashCount > 0 && (
                      <span className="inline-flex min-w-5 shrink-0 items-center justify-center rounded-full bg-canvas px-1.5 py-0.5 text-[10px] font-semibold text-muted">
                        {trashCount}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="space-y-2.5 pt-3">
            <div
              role="group"
              aria-label="Theme preference"
              className="grid grid-cols-3 gap-1 rounded-lg border border-border bg-surface/80 p-1"
            >
              {(
                [
                  {
                    id: "light" as const,
                    label: "Light theme",
                    title: "Light",
                    icon: "sun" as const,
                  },
                  {
                    id: "system" as const,
                    label: `System theme (Currently ${systemIsDark ? "dark" : "light"})`,
                    title: `System (Currently ${systemIsDark ? "dark" : "light"})`,
                    icon: "monitor" as const,
                  },
                  {
                    id: "dark" as const,
                    label: "Dark theme",
                    title: "Dark",
                    icon: "moon" as const,
                  },
                ] as const
              ).map((option) => {
                const isSelected = themeMode === option.id;
                return (
                  <button
                    key={option.id}
                    type="button"
                    aria-label={option.label}
                    aria-pressed={isSelected}
                    title={option.title}
                    onClick={() => handleSelectTheme(option.id)}
                    className={`inline-flex h-7 items-center justify-center rounded-md transition-colors focus-visible:outline-2 focus-visible:outline-primary ${
                      isSelected
                        ? "bg-secondary text-foreground shadow-2xs"
                        : "text-muted hover:bg-secondary/60 hover:text-foreground"
                    }`}
                  >
                    <Icon name={option.icon} className="size-3.5" />
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* Right Content Pane */}
        <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
          <div className="flex shrink-0 items-center justify-between border-b border-border px-5 py-3.5">
            <h2 id={titleId} className="text-base font-semibold text-foreground">
              {currentSectionMeta.label}
            </h2>
            <button
              type="button"
              aria-label="Close settings"
              onClick={() => dialogRef.current?.close()}
              className="inline-flex size-8 items-center justify-center rounded-md text-muted transition-colors hover:bg-secondary hover:text-foreground focus-visible:outline-2 focus-visible:outline-primary"
            >
              <Icon name="x" className="size-4" />
            </button>
          </div>

          <div
            role="tabpanel"
            id={`${baseId}-panel-${activeSection}`}
            aria-labelledby={`${baseId}-tab-${activeSection}`}
            className="scroll-region flex-1 space-y-5 p-5"
          >
            {feedback && (
              <div
                role="status"
                aria-live="polite"
                className="rounded-lg border border-primary/30 bg-primary/10 px-3.5 py-2.5 text-xs text-foreground"
              >
                {feedback}
              </div>
            )}

            {activeSection === "agent" ? (
              <AgentSettingsPanel onFeedback={(msg) => setFeedback(msg)} />
            ) : activeSection === "backups" ? (
              <>
                {/* Server Storage Section */}
                <section className="space-y-3 rounded-lg border border-border bg-canvas/50 p-4">
                  <div>
                    <h3 className="text-sm font-semibold text-foreground">
                      Server storage (data/store.json)
                    </h3>
                    <p className="mt-1 text-xs leading-relaxed text-muted">
                      Docs, databases, finance records, tasks, and agent
                      configuration auto-save to the server with live cross-tab
                      sync.
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <p className="text-xs font-medium text-foreground">
                      {saveStatus === "saving"
                        ? "Saving…"
                        : saveStatus === "conflict"
                          ? `Conflict: ${saveError || "Newer changes on server"}`
                          : saveStatus === "error" || loadError
                            ? `Sync error: ${saveError || loadError}`
                            : lastSavedAt
                              ? `Saved · ${new Date(lastSavedAt).toLocaleTimeString()}`
                              : "Saved"}
                    </p>
                    <button
                      type="button"
                      onClick={() => {
                        void reloadFromServer().then((ok) => {
                          if (ok) {
                            setFeedback(
                              "Reloaded workspace state from server."
                            );
                          }
                        });
                      }}
                      className="inline-flex shrink-0 items-center gap-1.5 rounded-md border border-border bg-surface px-3 py-1.5 text-xs font-medium text-foreground transition-colors hover:bg-secondary focus-visible:outline-2 focus-visible:outline-primary"
                    >
                      Reload from server
                    </button>
                  </div>
                </section>

                {/* Rolling Server Backups Section */}
                <BackupsSettingsPanel
                  active={open && activeSection === "backups"}
                  onFeedback={(msg) => setFeedback(msg)}
                />
              </>
            ) : activeSection === "personalisation" ? (
              <>
                {/* Appearance / Theme Section */}
                <section className="space-y-3 rounded-lg border border-border bg-canvas/50 p-4">
                  <div className="space-y-1">
                    <h3 className="text-sm font-semibold text-foreground">
                      Appearance
                    </h3>
                    <p className="text-xs text-muted">
                      Choose how MAA looks on this device. You can also cycle
                      themes anytime with{" "}
                      <kbd className="rounded border border-border bg-surface px-1 py-0.5 font-mono text-[10px] text-foreground">
                        ⌘⇧L
                      </kbd>
                      .
                    </p>
                  </div>

                  <div
                    role="group"
                    aria-label="Theme preference"
                    className="grid grid-cols-3 gap-2"
                  >
                    {(
                      [
                        {
                          id: "light" as const,
                          label: "Light",
                          detail: "Bright canvas",
                          icon: "sun" as const,
                        },
                        {
                          id: "system" as const,
                          label: "System",
                          detail: systemIsDark
                            ? "Currently dark"
                            : "Currently light",
                          icon: "monitor" as const,
                        },
                        {
                          id: "dark" as const,
                          label: "Dark",
                          detail: "Low-light canvas",
                          icon: "moon" as const,
                        },
                      ] as const
                    ).map((option) => {
                      const isSelected = themeMode === option.id;
                      return (
                        <button
                          key={option.id}
                          type="button"
                          aria-pressed={isSelected}
                          onClick={() => handleSelectTheme(option.id)}
                          className={`flex flex-col items-start gap-1.5 rounded-lg border p-3 text-start transition-colors focus-visible:outline-2 focus-visible:outline-primary ${
                            isSelected
                              ? "border-primary bg-primary/10 text-foreground"
                              : "border-border bg-surface/60 text-muted hover:bg-secondary/60 hover:text-foreground"
                          }`}
                        >
                          <Icon name={option.icon} className="size-4" />
                          <span className="text-xs font-medium text-foreground">
                            {option.label}
                          </span>
                          <span className="text-[11px] text-muted">
                            {option.detail}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </section>

                {/* Accent Color / Theme Picker Section */}
                <section className="space-y-3 rounded-lg border border-border bg-canvas/50 p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="space-y-0.5">
                      <h3 className="text-sm font-semibold text-foreground">
                        Accent color
                      </h3>
                      <p className="text-xs text-muted">
                        Personalize buttons, focus rings, and highlights across
                        light and dark modes.
                      </p>
                    </div>
                    {accentColor !== "blue" && (
                      <button
                        type="button"
                        onClick={() => handleSelectAccent("blue")}
                        className="rounded-md border border-border bg-surface px-2 py-1 text-xs font-medium text-muted transition-colors hover:bg-secondary hover:text-foreground focus-visible:outline-2 focus-visible:outline-primary"
                      >
                        Reset
                      </button>
                    )}
                  </div>

                  <div
                    role="group"
                    aria-label="Accent color presets"
                    className="grid grid-cols-2 gap-1.5 sm:grid-cols-4"
                  >
                    {ACCENT_PRESETS.map((preset) => {
                      const isSelected = accentColor === preset.id;
                      const swatchColor =
                        themeMode === "dark" ||
                        (themeMode === "system" && systemIsDark)
                          ? preset.dark
                          : preset.light;
                      return (
                        <button
                          key={preset.id}
                          type="button"
                          aria-pressed={isSelected}
                          onClick={() => handleSelectAccent(preset.id)}
                          className={`flex items-center gap-2 rounded-md border px-2.5 py-2 text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-primary ${
                            isSelected
                              ? "border-primary bg-primary/10 text-foreground"
                              : "border-border bg-surface/60 text-muted hover:bg-secondary/60 hover:text-foreground"
                          }`}
                        >
                          <span
                            aria-hidden="true"
                            className="size-3.5 shrink-0 rounded-full ring-1 ring-black/15"
                            style={{ backgroundColor: swatchColor }}
                          />
                          <span className="truncate">{preset.label}</span>
                        </button>
                      );
                    })}
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-border bg-surface/60 px-3 py-2">
                    <label
                      htmlFor={customColorId}
                      className="text-xs font-medium text-foreground"
                    >
                      Custom color
                    </label>
                    <div className="flex items-center gap-2">
                      <input
                        id={customColorId}
                        type="color"
                        value={
                          isValidHexColor(customHexInput)
                            ? customHexInput
                            : "#2563eb"
                        }
                        onChange={(e) =>
                          handleSelectAccent(e.currentTarget.value)
                        }
                        aria-label="Pick custom accent color"
                        className="h-7 w-9 cursor-pointer rounded border border-border bg-canvas p-0.5"
                      />
                      <input
                        type="text"
                        value={customHexInput}
                        maxLength={7}
                        spellCheck={false}
                        aria-label="Custom accent hex code"
                        placeholder="#2563eb"
                        onChange={(e) => {
                          const val = e.currentTarget.value;
                          setCustomHexInput(val);
                          if (isValidHexColor(val)) {
                            handleSelectAccent(val);
                          }
                        }}
                        className="h-7 w-22 rounded-md border border-border bg-canvas px-2 font-mono text-xs text-foreground focus-visible:outline-2 focus-visible:outline-primary"
                      />
                    </div>
                  </div>
                </section>

                {/* Menus Visibility Section */}
                <section className="space-y-3 rounded-lg border border-border bg-canvas/50 p-4">
                  <div className="space-y-0.5">
                    <h3 className="text-sm font-semibold text-foreground">
                      Menus
                    </h3>
                    <p className="text-xs text-muted">
                      Show or hide sections in the left sidebar. Hiding a menu
                      does not delete any content.
                    </p>
                  </div>

                  <div className="divide-y divide-border rounded-md border border-border bg-surface/60">
                    {(
                      [
                        {
                          id: "docs" as const,
                          label: "Docs",
                          description: "Documents and inline databases",
                          icon: "document" as const,
                        },
                        {
                          id: "finance" as const,
                          label: "Finance",
                          description: "Accounts, transactions, and recurring rules",
                          icon: "wallet" as const,
                        },
                        {
                          id: "todos" as const,
                          label: "Todos",
                          description: "Inbox, projects, tasks, and slots",
                          icon: "check-circle" as const,
                        },
                        {
                          id: "assets" as const,
                          label: "Assets",
                          description: "Asset projects, items, custom data, and acquisitions",
                          icon: "database" as const,
                        },
                      ] as const
                    ).map((menu) => {
                      const isVisible = !hiddenMenus.includes(menu.id);
                      return (
                        <div
                          key={menu.id}
                          className="flex items-center justify-between gap-3 px-3 py-2.5"
                        >
                          <div className="flex min-w-0 items-center gap-2.5">
                            <Icon
                              name={menu.icon}
                              className="size-4 shrink-0 text-muted"
                            />
                            <div className="min-w-0">
                              <p className="text-xs font-medium text-foreground">
                                {menu.label}
                              </p>
                              <p className="truncate text-[11px] text-muted">
                                {menu.description}
                              </p>
                            </div>
                          </div>
                          <button
                            type="button"
                            role="switch"
                            aria-checked={isVisible}
                            aria-label={`${isVisible ? "Hide" : "Show"} ${menu.label} menu`}
                            onClick={() => handleToggleSidebarMenu(menu.id)}
                            className={`relative inline-flex h-5 w-9 shrink-0 cursor-pointer items-center rounded-full p-0.5 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary ${
                              isVisible ? "bg-primary" : "bg-border"
                            }`}
                          >
                            <span
                              aria-hidden="true"
                              className={`block size-4 rounded-full shadow-sm transition-transform ${
                                isVisible
                                  ? "translate-x-4 bg-primary-foreground"
                                  : "translate-x-0 bg-canvas"
                              }`}
                            />
                          </button>
                        </div>
                      );
                    })}
                  </div>
                </section>

                {/* Sound Effects Section */}
                <section className="space-y-3 rounded-lg border border-border bg-canvas/50 p-4">
                  <div className="flex items-center justify-between gap-3">
                    <div className="space-y-0.5">
                      <h3 className="text-sm font-semibold text-foreground">
                        Sound effects
                      </h3>
                      <p className="text-xs text-muted">
                        Subtle audio feedback when completing tasks, recording
                        transactions, or receiving replies.
                      </p>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={soundEnabled}
                      aria-label={
                        soundEnabled
                          ? "Disable sound effects"
                          : "Enable sound effects"
                      }
                      onClick={() => {
                        const next = !soundEnabled;
                        updateUiPrefs({ soundEnabled: next });
                        if (next) {
                          playSound("complete", { force: true });
                        }
                      }}
                      className={`relative inline-flex h-5 w-9 shrink-0 cursor-pointer items-center rounded-full p-0.5 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary ${
                        soundEnabled ? "bg-primary" : "bg-border"
                      }`}
                    >
                      <span
                        aria-hidden="true"
                        className={`block size-4 rounded-full shadow-sm transition-transform ${
                          soundEnabled
                            ? "translate-x-4 bg-primary-foreground"
                            : "translate-x-0 bg-canvas"
                        }`}
                      />
                    </button>
                  </div>

                  {soundEnabled && (
                    <div className="space-y-3 rounded-md border border-border bg-surface/60 p-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-xs font-medium text-foreground">
                          Style
                        </span>
                        <div
                          role="group"
                          aria-label="Sound style"
                          className="inline-flex gap-1 rounded-md bg-secondary p-0.5"
                        >
                          {(
                            [
                              { id: "tactile", label: "Tactile" },
                              { id: "melodic", label: "Melodic" },
                            ] as const
                          ).map((option) => (
                            <button
                              key={option.id}
                              type="button"
                              aria-pressed={soundStyle === option.id}
                              onClick={() => {
                                updateUiPrefs({ soundStyle: option.id });
                                playSound("complete", {
                                  force: true,
                                  styleOverride: option.id,
                                });
                              }}
                              className={`rounded px-2.5 py-1 text-xs font-medium transition-colors ${
                                soundStyle === option.id
                                  ? "bg-canvas text-foreground shadow-xs"
                                  : "text-muted hover:text-foreground"
                              }`}
                            >
                              {option.label}
                            </button>
                          ))}
                        </div>
                      </div>

                      <div className="flex items-center gap-3">
                        <label
                          htmlFor={`${baseId}-sound-volume`}
                          className="text-xs font-medium text-foreground"
                        >
                          Volume
                        </label>
                        <input
                          id={`${baseId}-sound-volume`}
                          type="range"
                          min="0.05"
                          max="1"
                          step="0.05"
                          value={soundVolume}
                          onChange={(e) => {
                            const nextVol = Number(e.currentTarget.value);
                            updateUiPrefs({ soundVolume: nextVol });
                          }}
                          onPointerUp={() =>
                            playSound("complete", {
                              force: true,
                              volumeOverride: soundVolume,
                            })
                          }
                          className="h-1.5 flex-1 accent-primary"
                        />
                        <span className="w-8 text-end text-[11px] tabular-nums text-muted">
                          {Math.round(soundVolume * 100)}%
                        </span>
                        <button
                          type="button"
                          onClick={() => playSound("complete", { force: true })}
                          className="rounded border border-border bg-canvas px-2 py-1 text-[11px] font-medium text-foreground hover:bg-secondary"
                        >
                          Test
                        </button>
                      </div>
                    </div>
                  )}
                </section>

                {/* Keyboard Shortcuts Section */}
                <section className="rounded-lg border border-border bg-canvas/50 p-4">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="space-y-1">
                      <h3 className="text-sm font-semibold text-foreground">
                        Keyboard shortcuts
                      </h3>
                      <p className="text-xs text-muted">
                        View all navigation, quick-create, and agent shortcuts
                        (or press{" "}
                        <kbd className="rounded border border-border bg-surface px-1 py-0.5 font-mono text-[10px] text-foreground">
                          ?
                        </kbd>{" "}
                        anywhere).
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        dialogRef.current?.close();
                        openKeyboardShortcutsDialog();
                      }}
                      className="inline-flex shrink-0 items-center gap-1.5 rounded-md border border-border bg-surface px-3 py-1.5 text-xs font-medium text-foreground transition-colors hover:bg-secondary focus-visible:outline-2 focus-visible:outline-primary"
                    >
                      View shortcuts
                    </button>
                  </div>
                </section>
              </>
            ) : activeSection === "security" ? (
              <SecuritySettingsPanel onFeedback={(msg) => setFeedback(msg)} />
            ) : (
              <TrashSettingsPanel onFeedback={(msg) => setFeedback(msg)} />
            )}
          </div>
        </div>
      </div>
    </dialog>
  );
}
