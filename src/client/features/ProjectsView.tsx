import { useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { FolderKanban, Globe, Link2, Lock, MessageSquare, Plus, ShieldAlert, Trash2 } from 'lucide-react';
import type { ProjectBridgeKind } from '../../core/comms/types';
import { CommsThread } from '../components/CommsThread';
import { api, ApiError, type ProjectDTO, type UserProfileDTO } from '../lib/api';

interface ProjectsViewProps {
  user: UserProfileDTO | null;
  experimentsMode?: boolean;
  initialProjectId?: string | null;
  onConsumeInitialProjectId?: () => void;
  onOpenItem?: (itemId: string) => void;
  onOpenTrade?: (tradeOfferId: string) => void;
  onRequireAuth: () => void;
  onNotify: (tone: 'success' | 'error' | 'info', title: string, detail?: string) => void;
}

export function ProjectsView({
  user,
  experimentsMode = false,
  initialProjectId,
  onConsumeInitialProjectId,
  onOpenItem,
  onOpenTrade,
  onRequireAuth,
  onNotify,
}: ProjectsViewProps) {
  const qc = useQueryClient();
  const [selectedId, setSelectedId] = useState<string>('');
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [visibility, setVisibility] = useState<'private' | 'shared'>('shared');
  const [addItemId, setAddItemId] = useState('');
  const [busy, setBusy] = useState(false);
  const [bridgeKind, setBridgeKind] = useState<ProjectBridgeKind>('discord');
  const [bridgeLabel, setBridgeLabel] = useState('');
  const [bridgeUrl, setBridgeUrl] = useState('');
  const [showBridgeForm, setShowBridgeForm] = useState(false);

  const projectsQuery = useQuery({
    queryKey: ['projects'],
    queryFn: () => api.listProjects(),
  });

  const projects = projectsQuery.data?.projects ?? [];
  const activeProjectId = selectedId || projects[0]?.id || '';

  const projectDetailQuery = useQuery({
    queryKey: ['project', activeProjectId],
    queryFn: () => api.getProject(activeProjectId),
    enabled: Boolean(activeProjectId),
  });

  const myItemsQuery = useQuery({
    queryKey: ['my-items-for-project', user?.id],
    queryFn: () => api.listItems({ ownerId: user?.id, limit: 50 }),
    enabled: Boolean(user),
  });

  const activeProject: ProjectDTO | undefined =
    projectDetailQuery.data?.project ?? projects.find((p) => p.id === activeProjectId);

  useEffect(() => {
    if (!initialProjectId || projects.length === 0) return;
    if (projects.some((p) => p.id === initialProjectId)) {
      setSelectedId(initialProjectId);
      onConsumeInitialProjectId?.();
    }
  }, [initialProjectId, projects, onConsumeInitialProjectId]);

  const isOwner = Boolean(user && activeProject && user.id === activeProject.ownerId);
  const bridgesQuery = useQuery({
    queryKey: ['project-bridges', activeProject?.id],
    queryFn: () => api.listProjectBridges(activeProject!.id),
    enabled: Boolean(experimentsMode && isOwner && activeProject?.id),
  });

  async function handleCreateProject(e: React.FormEvent) {
    e.preventDefault();
    if (!user) {
      onRequireAuth();
      return;
    }
    if (!name.trim()) return;
    setBusy(true);
    try {
      const res = await api.createProject({
        name: name.trim(),
        description: description.trim(),
        visibility,
      });
      setName('');
      setDescription('');
      setSelectedId(res.project.id);
      await qc.invalidateQueries({ queryKey: ['projects'] });
      onNotify('success', 'Project created', res.project.name);
    } catch (err) {
      onNotify('error', 'Failed to create project', err instanceof Error ? err.message : undefined);
    } finally {
      setBusy(false);
    }
  }

  async function handleAddItem() {
    if (!user) {
      onRequireAuth();
      return;
    }
    if (!activeProject || !addItemId) return;
    setBusy(true);
    try {
      await api.addProjectItem(activeProject.id, addItemId);
      await qc.invalidateQueries({ queryKey: ['project', activeProject.id] });
      await qc.invalidateQueries({ queryKey: ['projects'] });
      onNotify('success', 'Item added to project');
    } catch (err) {
      onNotify('error', 'Could not add item', err instanceof Error ? err.message : undefined);
    } finally {
      setBusy(false);
    }
  }

  async function handleRemoveItem(itemId: string) {
    if (!activeProject) return;
    setBusy(true);
    try {
      await api.removeProjectItem(activeProject.id, itemId);
      await qc.invalidateQueries({ queryKey: ['project', activeProject.id] });
      await qc.invalidateQueries({ queryKey: ['projects'] });
      onNotify('info', 'Item removed from project');
    } catch (err) {
      onNotify('error', 'Could not remove item', err instanceof Error ? err.message : undefined);
    } finally {
      setBusy(false);
    }
  }

  async function handleDeleteProject() {
    if (!activeProject) return;
    setBusy(true);
    try {
      await api.deleteProject(activeProject.id);
      setSelectedId('');
      await qc.invalidateQueries({ queryKey: ['projects'] });
      onNotify('success', 'Project deleted', activeProject.name);
    } catch (err) {
      const detail =
        err instanceof ApiError
          ? err.message
          : 'Shared projects with items from >1 unique owner cannot be deleted.';
      onNotify('error', 'Deletion blocked by guard', detail);
    } finally {
      setBusy(false);
    }
  }

  const projectItems = activeProject?.items ?? [];
  const uniqueOwnerCount =
    activeProject?.uniqueOwnerCount ?? new Set(projectItems.map((i) => i.ownerId)).size;
  const blockedByMultiOwnerRule =
    activeProject?.visibility === 'shared' && uniqueOwnerCount > 1;
  const myItems = myItemsQuery.data?.items ?? [];

  return (
    <section className="grid grid-cols-1 lg:grid-cols-12 gap-5">
      {/* Left: List & Create */}
      <div className="lg:col-span-4 space-y-4">
        <div className="bv-card p-4 space-y-3">
          <h1 className="text-lg font-extrabold text-[var(--text-primary)] inline-flex items-center gap-2">
            <FolderKanban className="w-5 h-5 text-[var(--brand-primary)]" />
            Projects &amp; Community Pools
          </h1>
          <div className="space-y-1.5">
            {projects.length === 0 ? (
              <p className="text-xs text-[var(--text-muted)]">No projects yet.</p>
            ) : (
              projects.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => setSelectedId(p.id)}
                  className={`w-full text-left rounded-xl px-3 py-2.5 border transition cursor-pointer flex items-center justify-between gap-2 ${
                    activeProjectId === p.id
                      ? 'border-[var(--brand-primary)] bg-[var(--brand-soft)]'
                      : 'border-[var(--border-default)] bg-[var(--bg-surface)] hover:bg-[var(--bg-subtle)]'
                  }`}
                >
                  <div className="min-w-0">
                    <p className="text-xs font-bold text-[var(--text-primary)] truncate">{p.name}</p>
                    <p className="text-[11px] text-[var(--text-muted)] truncate">
                      {p.visibility === 'shared' ? 'Shared pool' : 'Private'} ·{' '}
                      {p.itemCount ?? 0} items
                    </p>
                  </div>
                  {p.visibility === 'shared' ? (
                    <Globe className="w-3.5 h-3.5 text-[var(--brand-primary)] shrink-0" />
                  ) : (
                    <Lock className="w-3.5 h-3.5 text-[var(--text-muted)] shrink-0" />
                  )}
                </button>
              ))
            )}
          </div>
        </div>

        <form onSubmit={handleCreateProject} className="bv-card p-4 space-y-3">
          <h2 className="text-sm font-bold text-[var(--text-primary)]">Create New Project</h2>
          <input
            type="text"
            required
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="e.g. Neighborhood Tool Share"
            className="bv-input text-xs"
          />
          <textarea
            rows={2}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Goal or theme of this swap collection…"
            className="bv-textarea text-xs"
          />
          <select
            value={visibility}
            onChange={(e) => setVisibility(e.target.value as 'private' | 'shared')}
            className="bv-select text-xs"
          >
            <option value="shared">Shared (collaborative community swap)</option>
            <option value="private">Private (only you)</option>
          </select>
          <button type="submit" disabled={busy} className="bv-btn bv-btn-primary w-full text-xs">
            <Plus className="w-3.5 h-3.5" />
            <span>Create Project</span>
          </button>
        </form>
      </div>

      {/* Right: Active Project Details */}
      <div className="lg:col-span-8 bv-card p-4 sm:p-5 space-y-4">
        {!activeProject ? (
          <div className="p-8 text-center text-xs text-[var(--text-muted)]">
            Select or create a project to view and contribute items.
          </div>
        ) : (
          <>
            <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[var(--border-default)] pb-3">
              <div>
                <div className="flex items-center gap-2">
                  <h2 className="text-xl font-extrabold text-[var(--text-primary)]">
                    {activeProject.name}
                  </h2>
                  <span className="rounded-full px-2 py-0.5 text-[11px] font-bold bg-[var(--bg-subtle)] text-[var(--text-secondary)]">
                    {activeProject.visibility}
                  </span>
                </div>
                {activeProject.description ? (
                  <p className="text-xs text-[var(--text-secondary)] mt-1">
                    {activeProject.description}
                  </p>
                ) : null}
              </div>

              {user?.id === activeProject.ownerId ? (
                <button
                  type="button"
                  disabled={busy || blockedByMultiOwnerRule}
                  onClick={handleDeleteProject}
                  className="bv-btn bv-btn-danger text-xs"
                  title={
                    blockedByMultiOwnerRule
                      ? 'Cannot delete shared project with items from >1 unique owner'
                      : 'Delete project'
                  }
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Delete Project</span>
                </button>
              ) : null}
            </div>

            {blockedByMultiOwnerRule && user?.id === activeProject.ownerId ? (
              <div
                className="rounded-xl p-3 text-xs flex items-start gap-2"
                style={{
                  backgroundColor: 'var(--accent-amber-soft)',
                  color: 'var(--accent-amber)',
                }}
              >
                <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" />
                <div>
                  <strong>Community Protection Rule:</strong> This shared project contains items from{' '}
                  {uniqueOwnerCount} unique owners. Shared projects can only be deleted by their
                  owner when they hold items from <code>&lt;= 1</code> unique owner.
                </div>
              </div>
            ) : null}

            {/* Contribute own item */}
            {user && (activeProject.visibility === 'shared' || user.id === activeProject.ownerId) ? (
              <div className="flex flex-col sm:flex-row gap-2 bg-[var(--bg-subtle)] p-3 rounded-xl">
                <select
                  value={addItemId || myItems[0]?.id || ''}
                  onChange={(e) => setAddItemId(e.target.value)}
                  className="bv-select text-xs flex-1"
                >
                  {myItems.length === 0 ? (
                    <option value="">Create a listing first to contribute</option>
                  ) : (
                    myItems.map((it) => (
                      <option key={it.id} value={it.id}>
                        {it.name} ({it.intent.replace('_', ' ')})
                      </option>
                    ))
                  )}
                </select>
                <button
                  type="button"
                  disabled={busy || myItems.length === 0}
                  onClick={() => {
                    const id = addItemId || myItems[0]?.id;
                    if (id) {
                      setAddItemId(id);
                      void api
                        .addProjectItem(activeProject.id, id)
                        .then(async () => {
                          await qc.invalidateQueries({ queryKey: ['project', activeProject.id] });
                          await qc.invalidateQueries({ queryKey: ['projects'] });
                          onNotify('success', 'Added item to project');
                        })
                        .catch((err) =>
                          onNotify(
                            'error',
                            'Could not add item',
                            err instanceof Error ? err.message : undefined
                          )
                        );
                    }
                  }}
                  className="bv-btn bv-btn-primary text-xs"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Add My Item</span>
                </button>
              </div>
            ) : null}

            {/* Project Items */}
            <div className="space-y-2.5">
              {projectItems.length === 0 ? (
                <p className="text-xs text-[var(--text-muted)] py-6 text-center">
                  No items in this project yet.
                </p>
              ) : (
                projectItems.map((item) => {
                  const canRemove =
                    user && (user.id === activeProject.ownerId || user.id === item.ownerId);
                  return (
                    <div
                      key={item.id}
                      className="rounded-xl border border-[var(--border-default)] p-3 flex items-center justify-between gap-3"
                    >
                      <div className="min-w-0">
                        <p className="text-sm font-bold text-[var(--text-primary)] truncate">
                          {item.name}
                        </p>
                        <p className="text-xs text-[var(--text-muted)]">
                          {item.intent.replace('_', ' ')} · {item.category} · Owner:{' '}
                          {item.ownerName}
                        </p>
                      </div>
                      {canRemove ? (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void handleRemoveItem(item.id)}
                          className="bv-btn bv-btn-ghost text-xs text-[var(--accent-rose)]"
                        >
                          Remove
                        </button>
                      ) : null}
                    </div>
                  );
                })
              )}
            </div>

            {/* Embedded Pool Lounge (Experiments UI) */}
            {experimentsMode ? (
              <div
                data-testid="project-pool-lounge"
                className="border-t border-[var(--border-default)] pt-4 space-y-2.5"
              >
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-[var(--text-muted)] inline-flex items-center gap-1.5">
                    <MessageSquare className="w-3.5 h-3.5 text-[var(--brand-primary)]" aria-hidden="true" />
                    <span>Pool Lounge &amp; Missing-Hop Callouts</span>
                  </h3>
                </div>
                <CommsThread
                  scope="project"
                  entityId={activeProject.id}
                  user={user}
                  onRequireAuth={onRequireAuth}
                  onOpenItem={onOpenItem}
                  onOpenTrade={onOpenTrade}
                  onNotify={onNotify}
                />
              </div>
            ) : null}

            {/* Owner External Community Bridges (Discord / Telegram / Webhook) */}
            {experimentsMode && isOwner ? (
              <div
                data-testid="project-bridges-section"
                className="border-t border-[var(--border-default)] pt-4 space-y-2.5"
              >
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-[var(--text-muted)] inline-flex items-center gap-1.5">
                    <Link2 className="w-3.5 h-3.5 text-[var(--accent-indigo)]" aria-hidden="true" />
                    <span>Community Chat Bridges (Discord / Telegram / Webhook)</span>
                  </h3>
                  <button
                    type="button"
                    onClick={() => setShowBridgeForm((s) => !s)}
                    className="bv-btn bv-btn-secondary text-[11px] py-1 px-2.5"
                  >
                    <Plus className="w-3 h-3" aria-hidden="true" />
                    <span>{showBridgeForm ? 'Hide' : 'Add Bridge'}</span>
                  </button>
                </div>

                {showBridgeForm ? (
                  <form
                    onSubmit={async (e) => {
                      e.preventDefault();
                      if (!bridgeLabel.trim() || !bridgeUrl.trim()) return;
                      setBusy(true);
                      try {
                        await api.createProjectBridge(activeProject.id, {
                          kind: bridgeKind,
                          label: bridgeLabel.trim(),
                          webhookUrl: bridgeUrl.trim(),
                          events: ['item_added', 'missing_hop', 'message'],
                        });
                        setBridgeLabel('');
                        setBridgeUrl('');
                        setShowBridgeForm(false);
                        await qc.invalidateQueries({ queryKey: ['project-bridges', activeProject.id] });
                        onNotify('success', 'Community bridge added');
                      } catch (err) {
                        onNotify('error', 'Could not add bridge', err instanceof Error ? err.message : undefined);
                      } finally {
                        setBusy(false);
                      }
                    }}
                    className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-subtle)]/50 p-3 space-y-2 text-xs"
                  >
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                      <select
                        value={bridgeKind}
                        onChange={(e) => setBridgeKind(e.target.value as ProjectBridgeKind)}
                        className="bv-select text-xs"
                      >
                        <option value="discord">Discord Webhook</option>
                        <option value="telegram">Telegram Webhook</option>
                        <option value="webhook">Generic JSON Webhook</option>
                      </select>
                      <input
                        type="text"
                        required
                        value={bridgeLabel}
                        onChange={(e) => setBridgeLabel(e.target.value)}
                        placeholder="Label (e.g. Synth Discord)"
                        className="bv-input text-xs sm:col-span-2"
                      />
                    </div>
                    <div className="flex gap-2">
                      <input
                        type="url"
                        required
                        value={bridgeUrl}
                        onChange={(e) => setBridgeUrl(e.target.value)}
                        placeholder="https://discord.com/api/webhooks/..."
                        className="bv-input text-xs flex-1"
                      />
                      <button type="submit" disabled={busy} className="bv-btn bv-btn-primary text-xs shrink-0">
                        Save Bridge
                      </button>
                    </div>
                  </form>
                ) : null}

                {(bridgesQuery.data?.bridges ?? []).length > 0 ? (
                  <div className="space-y-1.5">
                    {(bridgesQuery.data?.bridges ?? []).map((b) => (
                      <div
                        key={b.id}
                        className="rounded-xl border border-[var(--border-default)] px-3 py-2 flex items-center justify-between gap-2 text-xs"
                      >
                        <div className="min-w-0">
                          <span className="font-bold text-[var(--text-primary)]">{b.label}</span>
                          <span className="ml-2 text-[10px] uppercase font-semibold text-[var(--text-muted)]">
                            {b.kind}
                          </span>
                          {b.lastError ? (
                            <p className="text-[10px] text-[var(--accent-rose)] truncate">{b.lastError}</p>
                          ) : null}
                        </div>
                        <button
                          type="button"
                          onClick={async () => {
                            await api.deleteProjectBridge(activeProject.id, b.id);
                            void qc.invalidateQueries({ queryKey: ['project-bridges', activeProject.id] });
                            onNotify('info', 'Bridge removed');
                          }}
                          className="bv-btn bv-btn-ghost text-[11px] text-[var(--accent-rose)] py-1 px-2"
                        >
                          Remove
                        </button>
                      </div>
                    ))}
                  </div>
                ) : null}
              </div>
            ) : null}
          </>
        )}
      </div>
    </section>
  );
}
