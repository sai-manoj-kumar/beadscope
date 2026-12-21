"use client";
import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Plus, Trash2, EyeOff, FlaskConical, FolderGit2, Loader2, ChevronDown, ChevronRight, ArrowUp, ArrowDown } from "lucide-react";
import { Icon } from "@/components/icons";
import { BrandButton } from "@/components/brand-button";
import { NeedsYouBadge } from "@/components/needs-you-badge";
import { ThemeToggle } from "@/components/theme-toggle";
import { Button, IconButton, LinkButton, SelectField, TextInput } from "@/components/controls";
import { useProjects } from "@/hooks/use-projects";
import { FolderBrowserModal } from "@/components/folder-browser-modal";
import { api, type ProjectInfo } from "@/lib/api-client";

const ENTRY_LINK =
  "tap-target inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-[9px] border border-border bg-[var(--surface-2)] px-3 py-1.5 text-label font-medium text-[var(--text-2)] hover:bg-[var(--surface-3)] hover:text-[var(--text)] max-md:flex-1";

export function Launcher() {
  const { data, isLoading } = useProjects();
  const [addOpen, setAddOpen] = React.useState(false);
  const [manageGroups, setManageGroups] = React.useState(false);
  const [newGroup, setNewGroup] = React.useState("");
  const [collapsed, setCollapsed] = React.useState<string[]>([]);
  const qc = useQueryClient();

  const projects = data?.projects ?? [];
  const demo = projects.find((p) => p.id === "demo");
  const real = projects.filter((p) => p.id !== "demo");
  const groups = data?.groups ?? [];
  React.useEffect(() => {
    const saved = window.localStorage.getItem("beadscope-launcher-collapsed-groups");
    if (saved) {
      try {
        const ids = JSON.parse(saved) as unknown;
        if (Array.isArray(ids) && ids.every((id) => typeof id === "string")) window.setTimeout(() => setCollapsed(ids), 0);
      } catch { window.localStorage.removeItem("beadscope-launcher-collapsed-groups"); }
    }
  }, []);
  const saveGroups = (next: typeof groups) => api.saveConfig({ projectGroups: next }).then(() => qc.invalidateQueries({ queryKey: ["projects"] })).catch((e) => toast.error((e as Error).message));
  const moveProject = (id: string, groupId: string | null) => api.projects.setGroup(id, groupId).then(() => qc.invalidateQueries({ queryKey: ["projects"] })).catch((e) => toast.error((e as Error).message));
  const renderCards = (items: typeof real) => <div className="grid grid-cols-[repeat(auto-fill,minmax(248px,1fr))] gap-[14px]">{items.map((p) => <ProjectCard key={p.id} project={p} groups={groups} onGroupChange={moveProject} />)}</div>;

  return (
    <div className="flex h-full flex-col overflow-y-auto bg-background text-foreground">
      {/* On a phone the two links drop to their own row, side by side, so neither wraps its label. */}
      <header className="flex flex-wrap items-center gap-[12px] border-b border-border p-[20px_28px] max-md:p-4">
        <div
          className="flex h-[34px] w-[34px] items-center justify-center rounded-[10px] text-white"
          style={{ background: "var(--brand-solid)", boxShadow: "0 2px 8px -2px var(--brand)" }}
        >
          <Icon name="logo" size={19} />
        </div>
        <div className="flex-1 text-page-title font-semibold leading-[1.15] tracking-[-.01em]">Beadscope</div>
        <div className="flex items-center gap-[12px] max-md:w-full">
          <Link href="/needs-you" className={ENTRY_LINK}>
            <Icon name="user" size={15} />
            Needs You
            <NeedsYouBadge />
          </Link>
          <Link href="/agent-queue" className={ENTRY_LINK}>
            <Icon name="bot" size={15} />
            Agent Queue
          </Link>
        </div>
      </header>

      <div className="mx-auto w-full max-w-[860px] flex-1 p-[28px] max-md:p-4">
        <div className="mb-[14px] flex items-center justify-between">
          <h2 className="text-body font-semibold uppercase tracking-[.03em] text-[var(--text-3)]">
            Projects
          </h2>
          <div className="flex gap-2">
            <Button variant="outline" icon="settings" onClick={() => setManageGroups((v) => !v)} aria-expanded={manageGroups}>Groups</Button>
            <BrandButton icon="plus" onClick={() => setAddOpen(true)}>Add project</BrandButton>
          </div>
        </div>

        {manageGroups && <section aria-label="Manage project groups" className="mb-4 rounded-xl border border-border bg-[var(--surface-2)] p-3">
          <form className="mb-3 flex gap-2" onSubmit={(e) => { e.preventDefault(); const name = newGroup.trim(); if (!name) return; saveGroups([...groups, { id: `group-${Date.now().toString(36)}`, name }]); setNewGroup(""); }}>
            <TextInput aria-label="New group name" placeholder="New group name" value={newGroup} onChange={(e) => setNewGroup(e.target.value)} />
            <Button type="submit" icon="plus" disabled={!newGroup.trim()}>Create group</Button>
          </form>
          <div className="space-y-2">{groups.map((group, index) => <div key={group.id} className="flex items-center gap-2">
            <TextInput aria-label={`Rename ${group.name}`} defaultValue={group.name} onBlur={(e) => { const name = e.target.value.trim(); if (name && name !== group.name) saveGroups(groups.map((g) => g.id === group.id ? { ...g, name } : g)); else e.target.value = group.name; }} />
            <IconButton label={`Move ${group.name} up`} disabled={index === 0} onClick={() => { const next = [...groups]; [next[index - 1], next[index]] = [next[index], next[index - 1]]; saveGroups(next); }}><ArrowUp size={14} /></IconButton>
            <IconButton label={`Move ${group.name} down`} disabled={index === groups.length - 1} onClick={() => { const next = [...groups]; [next[index + 1], next[index]] = [next[index], next[index + 1]]; saveGroups(next); }}><ArrowDown size={14} /></IconButton>
            <IconButton label={`Delete ${group.name}`} danger onClick={() => saveGroups(groups.filter((g) => g.id !== group.id))}><Trash2 size={14} /></IconButton>
          </div>)}</div>
        </section>}

        {isLoading ? (
          <div className="flex h-[200px] items-center justify-center text-[var(--text-3)]">
            <Loader2 size={20} className="animate-spin" />
          </div>
        ) : (
          <div className="space-y-5">
            {demo && <div className="grid grid-cols-[repeat(auto-fill,minmax(248px,1fr))] gap-[14px]"><DemoCard /></div>}
            {groups.map((group) => {
              const members = real.filter((p) => p.groupId === group.id);
              const isCollapsed = collapsed.includes(group.id);
              return <section key={group.id} aria-label={`${group.name} group`}>
                {/* The whole heading row is the disclosure control for its project section. */}
                <button type="button" className="tap-target mb-2 flex items-center gap-2 text-section font-semibold" aria-expanded={!isCollapsed} onClick={() => setCollapsed((old) => { const next = isCollapsed ? old.filter((id) => id !== group.id) : [...old, group.id]; window.localStorage.setItem("beadscope-launcher-collapsed-groups", JSON.stringify(next)); return next; })}>
                  {isCollapsed ? <ChevronRight size={16} /> : <ChevronDown size={16} />}{group.name}<span className="text-meta font-normal text-[var(--text-3)]">{members.length}</span>
                </button>
                {!isCollapsed && renderCards(members)}
              </section>;
            })}
            {real.some((p) => !p.groupId || !groups.some((g) => g.id === p.groupId)) && <section aria-label="Ungrouped projects">
              {groups.length > 0 && <h3 className="mb-2 text-section font-semibold">Ungrouped</h3>}
              {renderCards(real.filter((p) => !p.groupId || !groups.some((g) => g.id === p.groupId)))}
            </section>}
            {real.length === 0 && !demo && (
              <button
                onClick={() => setAddOpen(true)}
                className="flex min-h-[112px] flex-col items-center justify-center gap-2 rounded-[13px] border border-dashed border-[var(--border-strong)] p-5 text-[var(--text-3)] hover:border-[var(--brand)] hover:text-[var(--brand)]"
              >
                <Plus size={20} />
                <span className="text-label font-medium">Add your first project</span>
              </button>
            )}
          </div>
        )}

        {data?.demoHidden && <ShowDemoRow />}

        <div className="mt-[28px] flex items-center justify-between border-t border-border pt-[14px]">
          <span className="text-label text-[var(--text-3)]">Colour theme</span>
          <ThemeToggle size="lg" />
        </div>
      </div>

      <FolderBrowserModal open={addOpen} onOpenChange={setAddOpen} />
    </div>
  );
}

/** The way back once Demo is hidden: with no project left to open, Settings is out of reach. */
function ShowDemoRow() {
  const qc = useQueryClient();
  const show = useMutation({
    mutationFn: () => api.saveConfig({ hideDemo: false }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["projects"] });
      qc.invalidateQueries({ queryKey: ["doctor"] });
    },
    onError: (e) => toast.error((e as Error).message),
  });
  return (
    <div className="mt-[14px] flex items-center justify-between gap-3 text-label text-[var(--text-3)]">
      <span>The Demo project is hidden.</span>
      <LinkButton tone="brand" underline disabled={show.isPending} onClick={() => show.mutate()}>
        Show Demo project
      </LinkButton>
    </div>
  );
}

function CardShell({
  onClick,
  children,
}: {
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <div
      role="button"
      tabIndex={0}
      onClick={onClick}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") onClick();
      }}
      className="group relative flex cursor-pointer md:min-h-[112px] flex-col gap-[10px] rounded-[13px] border border-border bg-[var(--surface)] p-[16px_18px] transition-colors hover:border-[var(--brand)] hover:bg-[var(--surface-2)]"
    >
      {children}
    </div>
  );
}

function DemoCard() {
  const router = useRouter();
  const qc = useQueryClient();
  const hide = useMutation({
    mutationFn: () => api.saveConfig({ hideDemo: true }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["projects"] });
      qc.invalidateQueries({ queryKey: ["doctor"] });
      toast.success("Demo project hidden. Show it again from this page or in Settings.");
    },
    onError: (e) => toast.error((e as Error).message),
  });
  return (
    <CardShell onClick={() => router.push("/p/demo")}>
      <div className="flex items-center gap-[10px]">
        <div className="flex h-[30px] w-[30px] items-center justify-center rounded-[9px] bg-[#d9770618] text-[#d97706]">
          <FlaskConical size={16} />
        </div>
        <div className="min-w-0 flex-1">
          <div className="truncate text-section font-semibold">Demo</div>
          <div className="text-meta text-[var(--text-3)]">built-in</div>
        </div>
        {/* Visible without hover, like the remove button on a project card. Hiding is undone in Settings. */}
        <IconButton
          variant="ghost"
          label="Hide Demo project"
          title="Hide Demo project"
          disabled={hide.isPending}
          onClick={(e) => {
            e.stopPropagation();
            hide.mutate();
          }}
          className="opacity-0 transition-opacity focus-visible:opacity-100 group-hover:opacity-100 max-md:opacity-100 [@media(hover:none)]:opacity-100"
        >
          <EyeOff size={14} />
        </IconButton>
      </div>
      <div className="text-label text-[var(--text-3)]">
        Seeded sample data — explore every view without bd installed.
      </div>
    </CardShell>
  );
}

function ProjectCard({ project, groups, onGroupChange }: { project: ProjectInfo; groups: { id: string; name: string }[]; onGroupChange: (id: string, groupId: string | null) => void }) {
  const router = useRouter();
  const qc = useQueryClient();
  const remove = useMutation({
    mutationFn: () => api.projects.remove(project.id),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["projects"] });
      toast.success(`Removed ${project.name}`);
    },
    onError: (e) => toast.error((e as Error).message),
  });

  return (
    <CardShell onClick={() => router.push(`/p/${project.id}`)}>
      <div className="flex items-center gap-[10px]">
        <div className="flex h-[30px] w-[30px] items-center justify-center rounded-[9px] bg-[var(--brand-weak)] text-[var(--brand)]">
          <FolderGit2 size={16} />
        </div>
        <div className="min-w-0 flex-1">
          <div className="truncate text-section font-semibold">{project.name}</div>
          <div className="flex items-center gap-1.5 text-meta text-[var(--text-3)]">
            <span
              className="h-[6px] w-[6px] rounded-full"
              style={{ background: project.hasBeads ? "#22c55e" : "#ef4444" }}
            />
            {project.hasBeads ? "bd repo" : "no .beads found"}
          </div>
        </div>
        {/* Always visible where there is no hover (phones, tablets): a control that only appears on
            hover cannot be found by touch. The confirm below guards a stray tap. */}
        <IconButton
          variant="ghost"
          danger
          label={`Remove ${project.name} from list`}
          title="Remove from list"
          onClick={(e) => {
            e.stopPropagation();
            if (confirm(`Remove "${project.name}" from the list? This does not delete any files.`)) {
              remove.mutate();
            }
          }}
          className="opacity-0 transition-opacity focus-visible:opacity-100 group-hover:opacity-100 max-md:opacity-100 [@media(hover:none)]:opacity-100"
        >
          <Trash2 size={14} />
        </IconButton>
      </div>
      <div className="truncate text-left font-mono text-meta text-[var(--text-3)]" dir="rtl" title={project.path ?? ""}>
        {project.path}
      </div>
      {groups.length > 0 && <SelectField aria-label={`Group for ${project.name}`} value={project.groupId ?? ""} onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()} onChange={(e) => { e.stopPropagation(); onGroupChange(project.id, e.target.value || null); }}>
        <option value="">Ungrouped</option>
        {groups.map((group) => <option key={group.id} value={group.id}>{group.name}</option>)}
      </SelectField>}
    </CardShell>
  );
}
