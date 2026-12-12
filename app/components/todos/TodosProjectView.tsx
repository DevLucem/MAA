"use client";

import Link from "next/link";
import {
  useParams,
  usePathname,
  useRouter,
  useSearchParams,
} from "next/navigation";
import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from "react";
import { Icon } from "../../assets/icons";
import { resolveCoverBackground } from "../../lib/docs-utils";
import {
  buildTodoProjectSlugHref,
  extractEntityId,
  extractTodoProjectIdFromPathname,
} from "../../lib/entity-urls";
import { useTodos } from "../../lib/todos-store";
import {
  buildProjectTree,
  buildTodoProjectUrl,
  getSectionAncestors,
  PROJECT_COLORS,
  projectDisplayName,
  sortTodoTasks,
  type TodoTask,
  type TodoViewLayout,
} from "../../lib/todos-utils";
import { useTodayIsoDate } from "../../lib/use-client-date";
import { useCanonicalUrl } from "../../lib/use-canonical-url";
import { useDismissible } from "../../lib/use-dismissible";
import {
  ADD_DESCRIPTION_EVENT,
  type EntityHeaderActionDetail,
  OPEN_COVER_PICKER_EVENT,
  useEntityDescriptionVisible,
} from "../../lib/ui-prefs";
import { extractTags, trailingTagFragment } from "../../lib/finance-utils";
import { EntityTagsBar } from "../EntityTagsBar";
import { RichDescriptionEditor } from "../RichDescriptionEditor";
import { InlineLinkChips } from "../RichLinkText";
import { CoverPickerPopover, PageCoverBanner } from "../editor/PageCoverHeader";
import { IconPickerPopover } from "../IconPickerPopover";
import { ItemIcon } from "../ItemIcon";
import { TodoSectionsPanel, useCopyLinkFeedback } from "./TodoSectionsPanel";
import { buildSubtasksMap } from "./TodoSharedBlocks";
import { TodoTaskRow } from "./TodoTaskRow";
import { TodoViewOptionsButton } from "./TodoViewHeader";

/** Todoist-style Project workspace with editable header, sub-projects, sections, List & Board views, and drag-and-drop. */
export function TodosProjectView() {
  const params = useParams<{ projectId: string }>();
  const pathname = usePathname();
  const projectId =
    extractTodoProjectIdFromPathname(pathname) ??
    extractEntityId(params.projectId ?? "");
  const router = useRouter();
  const searchParams = useSearchParams();
  const rawSectionParam = searchParams.get("section");
  const focusedSectionId = rawSectionParam
    ? extractEntityId(rawSectionParam) || null
    : null;
  const todayIso = useTodayIsoDate() ?? "";
  const titleInputId = useId();
  const descInputId = useId();

  const {
    hydrated,
    projects,
    sections,
    tasks,
    getProject,
    updateProject,
    toggleProjectFavorite,
    updateSection,
  } = useTodos();

  const project = getProject(projectId);
  const focusedSectionObj = focusedSectionId
    ? sections.find(
        (s) => s.id === focusedSectionId && s.projectId === projectId
      )
    : undefined;
  const canonicalProjectHref = project
    ? buildTodoProjectSlugHref(project, {
        section: rawSectionParam
          ? (focusedSectionObj ?? rawSectionParam)
          : undefined,
      })
    : null;
  useCanonicalUrl(project?.id, canonicalProjectHref, {
    preserveOtherSearchParams: ["task"],
  });

  const [showCompleted, setShowCompleted] = useState(false);
  const [appearanceOpen, setAppearanceOpen] = useState(false);
  const [coverPickerOpen, setCoverPickerOpen] = useState(false);
  const [nameFocused, setNameFocused] = useState(false);

  const appearanceRef = useRef<HTMLDivElement>(null);
  const coverPickerRef = useRef<HTMLDivElement>(null);
  const changeCoverBtnRef = useRef<HTMLButtonElement>(null);
  const titleInputRef = useRef<HTMLInputElement>(null);
  const descWrapRef = useRef<HTMLDivElement>(null);
  const sectionRefs = useRef<Map<string, HTMLElement>>(new Map());
  const lastScrolledFocusRef = useRef<string | null>(null);
  const { copiedFeedback, copyStatusMessage, copyLink } =
    useCopyLinkFeedback();

  const hasDescription = Boolean(project?.description?.trim());
  const showDescription = useEntityDescriptionVisible(
    "project",
    projectId,
    hasDescription
  );

  useDismissible(appearanceOpen, [appearanceRef], () =>
    setAppearanceOpen(false)
  );
  useDismissible(
    coverPickerOpen,
    [coverPickerRef, changeCoverBtnRef],
    (reason) => {
      setCoverPickerOpen(false);
      if (reason === "escape" && project?.cover) {
        changeCoverBtnRef.current?.focus();
      }
    }
  );

  useEffect(() => {
    const handleOpenCover = (event: Event) => {
      const detail = (event as CustomEvent<EntityHeaderActionDetail>).detail;
      if (detail?.entityType === "project" && detail.entityId === projectId) {
        setCoverPickerOpen(true);
      }
    };
    const handleAddDescription = (event: Event) => {
      const detail = (event as CustomEvent<EntityHeaderActionDetail>).detail;
      if (detail?.entityType === "project" && detail.entityId === projectId) {
        requestAnimationFrame(() => {
          descWrapRef.current
            ?.querySelector<HTMLElement>('[contenteditable="true"]')
            ?.focus();
        });
      }
    };
    window.addEventListener(OPEN_COVER_PICKER_EVENT, handleOpenCover);
    window.addEventListener(ADD_DESCRIPTION_EVENT, handleAddDescription);
    return () => {
      window.removeEventListener(OPEN_COVER_PICKER_EVENT, handleOpenCover);
      window.removeEventListener(ADD_DESCRIPTION_EVENT, handleAddDescription);
    };
  }, [projectId]);

  const setSectionRef = useCallback((id: string, el: HTMLElement | null) => {
    if (el) sectionRefs.current.set(id, el);
    else sectionRefs.current.delete(id);
  }, []);

  const subtasksByParent = useMemo(() => buildSubtasksMap(tasks), [tasks]);

  const childProjects = useMemo(
    () =>
      buildProjectTree(projects).childrenByParent.get(projectId) ?? [],
    [projectId, projects]
  );

  const projectSections = useMemo(
    () =>
      sections
        .filter((s) => s.projectId === projectId)
        .sort((a, b) => a.order - b.order || a.createdAt.localeCompare(b.createdAt)),
    [projectId, sections]
  );

  // Expand ancestors and scroll a ?section= deep link into view once hydrated.
  useEffect(() => {
    if (!hydrated || !project || !focusedSectionId) return;
    const target = projectSections.find((s) => s.id === focusedSectionId);
    if (!target) return;
    for (const anc of getSectionAncestors(projectSections, target.id)) {
      if (anc.collapsed) {
        updateSection(anc.id, { collapsed: false });
      }
    }
    const focusKey = `${project.id}:${target.id}`;
    if (lastScrolledFocusRef.current === focusKey) return;
    lastScrolledFocusRef.current = focusKey;
    const frame = requestAnimationFrame(() => {
      const el = sectionRefs.current.get(target.id);
      if (!el) return;
      const reducedMotion = window.matchMedia(
        "(prefers-reduced-motion: reduce)"
      ).matches;
      el.scrollIntoView({
        behavior: reducedMotion ? "auto" : "smooth",
        block: "nearest",
      });
    });
    return () => cancelAnimationFrame(frame);
  }, [focusedSectionId, hydrated, project, projectSections, updateSection]);

  const { unsectionedOpen, tasksBySection, completedTasks } = useMemo(() => {
    const projectTop = tasks.filter(
      (t) => !t.parentId && t.projectId === projectId
    );
    const openTop = projectTop.filter((t) => !t.completed);
    const doneTop = projectTop
      .filter((t) => t.completed)
      .sort((a, b) =>
        (b.completedAt ?? b.updatedAt).localeCompare(
          a.completedAt ?? a.updatedAt
        )
      );

    const sectionIds = new Set(projectSections.map((s) => s.id));
    const unsec: TodoTask[] = [];
    const bySec = new Map<string, TodoTask[]>();
    for (const sec of projectSections) bySec.set(sec.id, []);

    for (const task of openTop) {
      if (task.sectionId && sectionIds.has(task.sectionId)) {
        bySec.get(task.sectionId)!.push(task);
      } else {
        unsec.push(task);
      }
    }

    for (const [secId, list] of bySec.entries()) {
      bySec.set(secId, sortTodoTasks(list, "due"));
    }

    return {
      unsectionedOpen: sortTodoTasks(unsec, "due"),
      tasksBySection: bySec,
      completedTasks: doneTop,
    };
  }, [projectId, projectSections, tasks]);

  if (!hydrated) {
    return (
      <div className="mx-auto max-w-3xl px-4 py-6 text-sm text-muted sm:px-8">
        Loading…
      </div>
    );
  }

  if (!project) {
    return (
      <div className="mx-auto max-w-3xl px-4 py-12 text-center sm:px-8">
        <p className="text-sm font-medium text-foreground">Project not found</p>
        <p className="mt-1 text-xs text-muted">
          It may have been moved to trash.
        </p>
        <button
          type="button"
          onClick={() => router.push("/todos")}
          className="mt-4 h-9 rounded-md border border-border px-3 text-sm font-medium hover:bg-secondary focus-visible:outline-2 focus-visible:outline-primary"
        >
          Back to Todos
        </button>
      </div>
    );
  }

  const layout: TodoViewLayout = project.viewLayout ?? "list";
  const canManualReorder = false;
  const coverBg = resolveCoverBackground(project.cover);

  return (
    <div className="min-h-full">
      {coverBg && (
        <PageCoverBanner
          coverBg={coverBg}
          containerClassName={
            layout === "board"
              ? "max-w-6xl px-4 sm:px-8 lg:px-12"
              : "max-w-3xl px-4 sm:px-8 lg:px-12"
          }
          changeBtnRef={changeCoverBtnRef}
          onTogglePicker={() => setCoverPickerOpen((prev) => !prev)}
          onRemove={() => {
            updateProject(project.id, { cover: undefined });
            setCoverPickerOpen(false);
          }}
        />
      )}

      <div
        className={`mx-auto space-y-6 px-4 py-6 sm:px-8 lg:px-12 ${
          layout === "board" ? "max-w-6xl" : "max-w-3xl"
        }`}
      >
        {/* Project Header */}
        <header className="relative space-y-3 border-b border-border pb-4">
          {coverPickerOpen && (
            <CoverPickerPopover
              coverPickerRef={coverPickerRef}
              currentCover={project.cover}
              onSelectCover={(cover) => {
                updateProject(project.id, { cover });
                setCoverPickerOpen(false);
              }}
            />
          )}

          <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex min-w-0 flex-1 items-center gap-2">
            <div ref={appearanceRef} className="relative">
              <button
                type="button"
                aria-label="Change project color or icon"
                aria-expanded={appearanceOpen}
                onClick={() => setAppearanceOpen((prev) => !prev)}
                className="inline-flex size-10 items-center justify-center rounded-lg text-xl transition-colors hover:bg-secondary focus-visible:outline-2 focus-visible:outline-primary"
              >
                {project.icon ? (
                  <ItemIcon
                    icon={project.icon}
                    imageClassName="size-6 rounded-md"
                    textClassName="leading-none"
                    compactTextClassName="text-sm font-bold leading-none"
                  />
                ) : (
                  <span
                    className="inline-flex items-center"
                    style={{ color: `var(--notion-${project.color})` }}
                  >
                    <Icon name="hash" className="size-5" />
                  </span>
                )}
              </button>

              {appearanceOpen && (
                <div className="absolute start-0 top-full z-30 mt-1 space-y-2">
                  <div
                    role="dialog"
                    aria-label="Choose project color"
                    className="w-72 rounded-lg border border-border bg-canvas p-2.5 shadow-lg"
                  >
                    <p className="pb-2 text-xs font-semibold text-muted">
                      Color
                    </p>
                    <div className="flex flex-wrap gap-1.5">
                      {PROJECT_COLORS.map((c) => (
                        <button
                          key={c.id}
                          type="button"
                          aria-label={c.label}
                          title={c.label}
                          onClick={() =>
                            updateProject(project.id, { color: c.id })
                          }
                          className={`inline-flex size-6 items-center justify-center rounded-full border ${
                            project.color === c.id
                              ? "border-foreground ring-2 ring-primary ring-offset-1 ring-offset-canvas"
                              : "border-border"
                          }`}
                          style={{ backgroundColor: c.dotVar }}
                        />
                      ))}
                    </div>
                  </div>
                  <div className="relative">
                    <IconPickerPopover
                      selectedIcon={project.icon}
                      label="Choose project icon"
                      className="static mt-0"
                      onSelect={(emoji) => {
                        updateProject(project.id, { icon: emoji });
                        setAppearanceOpen(false);
                      }}
                    />
                  </div>
                </div>
              )}
            </div>

            <label htmlFor={titleInputId} className="sr-only">
              Project name
            </label>
            <input
              ref={titleInputRef}
              id={titleInputId}
              key={project.id}
              type="text"
              data-linkable="markdown"
              autoFocus={!project.name}
              autoComplete="off"
              value={project.name}
              onFocus={() => setNameFocused(true)}
              onBlur={() => {
                setNameFocused(false);
                const { text, tags: found } = extractTags(project.name, false);
                if (found.length > 0) {
                  const existing = project.tags ?? [];
                  const merged = [
                    ...existing,
                    ...found.filter((t) => !existing.includes(t)),
                  ];
                  updateProject(project.id, { name: text, tags: merged });
                }
              }}
              onChange={(e) => {
                const { text, tags: found } = extractTags(e.target.value, true);
                if (found.length > 0) {
                  const existing = project.tags ?? [];
                  const merged = [
                    ...existing,
                    ...found.filter((t) => !existing.includes(t)),
                  ];
                  updateProject(project.id, { name: text, tags: merged });
                } else {
                  updateProject(project.id, { name: e.target.value });
                }
              }}
              placeholder="Untitled project"
              className="min-w-0 flex-1 rounded-md bg-transparent px-1 py-1 text-2xl font-bold tracking-tight text-foreground placeholder:text-muted/60 focus-visible:outline-2 focus-visible:outline-primary"
            />
          </div>

          <div className="flex shrink-0 items-center gap-1.5">
            <span className="inline-flex items-center">
              <button
                type="button"
                aria-label={`Copy link to project ${projectDisplayName(project)}`}
                title="Copy project link"
                data-copied={
                  copiedFeedback?.key === "project" && copiedFeedback.ok
                    ? ""
                    : undefined
                }
                data-failed={
                  copiedFeedback?.key === "project" && !copiedFeedback.ok
                    ? ""
                    : undefined
                }
                onClick={() =>
                  void copyLink(
                    "project",
                    buildTodoProjectUrl(project, null, window.location.origin)
                  )
                }
                className={`inline-flex min-h-8 min-w-8 items-center justify-center rounded-md border border-border transition-colors hover:bg-secondary focus-visible:outline-2 focus-visible:outline-primary ${
                  copiedFeedback?.key === "project" && copiedFeedback.ok
                    ? "text-success"
                    : copiedFeedback?.key === "project" && !copiedFeedback.ok
                      ? "text-danger"
                      : "text-muted hover:text-foreground"
                }`}
              >
                <Icon
                  name={
                    copiedFeedback?.key === "project" && copiedFeedback.ok
                      ? "check-circle"
                      : "link"
                  }
                  className="size-4"
                />
              </button>
              <span role="status" className="sr-only">
                {copyStatusMessage}
              </span>
            </span>

            <button
              type="button"
              aria-label={
                project.favorite
                  ? "Remove from favorites"
                  : "Add to favorites"
              }
              aria-pressed={Boolean(project.favorite)}
              onClick={() => toggleProjectFavorite(project.id)}
              className="inline-flex size-8 items-center justify-center rounded-md border border-border text-muted transition-colors hover:bg-secondary hover:text-foreground focus-visible:outline-2 focus-visible:outline-primary"
            >
              <span
                style={
                  project.favorite ? { color: "var(--notion-yellow)" } : undefined
                }
              >
                <Icon
                  name={project.favorite ? "star-solid" : "star"}
                  className="size-4"
                />
              </span>
            </button>

            <TodoViewOptionsButton
              layout={layout}
              onLayoutChange={(nextLayout) =>
                updateProject(project.id, { viewLayout: nextLayout })
              }
              showCompleted={showCompleted}
              onShowCompletedChange={setShowCompleted}
            />
          </div>
        </div>

        <InlineLinkChips text={project.name} />
        <EntityTagsBar
          tags={project.tags ?? []}
          onChange={(nextTags) => updateProject(project.id, { tags: nextTags })}
          trailingFragment={
            nameFocused ? trailingTagFragment(project.name) : null
          }
          onPickTrailingSuggestion={(tag) => {
            const cleaned = project.name.replace(/(^|\s)#[^\s#]*$/u, "$1");
            const existing = project.tags ?? [];
            const merged = existing.includes(tag) ? existing : [...existing, tag];
            updateProject(project.id, { name: cleaned, tags: merged });
            titleInputRef.current?.focus();
          }}
          className="ps-1"
        />

        {showDescription && (
          <div ref={descWrapRef}>
            <RichDescriptionEditor
              key={`${project.id}-desc`}
              id={descInputId}
              ariaLabel="Project description"
              value={project.description ?? ""}
              onChange={(next) =>
                updateProject(project.id, { description: next })
              }
              onCommit={(next) =>
                updateProject(project.id, {
                  description: next.trim() ? next : undefined,
                })
              }
              placeholder="Add a description…"
              className="min-h-7 w-full rounded-md bg-transparent px-1 py-0.5 text-sm text-muted focus-within:outline-2 focus-within:outline-primary"
            />
          </div>
        )}

        {/* Sub-projects navigation pills */}
        {childProjects.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5 ps-1">
            <span className="text-[11px] font-medium text-muted">
              Sub-projects:
            </span>
            {childProjects.map((child) => (
              <Link
                key={child.id}
                href={buildTodoProjectSlugHref(child)}
                className="inline-flex items-center gap-1 rounded-full border border-border bg-surface px-2.5 py-0.5 text-xs font-medium text-foreground transition-colors hover:bg-secondary"
              >
                {child.icon ? (
                  <ItemIcon
                    icon={child.icon}
                    imageClassName="size-3.5 rounded-sm"
                    textClassName="leading-none"
                    compactTextClassName="text-[10px] font-semibold leading-none"
                  />
                ) : (
                  <span
                    aria-hidden="true"
                    style={{ color: `var(--notion-${child.color})` }}
                  >
                    <Icon name="hash" className="size-3" />
                  </span>
                )}
                <span>{projectDisplayName(child)}</span>
              </Link>
            ))}
          </div>
        )}
      </header>

      <TodoSectionsPanel
        projectId={project.id}
        project={project}
        layout={layout}
        canManualReorder={canManualReorder}
        sections={projectSections}
        unsectionedTasks={unsectionedOpen}
        tasksBySection={tasksBySection}
        subtasksByParent={subtasksByParent}
        todayIso={todayIso}
        focusedSectionId={focusedSectionId}
        setSectionRef={setSectionRef}
        copiedFeedback={copiedFeedback}
        onCopyLink={copyLink}
      />

      {layout === "list" && showCompleted && completedTasks.length > 0 && (
        <section
          aria-label="Completed project tasks"
          className="space-y-1 pt-4"
        >
          <h2 className="border-b border-border pb-1.5 text-xs font-semibold tracking-wider text-muted uppercase">
            Completed ({completedTasks.length})
          </h2>
          <div>
            {completedTasks.map((task) => (
              <TodoTaskRow
                key={task.id}
                task={task}
                todayIso={todayIso}
                subtasks={subtasksByParent.get(task.id) ?? []}
              />
            ))}
          </div>
        </section>
      )}
      </div>
    </div>
  );
}
