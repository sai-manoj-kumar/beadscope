"use client";
import * as React from "react";
import Link from "next/link";
import { ArrowLeft, ChevronDown, ChevronUp } from "lucide-react";
import { AppProvider } from "@/components/app-context";
import { assigneeNameList } from "@/components/assignee-picker";
import type { CardSelection } from "@/components/board/bead-card";
import { BulkBar, SelectButton } from "@/components/bulk-bar";
import { BulkEditTargetsDialog } from "@/components/bulk-edit-dialog";
import { RepoBeadDrawer, useRepoDrawer } from "@/components/repo-bead-drawer";
import { CompletedHeading, CompletedToggle, DONE_PARAM } from "@/components/completed-toggle";
import { IconButton, SelectField } from "@/components/controls";
import { AssignedCard, GateCard, NeedsYouCard } from "@/components/needs-you-view";
import { PageHeader } from "@/components/page-header";
import { ReadOnlyBanner } from "@/components/read-only-banner";
import { ThemeToggle } from "@/components/theme-toggle";
import { useAllRepoBeads } from "@/hooks/use-all-repo-beads";
import { useBeadsStreams } from "@/hooks/use-beads-stream";
import { useBulkSelect } from "@/hooks/use-bulk-select";
import { useDefaultPage } from "@/hooks/use-default-view";
import { parseTargetKey, targetKey, type BulkTarget } from "@/lib/bulk-edit";
import { projectHref } from "@/lib/default-page";
import { useUrlState } from "@/hooks/use-url-state";
import { useNow } from "@/hooks/use-now";
import { useViewerMode } from "@/hooks/use-viewer-mode";
import type { BeadsResponse, ProjectInfo } from "@/lib/api-client";
import type { Bead } from "@/lib/schema";
import {
  byClosedAtDesc,
  completedForYou,
  makeIndex,
  needsYouGroups,
} from "@/lib/beads-view";

/** `?repo=` value meaning "every repo" (the param is simply absent). */
const ALL = "";

/** The one selected card on the page: a bead id is only unique within its repo. */
type Selection = { projectId: string; beadId: string };

/**
 * "Needs You" across every registered repo: the same inbox as the per-project view (beads an agent
 * flagged with `bd human`, human-approval gates that are ready to approve, and beads assigned to
 * you), gathered from all projects, with a repo filter. Each repo's cards render inside that repo's own app scope, so
 * Respond, Dismiss and Approve act on the right project exactly as they do in the project view.
 */
export function AllNeedsYouView() {
  // A folder that lost its .beads cannot be read; the launcher already flags it, so it is left out here.
  const { projects, results, loadingProjects } = useAllRepoBeads();
  const viewerMode = useViewerMode();
  const readOnly = viewerMode.data?.readOnly ?? true;
  const { searchParams, updateUrl } = useUrlState();
  const requested = searchParams.get("repo") ?? ALL;
  // An unknown repo (a stale link, a removed project) falls back to All rather than an empty page.
  const repo = projects.some((p) => p.id === requested) ? requested : ALL;
  const setRepo = (next: string) =>
    updateUrl((params) => {
      if (next === ALL) params.delete("repo");
      else params.set("repo", next);
    });

  // The toggle at the top: also list what was completed in the last few days (off by default).
  const showDone = searchParams.get(DONE_PARAM) === "1";
  const setShowDone = (next: boolean) =>
    updateUrl((params) => {
      if (next) params.set(DONE_PARAM, "1");
      else params.delete(DONE_PARAM);
    });

  const sections = projects.map((project, i) => ({ project, query: results[i] }));
  const shown = sections.filter(({ project }) => repo === ALL || project.id === repo);
  const settled = !loadingProjects && shown.every(({ query }) => !query.isLoading);
  const failed = shown.filter(({ query }) => query.isError);
  // New flags land as soon as a repo's .beads changes, as in the project view; the poll is the fallback.
  useBeadsStreams(shown.map(({ project }) => project.id));
  // One selection for the whole page, so only one card carries the ring whichever repo it is in.
  const [selected, setSelected] = React.useState<Selection | null>(null);
  // Opening a bead shows its drawer over this page, as the Epics page does.
  const drawer = useRepoDrawer();
  const openBead = drawer.openBead;
  const dataFor = React.useCallback(
    (id: string) => results[projects.findIndex((p) => p.id === id)]?.data,
    [results, projects],
  );
  const selectIn = React.useCallback(
    (projectId: string, id: string | null) => setSelected(id ? { projectId, beadId: id } : null),
    [],
  );
  const openIn = React.useCallback(
    (projectId: string, id: string) => {
      selectIn(projectId, id);
      openBead(projectId, id);
    },
    [selectIn, openBead],
  );

  // What each repo lists, in card order. Counts per repo are always the whole picture, so the filter labels stay honest.
  const groups = new Map<string, ReturnType<typeof needsYouGroups>>();
  const counts = new Map<string, number>();
  for (const { project, query } of sections) {
    const beads = query.data?.beads ?? [];
    const g = needsYouGroups(beads, makeIndex(beads), query.data?.meta?.humanActor);
    groups.set(project.id, g);
    counts.set(project.id, g.gates.length + g.inbox.length + g.mine.length);
  }
  const total = shown.reduce((sum, { project }) => sum + (counts.get(project.id) ?? 0), 0);
  // Recently completed beads, per repo, newest first; empty while the toggle is off.
  const now = useNow();
  const completed = new Map<string, Bead[]>();
  if (showDone) {
    for (const { project, query } of sections) {
      const actor = query.data?.meta?.humanActor;
      completed.set(project.id, (query.data?.beads ?? []).filter((b) => completedForYou(b, actor, now)).sort(byClosedAtDesc));
    }
  }
  const doneCount = (id: string) => completed.get(id)?.length ?? 0;
  const doneTotal = shown.reduce((sum, { project }) => sum + doneCount(project.id), 0);
  const withItems = shown.filter(({ project }) => (counts.get(project.id) ?? 0) + doneCount(project.id) > 0);

  // Bulk edit across repos: Cmd/Ctrl-click a card (or Select, on phones) to tick cards, then change
  // them together. Bead ids are only unique within a repo, so a tick is keyed by repo and id. A repo
  // folded under its heading hides its cards, so Select all leaves them out (the heading is only
  // there while every repo is listed).
  const [folded, setFolded] = React.useState<ReadonlySet<string>>(new Set());
  const toggleFold = React.useCallback(
    (id: string) =>
      setFolded((prev) => {
        const next = new Set(prev);
        if (next.has(id)) next.delete(id);
        else next.add(id);
        return next;
      }),
    [],
  );
  const isFolded = (id: string) => repo === ALL && folded.has(id);
  const keyOf = (projectId: string, b: Bead) => targetKey({ projectId, id: b.id });
  const cardKeys: string[] = [];
  const gateKeys = new Set<string>();
  for (const { project } of withItems) {
    if (isFolded(project.id)) continue;
    const g = groups.get(project.id);
    for (const b of g?.gates ?? []) gateKeys.add(keyOf(project.id, b));
    for (const b of [...(g?.gates ?? []), ...(g?.inbox ?? []), ...(g?.mine ?? []), ...(completed.get(project.id) ?? [])]) {
      cardKeys.push(keyOf(project.id, b));
    }
  }
  const bulk = useBulkSelect(cardKeys);
  // The beads the dialog works on, fixed when Bulk edit is clicked (see the List view).
  const [bulkTargets, setBulkTargets] = React.useState<BulkTarget[] | null>(null);
  const selectedKeys = cardKeys.filter((k) => bulk.selected.has(k));
  const assigneeNames = assigneeNameList(
    results.find((r) => r.data?.meta.humanActor)?.data?.meta.humanActor,
    results.find((r) => r.data?.meta.agents)?.data?.meta.agents ?? [],
    results.flatMap((r) => r.data?.beads ?? []),
  );

  return (
    <div className="flex h-full flex-col overflow-hidden bg-background text-foreground text-body">
      <ReadOnlyBanner />
      <PageHeader
        title="Needs You"
        standalone
        subtitle={
          !settled
            ? "Loading…"
            : (total === 0 ? "nothing waiting" : `${total} waiting on you`) +
              (showDone ? ` · ${doneTotal} completed` : "") +
              (total === 0 ? "" : ` · ${repo === ALL ? "all repos" : "1 repo"}`)
        }
        controls={
          <>
            <Link
              href="/"
              className="inline-flex items-center justify-center gap-1.5 text-label text-[var(--text-3)] hover:text-[var(--text)]"
            >
              {/* Desktop only: the header hides the back arrow on phones. The name stays for screen readers. */}
              <ArrowLeft size={14} aria-hidden="true" />
              <span className="sr-only">Projects</span>
            </Link>
          </>
        }
        center={
          // No visible "Repo" label: it would push the dropdown off the centre, and the first option ("All repos") says what it is.
          <SelectField
            size="sm"
            className="min-w-0 max-w-full md:max-w-[20rem]"
            aria-label="Filter by repo"
            value={repo}
            onChange={(e) => setRepo(e.target.value)}
          >
            <option value={ALL}>All repos</option>
            {projects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
                {(counts.get(p.id) ?? 0) > 0 ? ` (${counts.get(p.id)})` : ""}
              </option>
            ))}
          </SelectField>
        }
        extra={<CompletedToggle on={showDone} onChange={setShowDone} />}
        actions={<ThemeToggle />}
      />
      {!readOnly && bulk.active && (
        <BulkBar
          selected={selectedKeys.length}
          total={cardKeys.length}
          onSelectAll={bulk.selectAll}
          onEdit={() => setBulkTargets(selectedKeys.map(parseTargetKey))}
          onClear={bulk.clear}
        />
      )}
      <BulkEditTargetsDialog
        targets={bulkTargets}
        assigneeNames={assigneeNames}
        // Approving a gate is its own action (Approve or Reject on its card); a bulk edit must not do it by closing.
        noCloseReason={
          bulkTargets?.some((t) => gateKeys.has(targetKey(t)))
            ? "Approval gates are approved on their own card, so Closed is not offered here."
            : undefined
        }
        onClose={() => setBulkTargets(null)}
        onDone={(updated) => bulk.deselect(updated.map(targetKey))}
      />
      <div className="min-h-0 flex-1 overflow-y-auto px-4 py-3">
        {/* Phones and touch screens: the header has no room for Select, so it sits above the list. With a mouse, Cmd/Ctrl-click starts a selection. */}
        {!readOnly && settled && cardKeys.length > 0 && (
          <div className="mx-auto mb-3 hidden max-w-3xl justify-end max-md:flex pointer-coarse:flex">
            <SelectButton active={bulk.active} onToggle={() => (bulk.active ? bulk.clear() : bulk.setSelecting(true))} />
          </div>
        )}
        {!settled ? (
          <div className="p-10 text-center text-body text-[var(--text-3)]">Loading…</div>
        ) : (
          <div className="mx-auto flex max-w-3xl flex-col gap-6">
            {failed.map(({ project }) => (
              <p
                key={project.id}
                role="status"
                className="rounded-[10px] border border-border bg-[var(--surface)] p-3 text-label text-[var(--text-2)]"
              >
                Couldn’t read {project.name}, so anything waiting there is not listed.
              </p>
            ))}
            {total === 0 && doneTotal === 0 ? (
              <div className="p-10 text-center text-body text-[var(--text-3)]">
                {failed.length > 0 ? "Nothing waiting in the repos that could be read" : "🎉 Nothing needs you right now"}
                {failed.length > 0 ? "" : repo === ALL ? " in any repo" : " in this repo"}. Agents flag beads here with{" "}
                <span className="font-mono">bd human</span>, human-approval gates (
                <span className="font-mono">bd gate create --type human</span>) show up once their
                blockers clear, and beads assigned to you are listed too.
              </div>
            ) : (
              withItems.map(({ project, query }) => (
                <RepoSection
                  key={project.id}
                  project={project}
                  data={query.data}
                  groups={groups.get(project.id)}
                  completed={completed.get(project.id) ?? []}
                  readOnly={readOnly}
                  showHeading={repo === ALL}
                  expanded={!folded.has(project.id)}
                  onToggleExpanded={() => toggleFold(project.id)}
                  bulk={readOnly ? undefined : { active: bulk.active, selected: bulk.selected, toggle: bulk.toggle }}
                  selectedBeadId={selected?.projectId === project.id ? selected.beadId : null}
                  onSelect={setSelected}
                  onOpen={openIn}
                />
              ))
            )}
          </div>
        )}
        <div className="mx-auto mt-8 flex max-w-3xl justify-end border-t border-border pt-3 md:hidden">
          <ThemeToggle />
        </div>
      </div>
      <RepoBeadDrawer drawer={drawer} dataFor={dataFor} readOnly={readOnly} onSelect={selectIn} />
    </div>
  );
}

/** One repo's cards, inside that repo's own app scope. */
function RepoSection({
  project,
  data,
  groups,
  completed,
  readOnly,
  showHeading,
  expanded,
  onToggleExpanded,
  bulk,
  selectedBeadId,
  onSelect,
  onOpen,
}: {
  project: ProjectInfo;
  data: BeadsResponse | undefined;
  /** What the repo lists (computed by the page, which also needs it for Select all). */
  groups: ReturnType<typeof needsYouGroups> | undefined;
  /** Beads completed in the last few days; empty unless the page's toggle is on. */
  completed: Bead[];
  readOnly: boolean;
  showHeading: boolean;
  /** The repo's cards are showing; the page holds this so Select all knows which cards are hidden. */
  expanded: boolean;
  onToggleExpanded: () => void;
  /** Bulk edit state of the page, keyed by `targetKey`; absent when the viewer is read-only. */
  bulk?: { active: boolean; selected: ReadonlySet<string>; toggle: (key: string) => void };
  selectedBeadId: string | null;
  onSelect: (selection: Selection | null) => void;
  onOpen: (projectId: string, id: string) => void;
}) {
  const { page } = useDefaultPage();
  const beads = React.useMemo(() => data?.beads ?? [], [data]);
  const index = React.useMemo(() => makeIndex(beads), [beads]);
  const { gates, inbox, mine } = groups ?? { gates: [], inbox: [], mine: [] };
  const projectId = project.id;
  const contentId = React.useId();
  const selectionFor = (id: string): CardSelection | undefined => {
    if (!bulk) return undefined;
    const key = targetKey({ projectId, id });
    return { active: bulk.active, checked: bulk.selected.has(key), onToggle: () => bulk.toggle(key) };
  };
  const selectBead = React.useCallback(
    (id: string | null) => onSelect(id ? { projectId, beadId: id } : null),
    [onSelect, projectId],
  );
  const openDetail = React.useCallback((id: string) => onOpen(projectId, id), [onOpen, projectId]);
  const noop = React.useCallback(() => {}, []);

  return (
    <AppProvider
      value={{
        projectId,
        beads,
        index,
        meta: data?.meta,
        humanAllowlist: data?.meta?.humanAllowlist ?? [],
        readOnly,
        loading: false,
        selectedBeadId,
        selectBead,
        openDetail,
        pushDetail: openDetail,
        openCreate: noop,
        openEpic: noop,
      }}
    >
      <section data-repo-section={projectId} aria-label={project.name} className="flex flex-col gap-3">
        {showHeading && (
          <div className="flex min-h-[30px] items-center gap-2">
            <h2 className="flex min-w-0 flex-1 items-baseline gap-2 text-body font-semibold text-[var(--text)]">
              <Link href={projectHref(projectId, page)} className="truncate hover:underline">
                {project.name}
              </Link>
              <span className="shrink-0 text-meta font-normal text-[var(--text-3)]">
                {gates.length + inbox.length + mine.length} waiting
                {completed.length > 0 ? ` · ${completed.length} completed` : ""}
              </span>
            </h2>
            <IconButton
              label={`${expanded ? "Collapse" : "Expand"} ${project.name}`}
              variant="ghost"
              size="md"
              aria-expanded={expanded}
              aria-controls={contentId}
              onClick={onToggleExpanded}
            >
              {expanded ? <ChevronUp size={16} aria-hidden="true" /> : <ChevronDown size={16} aria-hidden="true" />}
            </IconButton>
          </div>
        )}
        <div id={contentId} className={showHeading && !expanded ? "hidden" : "flex flex-col gap-3"}>
          {gates.map((g) => (
            <GateCard key={g.id} gate={g} selection={selectionFor(g.id)} />
          ))}
          {inbox.map((b) => (
            <NeedsYouCard key={b.id} bead={b} selection={selectionFor(b.id)} />
          ))}
          {mine.map((b) => (
            <AssignedCard key={b.id} bead={b} selection={selectionFor(b.id)} />
          ))}
          {completed.length > 0 && (
            <>
              <CompletedHeading level={showHeading ? 3 : 2} />
              {completed.map((b) => (
                <AssignedCard key={b.id} bead={b} completed selection={selectionFor(b.id)} />
              ))}
            </>
          )}
        </div>
      </section>
    </AppProvider>
  );
}
