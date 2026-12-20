import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowLeftRight,
  Check,
  Edit3,
  FolderKanban,
  Gift,
  Globe,
  Link2,
  Lock,
  MapPin,
  MessageSquare,
  PackagePlus,
  Plus,
  Search,
  Share2,
  ShieldAlert,
  Sparkles,
  Trash2,
  Users,
  Zap,
} from 'lucide-react';
import type { ProjectBridgeKind } from '../../core/comms/types';
import type { ItemIntent } from '../../core/domain/types';
import { CommsThread } from '../components/CommsThread';
import { ModalDialog } from '../components/ModalDialog';
import { TrustBadge } from '../components/TrustBadge';
import {
  api,
  ApiError,
  type ItemDTO,
  type ProjectDTO,
  type TraderFilterRef,
  type UserProfileDTO,
} from '../lib/api';
import { intentBadge } from './DiscoverView';

interface ProjectsViewProps {
  user: UserProfileDTO | null;
  experimentsMode?: boolean;
  initialProjectId?: string | null;
  onConsumeInitialProjectId?: () => void;
  onSelectProject?: (projectId: string | null) => void;
  onSelectTrader?: (trader: TraderFilterRef) => void;
  onSelectItem?: (item: ItemDTO) => void;
  onMakeOffer?: (item: ItemDTO) => void;
  onOpenItem?: (itemId: string) => void;
  onOpenTrade?: (tradeOfferId: string) => void;
  onFindMatches?: (item: ItemDTO) => void;
  onOpenCreateItem?: () => void;
  onOpenQuickList?: () => void;
  onRequireAuth: () => void;
  onNotify: (tone: 'success' | 'error' | 'info', title: string, detail?: string) => void;
}

type ProjectScopeFilter = 'all' | 'mine' | 'shared' | 'private';
type ProjectItemIntentFilter = 'all' | ItemIntent;
type ProjectItemDTO = ItemDTO & { addedByUserId?: string };

function formatRelativeDate(iso: string): string {
  const ms = Date.parse(iso);
  if (Number.isNaN(ms)) return '';
  const diffSec = Math.max(0, Math.floor((Date.now() - ms) / 1000));
  if (diffSec < 60) return 'Updated just now';
  const mins = Math.floor(diffSec / 60);
  if (mins < 60) return `Updated ${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `Updated ${hrs}h ago`;
  const days = Math.floor(hrs / 24);
  if (days < 30) return `Updated ${days}d ago`;
  return `Updated ${new Date(ms).toLocaleDateString()}`;
}

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0] ?? ''}${parts[parts.length - 1]?.[0] ?? ''}`.toUpperCase();
}

function getLocationSummary(item: ItemDTO): string | null {
  if (item.itemKind === 'digital') return 'Remote / Digital';
  const locs =
    item.locations && item.locations.length > 0
      ? item.locations
      : item.displayArea
        ? [{ displayArea: item.displayArea }]
        : [];
  if (locs.length === 0) return null;
  if (locs.length === 1) return locs[0].displayArea;
  return `${locs[0].displayArea} +${locs.length - 1} more`;
}

export function ProjectsView({
  user,
  experimentsMode = false,
  initialProjectId = null,
  onConsumeInitialProjectId,
  onSelectProject,
  onSelectTrader,
  onSelectItem,
  onMakeOffer,
  onOpenItem,
  onOpenTrade,
  onFindMatches,
  onOpenCreateItem,
  onOpenQuickList,
  onRequireAuth,
  onNotify,
}: ProjectsViewProps) {
  const qc = useQueryClient();

  const projectSearchId = useId();
  const itemSearchId = useId();
  const formHeadingId = useId();
  const formNameId = useId();
  const formNameErrorId = useId();
  const formDescId = useId();
  const visibilityLockHelpId = useId();
  const addItemsSearchId = useId();

  const formNameInputRef = useRef<HTMLInputElement>(null);
  const activeWorkspaceRef = useRef<HTMLDivElement>(null);

  const [selectedId, setSelectedId] = useState<string>(() => initialProjectId ?? '');
  const [projectSearch, setProjectSearch] = useState('');
  const [scopeFilter, setScopeFilter] = useState<ProjectScopeFilter>('all');
  const [itemSearch, setItemSearch] = useState('');
  const [intentFilter, setIntentFilter] = useState<ProjectItemIntentFilter>('all');

  // Create / Edit Project modal state
  const [formModalMode, setFormModalMode] = useState<'create' | 'edit' | null>(null);
  const [formName, setFormName] = useState('');
  const [formDescription, setFormDescription] = useState('');
  const [formVisibility, setFormVisibility] = useState<'private' | 'shared'>('shared');
  const [formNameTouched, setFormNameTouched] = useState(false);
  const [formNameError, setFormNameError] = useState<string | null>(null);
  const [savingProject, setSavingProject] = useState(false);

  // Add My Listings modal state
  const [addModalOpen, setAddModalOpen] = useState(false);
  const [addItemSearch, setAddItemSearch] = useState('');
  const [selectedAddItemIds, setSelectedAddItemIds] = useState<string[]>([]);
  const [addingItems, setAddingItems] = useState(false);

  // Delete confirmation modal state
  const [deleteModalOpen, setDeleteModalOpen] = useState(false);
  const [deletingProject, setDeletingProject] = useState(false);

  // Per-item removal and share link feedback
  const [removingItemId, setRemovingItemId] = useState<string | null>(null);
  const [copiedProjectId, setCopiedProjectId] = useState<string | null>(null);

  // Experimental community bridges state
  const [bridgeKind, setBridgeKind] = useState<ProjectBridgeKind>('discord');
  const [bridgeLabel, setBridgeLabel] = useState('');
  const [bridgeUrl, setBridgeUrl] = useState('');
  const [showBridgeForm, setShowBridgeForm] = useState(false);
  const [bridgeBusy, setBridgeBusy] = useState(false);

  useEffect(() => {
    if (initialProjectId) {
      setSelectedId(initialProjectId);
    }
  }, [initialProjectId]);

  useEffect(() => {
    if (!user && (scopeFilter === 'mine' || scopeFilter === 'private')) {
      setScopeFilter('all');
    }
  }, [user, scopeFilter]);

  const projectsQuery = useQuery({
    queryKey: ['projects', user?.id ?? 'anon'],
    queryFn: () => api.listProjects(),
  });

  const projects = projectsQuery.data?.projects ?? [];

  const scopeCounts = useMemo(() => {
    const mine = user
      ? projects.filter((p) => p.ownerId === user.id || p.contributedByMe).length
      : 0;
    const shared = projects.filter((p) => p.visibility === 'shared').length;
    const priv = user ? projects.filter((p) => p.visibility === 'private').length : 0;
    return { all: projects.length, mine, shared, private: priv };
  }, [projects, user]);

  const filteredProjects = useMemo(() => {
    const q = projectSearch.trim().toLowerCase();
    return projects.filter((p) => {
      if (scopeFilter === 'mine' && (!user || (p.ownerId !== user.id && !p.contributedByMe))) {
        return false;
      }
      if (scopeFilter === 'shared' && p.visibility !== 'shared') return false;
      if (scopeFilter === 'private' && p.visibility !== 'private') return false;
      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q) ||
        p.description.toLowerCase().includes(q) ||
        (p.ownerName ?? '').toLowerCase().includes(q)
      );
    });
  }, [projects, projectSearch, scopeFilter, user]);

  const activeProjectId = useMemo(() => {
    if (selectedId && projects.some((p) => p.id === selectedId)) {
      return selectedId;
    }
    if (initialProjectId && projects.some((p) => p.id === initialProjectId)) {
      return initialProjectId;
    }
    return filteredProjects[0]?.id ?? projects[0]?.id ?? '';
  }, [selectedId, initialProjectId, projects, filteredProjects]);

  const projectDetailQuery = useQuery({
    queryKey: ['project', activeProjectId, user?.id ?? 'anon'],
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

  const projectItems: ProjectItemDTO[] = activeProject?.items ?? [];

  const uniqueOwnerCount =
    activeProject?.uniqueOwnerCount ?? new Set(projectItems.map((i) => i.ownerId)).size;
  const blockedByMultiOwnerRule =
    activeProject?.visibility === 'shared' && uniqueOwnerCount > 1;
  const isProjectOwner = Boolean(user && activeProject && user.id === activeProject.ownerId);
  const canContribute = Boolean(
    user &&
      activeProject &&
      (activeProject.visibility === 'shared' || user.id === activeProject.ownerId)
  );

  useEffect(() => {
    if (!initialProjectId || projects.length === 0) return;
    if (projects.some((p) => p.id === initialProjectId)) {
      setSelectedId(initialProjectId);
      onConsumeInitialProjectId?.();
    }
  }, [initialProjectId, projects, onConsumeInitialProjectId]);

  const bridgesQuery = useQuery({
    queryKey: ['project-bridges', activeProject?.id],
    queryFn: () => api.listProjectBridges(activeProject!.id),
    enabled: Boolean(experimentsMode && isProjectOwner && activeProject?.id),
  });

  const poolCounts = useMemo(() => {
    let offers = 0;
    let wants = 0;
    let gifts = 0;
    for (const it of projectItems) {
      if (it.intent === 'offer_trade') offers += 1;
      else if (it.intent === 'want') wants += 1;
      else if (it.intent === 'offer_gift') gifts += 1;
    }
    return {
      total: projectItems.length,
      offers,
      wants,
      gifts,
    };
  }, [projectItems]);

  const contributors = useMemo(() => {
    const map = new Map<
      string,
      { id: string; name: string; ratingAvg: number; tradesCompleted: number; count: number }
    >();
    for (const it of projectItems) {
      const existing = map.get(it.ownerId);
      if (existing) {
        existing.count += 1;
      } else {
        map.set(it.ownerId, {
          id: it.ownerId,
          name: it.ownerName,
          ratingAvg: it.ownerRatingAvg,
          tradesCompleted: it.ownerTradesCompleted,
          count: 1,
        });
      }
    }
    return Array.from(map.values()).sort((a, b) => b.count - a.count);
  }, [projectItems]);

  const filteredProjectItems = useMemo(() => {
    const q = itemSearch.trim().toLowerCase();
    return projectItems.filter((it) => {
      if (intentFilter !== 'all' && it.intent !== intentFilter) return false;
      if (!q) return true;
      return (
        it.name.toLowerCase().includes(q) ||
        it.description.toLowerCase().includes(q) ||
        it.category.toLowerCase().includes(q) ||
        it.ownerName.toLowerCase().includes(q)
      );
    });
  }, [projectItems, intentFilter, itemSearch]);

  const myItems = myItemsQuery.data?.items ?? [];
  const eligibleMyItems = useMemo(() => {
    const existingIds = new Set(projectItems.map((it) => it.id));
    return myItems.filter((it) => !existingIds.has(it.id));
  }, [myItems, projectItems]);

  const filteredEligibleMyItems = useMemo(() => {
    const q = addItemSearch.trim().toLowerCase();
    if (!q) return eligibleMyItems;
    return eligibleMyItems.filter(
      (it) =>
        it.name.toLowerCase().includes(q) ||
        it.category.toLowerCase().includes(q) ||
        it.intent.replace('_', ' ').toLowerCase().includes(q)
    );
  }, [eligibleMyItems, addItemSearch]);

  function selectProject(id: string, opts?: { scrollToDetail?: boolean }) {
    setSelectedId(id);
    setItemSearch('');
    setIntentFilter('all');
    onSelectProject?.(id || null);

    if (
      opts?.scrollToDetail &&
      id &&
      typeof window !== 'undefined' &&
      window.matchMedia('(max-width: 63.999rem)').matches
    ) {
      const prefersReducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      window.requestAnimationFrame(() => {
        activeWorkspaceRef.current?.scrollIntoView({
          behavior: prefersReducedMotion ? 'auto' : 'smooth',
          block: 'start',
        });
      });
    }
  }

  function openCreateModal() {
    if (!user) {
      onRequireAuth();
      return;
    }
    setFormName('');
    setFormDescription('');
    setFormVisibility('shared');
    setFormNameTouched(false);
    setFormNameError(null);
    setFormModalMode('create');
  }

  function openEditModal() {
    if (!user || !activeProject) return;
    setFormName(activeProject.name);
    setFormDescription(activeProject.description);
    setFormVisibility(activeProject.visibility);
    setFormNameTouched(false);
    setFormNameError(null);
    setFormModalMode('edit');
  }

  function validateProjectName(value: string): string | null {
    const trimmed = value.trim();
    if (!trimmed) return 'Please enter a project.';
    if (trimmed.length > 120) return 'Project must be 120 characters or fewer.';
    return null;
  }

  async function handleSubmitProjectForm(e: React.FormEvent) {
    e.preventDefault();
    if (!user || !formModalMode) return;
    const err = validateProjectName(formName);
    setFormNameTouched(true);
    setFormNameError(err);
    if (err) {
      formNameInputRef.current?.focus();
      return;
    }

    setSavingProject(true);
    try {
      if (formModalMode === 'create') {
        const res = await api.createProject({
          name: formName.trim(),
          description: formDescription.trim(),
          visibility: formVisibility,
        });
        setFormModalMode(null);
        setScopeFilter('all');
        setProjectSearch('');
        selectProject(res.project.id);
        await qc.invalidateQueries({ queryKey: ['projects'] });
        onNotify('success', 'Project created', res.project.name);
      } else if (activeProject) {
        const res = await api.updateProject(activeProject.id, {
          name: formName.trim(),
          description: formDescription.trim(),
          visibility: formVisibility,
        });
        setFormModalMode(null);
        await Promise.all([
          qc.invalidateQueries({ queryKey: ['projects'] }),
          qc.invalidateQueries({ queryKey: ['project', activeProject.id] }),
        ]);
        onNotify('success', 'Project updated', res.project.name);
      }
    } catch (error) {
      onNotify(
        'error',
        formModalMode === 'create' ? 'Failed to create project' : 'Failed to update project',
        error instanceof Error ? error.message : undefined
      );
    } finally {
      setSavingProject(false);
    }
  }

  function openAddItemsModal() {
    if (!user) {
      onRequireAuth();
      return;
    }
    setAddItemSearch('');
    setSelectedAddItemIds([]);
    setAddModalOpen(true);
  }

  function toggleAddItemId(itemId: string) {
    setSelectedAddItemIds((prev) =>
      prev.includes(itemId) ? prev.filter((id) => id !== itemId) : [...prev, itemId]
    );
  }

  async function handleConfirmAddItems(e: React.FormEvent) {
    e.preventDefault();
    if (!user || !activeProject || selectedAddItemIds.length === 0) return;
    setAddingItems(true);
    let added = 0;
    let firstError: string | undefined;
    try {
      for (const itemId of selectedAddItemIds) {
        try {
          await api.addProjectItem(activeProject.id, itemId);
          added += 1;
        } catch (err) {
          if (!firstError && err instanceof Error) {
            firstError = err.message;
          }
        }
      }
      await Promise.all([
        qc.invalidateQueries({ queryKey: ['project', activeProject.id] }),
        qc.invalidateQueries({ queryKey: ['projects'] }),
      ]);
      if (added > 0) {
        onNotify(
          'success',
          `Added ${added} listing${added === 1 ? '' : 's'}`,
          `Added to ${activeProject.name}`
        );
        setAddModalOpen(false);
        setSelectedAddItemIds([]);
      } else {
        onNotify('error', 'Could not add listings', firstError);
      }
    } finally {
      setAddingItems(false);
    }
  }

  async function handleRemoveItem(item: ProjectItemDTO) {
    if (!activeProject) return;
    setRemovingItemId(item.id);
    try {
      await api.removeProjectItem(activeProject.id, item.id);
      await Promise.all([
        qc.invalidateQueries({ queryKey: ['project', activeProject.id] }),
        qc.invalidateQueries({ queryKey: ['projects'] }),
      ]);
      onNotify('info', 'Removed from project', item.name);
    } catch (err) {
      onNotify('error', 'Could not remove listing', err instanceof Error ? err.message : undefined);
    } finally {
      setRemovingItemId(null);
    }
  }

  async function handleConfirmDeleteProject() {
    if (!activeProject) return;
    setDeletingProject(true);
    const deletingName = activeProject.name;
    try {
      await api.deleteProject(activeProject.id);
      setDeleteModalOpen(false);
      selectProject('');
      await qc.invalidateQueries({ queryKey: ['projects'] });
      onNotify('success', 'Project deleted', deletingName);
    } catch (err) {
      const detail =
        err instanceof ApiError
          ? err.message
          : 'Shared projects with items from >1 unique owner cannot be deleted.';
      onNotify('error', 'Deletion blocked by guard', detail);
    } finally {
      setDeletingProject(false);
    }
  }

  async function handleShareProject() {
    if (!activeProject) return;
    const shareUrl = `${window.location.origin}/?project=${encodeURIComponent(activeProject.id)}`;
    const isCoarse =
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(pointer: coarse)').matches;

    if (isCoarse && typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
      try {
        await navigator.share({
          title: activeProject.name,
          text: activeProject.description || `Check out ${activeProject.name} on BarterVerse`,
          url: shareUrl,
        });
        return;
      } catch (err) {
        if (err instanceof Error && err.name === 'AbortError') return;
      }
    }

    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopiedProjectId(activeProject.id);
      setTimeout(() => {
        setCopiedProjectId((cur) => (cur === activeProject.id ? null : cur));
      }, 2200);
      onNotify('success', 'Project link copied', activeProject.name);
    } catch {
      onNotify('info', 'Share link', shareUrl);
    }
  }

  return (
    <section className="space-y-5">
      {/* Top workspace header */}
      <div className="bv-card p-4 sm:p-5 flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-1 min-w-0">
          <h1 className="text-xl sm:text-2xl font-extrabold text-[var(--text-primary)] inline-flex items-center gap-2.5 m-0">
            <FolderKanban className="w-6 h-6 text-[var(--brand-primary)] shrink-0" aria-hidden="true" />
            <span>Projects &amp; Community Pools</span>
          </h1>
          <p className="text-xs sm:text-sm text-[var(--text-secondary)]">
            Organize private swap collections or collaborate in open community pools around shared goals.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={openCreateModal}
            data-testid="new-project-button"
            className="bv-btn bv-btn-primary text-xs"
          >
            <Plus className="w-3.5 h-3.5" aria-hidden="true" />
            <span>New Project</span>
          </button>
        </div>
      </div>

      {/* Main 2-column workspace */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Left: Searchable & filterable project directory */}
        <aside aria-label="Project directory" className="lg:col-span-4 bv-card p-4 space-y-3 min-w-0">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-bold text-[var(--text-primary)]">
              Directory ({projects.length})
            </h2>
            {!user ? (
              <button
                type="button"
                onClick={onRequireAuth}
                className="bv-btn bv-btn-ghost text-[11px] py-1 px-2 text-[var(--brand-primary)]"
              >
                Sign in for private
              </button>
            ) : null}
          </div>

          <search className="space-y-2.5">
            <div>
              <label htmlFor={projectSearchId} className="visually-hidden">
                Search projects
              </label>
              <div className="relative">
                <Search
                  className="w-3.5 h-3.5 text-[var(--text-muted)] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                  aria-hidden="true"
                />
                <input
                  id={projectSearchId}
                  name="projectSearch"
                  type="search"
                  value={projectSearch}
                  onChange={(e) => setProjectSearch(e.target.value)}
                  placeholder="Filter pools by title or alias…"
                  autoCorrect="off"
                  spellCheck={false}
                  data-testid="projects-search-input"
                  className="bv-input text-xs pl-8"
                />
              </div>
            </div>

            <div className="bv-pill-row" role="group" aria-label="Filter projects by visibility">
              {(
                [
                  { id: 'all', label: `All (${scopeCounts.all})`, show: true },
                  { id: 'mine', label: `Mine (${scopeCounts.mine})`, show: Boolean(user) },
                  { id: 'shared', label: `Shared (${scopeCounts.shared})`, show: true },
                  { id: 'private', label: `Private (${scopeCounts.private})`, show: Boolean(user) },
                ] as const
              )
                .filter((opt) => opt.show)
                .map((opt) => {
                  const pressed = scopeFilter === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      aria-pressed={pressed}
                      onClick={() => setScopeFilter(opt.id)}
                      className={`bv-btn text-[11px] py-1 px-2.5 rounded-full ${
                        pressed
                          ? 'bg-[var(--brand-soft)] text-[var(--brand-soft-fg)] border-[var(--brand-primary)]'
                          : 'bv-btn-secondary'
                      }`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
            </div>
          </search>

          {projectsQuery.isLoading ? (
            <div className="space-y-2" aria-busy="true" aria-label="Loading projects">
              {[0, 1, 2].map((n) => (
                <div
                  key={n}
                  className="h-16 rounded-xl bg-[var(--bg-subtle)] animate-pulse border border-[var(--border-default)]"
                />
              ))}
            </div>
          ) : filteredProjects.length === 0 ? (
            <div className="rounded-xl border border-dashed border-[var(--border-strong)] p-5 text-center space-y-2.5">
              <p className="text-xs text-[var(--text-muted)]">
                {projects.length === 0
                  ? 'No projects yet. Start a collection or community swap pool.'
                  : 'No projects match your current filter.'}
              </p>
              {projects.length > 0 ? (
                <button
                  type="button"
                  onClick={() => {
                    setProjectSearch('');
                    setScopeFilter('all');
                  }}
                  className="bv-btn bv-btn-secondary text-xs py-1.5 px-3"
                >
                  Reset filters
                </button>
              ) : (
                <button
                  type="button"
                  onClick={openCreateModal}
                  className="bv-btn bv-btn-primary text-xs py-1.5 px-3"
                >
                  <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Create First Project</span>
                </button>
              )}
            </div>
          ) : (
            <ul className="bv-project-list-scroll space-y-2 m-0 p-0 list-none">
              {filteredProjects.map((p) => {
                const selected = activeProjectId === p.id;
                const isMine = user?.id === p.ownerId;
                const previews = p.previewImageUrls ?? [];
                const itemCount = p.itemCount ?? 0;
                const ownerCount = p.uniqueOwnerCount ?? 0;
                return (
                  <li key={p.id}>
                    <button
                      type="button"
                      onClick={() => selectProject(p.id, { scrollToDetail: true })}
                      aria-current={selected ? 'true' : undefined}
                      data-testid={`project-nav-item-${p.id}`}
                      className={`w-full text-left rounded-xl px-3 py-2.5 border transition cursor-pointer flex items-start justify-between gap-2.5 ${
                        selected
                          ? 'border-[var(--brand-primary)] bg-[color-mix(in_srgb,var(--brand-soft)_55%,var(--bg-surface))] shadow-sm'
                          : 'border-[var(--border-default)] bg-[var(--bg-surface)] hover:bg-[var(--bg-subtle)]'
                      }`}
                    >
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex items-center gap-1.5 min-w-0">
                          {p.visibility === 'shared' ? (
                            <Globe
                              className="w-3.5 h-3.5 text-[var(--brand-primary)] shrink-0"
                              aria-hidden="true"
                            />
                          ) : (
                            <Lock
                              className="w-3.5 h-3.5 text-[var(--text-muted)] shrink-0"
                              aria-hidden="true"
                            />
                          )}
                          <span className="text-xs font-bold text-[var(--text-primary)] truncate">
                            {p.name}
                          </span>
                        </div>

                        <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-[var(--text-muted)]">
                          <span>{p.visibility === 'shared' ? 'Shared pool' : 'Private'}</span>
                          <span aria-hidden="true">·</span>
                          <span>
                            {itemCount} {itemCount === 1 ? 'listing' : 'listings'}
                          </span>
                          {p.visibility === 'shared' && ownerCount > 1 ? (
                            <>
                              <span aria-hidden="true">·</span>
                              <span>{ownerCount} traders</span>
                            </>
                          ) : null}
                        </div>

                        <div className="flex flex-wrap items-center gap-1.5">
                          {isMine ? (
                            <span
                              className="rounded-full px-1.5 py-0.5 text-[10px] font-bold"
                              style={{
                                backgroundColor: 'var(--brand-soft)',
                                color: 'var(--brand-soft-fg)',
                              }}
                            >
                              Owner
                            </span>
                          ) : p.contributedByMe ? (
                            <span
                              className="rounded-full px-1.5 py-0.5 text-[10px] font-bold"
                              style={{
                                backgroundColor: 'var(--accent-indigo-soft)',
                                color: 'var(--accent-indigo)',
                              }}
                            >
                              Contributing
                            </span>
                          ) : p.ownerName ? (
                            <span className="text-[10px] text-[var(--text-muted)] truncate">
                              by {p.ownerName}
                            </span>
                          ) : null}
                        </div>
                      </div>

                      {previews.length > 0 ? (
                        <div className="flex -space-x-2 shrink-0 pt-0.5" aria-hidden="true">
                          {previews.map((url) => (
                            <img
                              key={url}
                              src={url}
                              alt=""
                              className="w-7 h-7 rounded-lg object-cover border border-[var(--bg-surface)] bg-[var(--bg-subtle)]"
                            />
                          ))}
                        </div>
                      ) : null}
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </aside>

        {/* Right: Active Project Workspace */}
        <div
          ref={activeWorkspaceRef}
          className="lg:col-span-8 bv-card p-4 sm:p-5 space-y-4 min-w-0 scroll-mt-20"
        >
          {!activeProject ? (
            <div className="py-12 px-4 text-center space-y-3">
              <FolderKanban
                className="w-10 h-10 text-[var(--text-muted)] mx-auto"
                aria-hidden="true"
              />
              <div className="space-y-1">
                <h2 className="text-base font-bold text-[var(--text-primary)]">
                  Select or create a project
                </h2>
                <p className="text-xs text-[var(--text-muted)] max-w-md mx-auto">
                  Group your own offers and wants into private bundles, or start a shared pool where local traders contribute gear toward a common project.
                </p>
              </div>
              <button
                type="button"
                onClick={openCreateModal}
                className="bv-btn bv-btn-primary text-xs"
              >
                <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Create Project</span>
              </button>
            </div>
          ) : (
            <>
              {/* Project Header */}
              <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[var(--border-default)] pb-4">
                <div className="space-y-1.5 min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="text-xl font-extrabold text-[var(--text-primary)] m-0 break-words min-w-0">
                      {activeProject.name}
                    </h2>
                    <span
                      className="inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-bold"
                      style={
                        activeProject.visibility === 'shared'
                          ? {
                              backgroundColor: 'var(--brand-soft)',
                              color: 'var(--brand-soft-fg)',
                            }
                          : {
                              backgroundColor: 'var(--bg-subtle)',
                              color: 'var(--text-secondary)',
                            }
                      }
                    >
                      {activeProject.visibility === 'shared' ? (
                        <Globe className="w-3 h-3" aria-hidden="true" />
                      ) : (
                        <Lock className="w-3 h-3" aria-hidden="true" />
                      )}
                      <span>
                        {activeProject.visibility === 'shared' ? 'Shared pool' : 'Private'}
                      </span>
                    </span>
                  </div>

                  {activeProject.description ? (
                    <p
                      data-testid="project-active-description"
                      className="text-xs sm:text-sm text-[var(--text-secondary)] leading-relaxed"
                    >
                      {activeProject.description}
                    </p>
                  ) : null}

                  <div className="flex flex-wrap items-center gap-2 text-[11px] text-[var(--text-muted)]">
                    <span>
                      Hosted by{' '}
                      {onSelectTrader && activeProject.ownerName ? (
                        <button
                          type="button"
                          onClick={() =>
                            onSelectTrader({
                              id: activeProject.ownerId,
                              name: activeProject.ownerName,
                            })
                          }
                          className="font-semibold text-[var(--text-primary)] hover:text-[var(--brand-primary)] underline underline-offset-2 bg-transparent border-0 p-0 cursor-pointer"
                        >
                          {activeProject.ownerName}
                        </button>
                      ) : (
                        <strong className="text-[var(--text-primary)]">
                          {activeProject.ownerName ?? 'Trader'}
                        </strong>
                      )}
                    </span>
                    {activeProject.updatedAt ? (
                      <>
                        <span aria-hidden="true">·</span>
                        <span>{formatRelativeDate(activeProject.updatedAt)}</span>
                      </>
                    ) : null}
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => void handleShareProject()}
                    data-testid="project-share-button"
                    aria-label={`Share ${activeProject.name}`}
                    className="bv-btn bv-btn-secondary text-xs py-1.5 px-2.5"
                  >
                    {copiedProjectId === activeProject.id ? (
                      <Check className="w-3.5 h-3.5 text-[var(--accent-emerald)]" aria-hidden="true" />
                    ) : (
                      <Share2 className="w-3.5 h-3.5" aria-hidden="true" />
                    )}
                    <span>{copiedProjectId === activeProject.id ? 'Copied' : 'Share'}</span>
                  </button>

                  {isProjectOwner ? (
                    <>
                      <button
                        type="button"
                        onClick={openEditModal}
                        data-testid="project-edit-button"
                        aria-label={`Edit ${activeProject.name}`}
                        className="bv-btn bv-btn-secondary text-xs py-1.5 px-2.5"
                      >
                        <Edit3 className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>Edit</span>
                      </button>
                      <button
                        type="button"
                        disabled={blockedByMultiOwnerRule}
                        onClick={() => setDeleteModalOpen(true)}
                        data-testid="project-delete-button"
                        aria-label={`Delete ${activeProject.name}`}
                        title={
                          blockedByMultiOwnerRule
                            ? 'Cannot delete shared project with items from >1 unique owner'
                            : 'Delete project'
                        }
                        className="bv-btn bv-btn-danger text-xs py-1.5 px-2.5"
                      >
                        <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>Delete</span>
                      </button>
                    </>
                  ) : null}
                </div>
              </div>

              {/* Community protection rule alert */}
              {blockedByMultiOwnerRule && isProjectOwner ? (
                <div
                  role="note"
                  className="rounded-xl p-3 text-xs flex items-start gap-2.5"
                  style={{
                    backgroundColor: 'var(--accent-amber-soft)',
                    color: 'var(--accent-amber)',
                  }}
                >
                  <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                  <div>
                    <strong>Community Protection Rule:</strong> This shared pool holds listings from{' '}
                    {uniqueOwnerCount} unique owners. Owners can only delete a shared pool or
                    switch it to private when it holds listings from at most 1 unique owner.
                  </div>
                </div>
              ) : null}

              {/* Pool Summary & Contributors */}
              <div className="rounded-xl bg-[var(--bg-subtle)] p-3.5 space-y-3">
                <div className="bv-pill-row">
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-[var(--bg-surface)] border border-[var(--border-default)] px-2.5 py-1 text-xs font-semibold text-[var(--text-primary)]">
                    <FolderKanban className="w-3.5 h-3.5 text-[var(--brand-primary)]" aria-hidden="true" />
                    <span>
                      {poolCounts.total} {poolCounts.total === 1 ? 'listing' : 'listings'}
                    </span>
                  </span>
                  {poolCounts.offers > 0 ? (
                    <span
                      className="inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-semibold"
                      style={{
                        backgroundColor: 'var(--brand-soft)',
                        color: 'var(--brand-soft-fg)',
                      }}
                    >
                      {poolCounts.offers} {poolCounts.offers === 1 ? 'Offer' : 'Offers'}
                    </span>
                  ) : null}
                  {poolCounts.wants > 0 ? (
                    <span
                      className="inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-semibold"
                      style={{
                        backgroundColor: 'var(--accent-indigo-soft)',
                        color: 'var(--accent-indigo)',
                      }}
                    >
                      {poolCounts.wants} {poolCounts.wants === 1 ? 'Want' : 'Wants'}
                    </span>
                  ) : null}
                  {poolCounts.gifts > 0 ? (
                    <span
                      className="inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-semibold"
                      style={{
                        backgroundColor: 'var(--accent-emerald-soft)',
                        color: 'var(--accent-emerald)',
                      }}
                    >
                      {poolCounts.gifts} {poolCounts.gifts === 1 ? 'Gift' : 'Gifts'}
                    </span>
                  ) : null}
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-[var(--bg-surface)] border border-[var(--border-default)] px-2.5 py-1 text-xs font-semibold text-[var(--text-secondary)]">
                    <Users className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>
                      {contributors.length}{' '}
                      {contributors.length === 1 ? 'contributor' : 'contributors'}
                    </span>
                  </span>
                </div>

                {contributors.length > 0 ? (
                  <div className="flex flex-wrap items-center gap-2 pt-1 border-t border-[var(--border-default)]">
                    <span className="text-[11px] font-semibold text-[var(--text-muted)]">
                      Contributors:
                    </span>
                    {contributors.map((c) => {
                      const label = `${c.name} (${c.count})`;
                      if (!onSelectTrader) {
                        return (
                          <span
                            key={c.id}
                            className="inline-flex items-center gap-1.5 rounded-full bg-[var(--bg-surface)] border border-[var(--border-default)] px-2 py-0.5 text-[11px] font-medium text-[var(--text-primary)]"
                          >
                            <span>{label}</span>
                          </span>
                        );
                      }
                      return (
                        <button
                          key={c.id}
                          type="button"
                          onClick={() =>
                            onSelectTrader({
                              id: c.id,
                              name: c.name,
                              ratingAvg: c.ratingAvg,
                              tradesCompleted: c.tradesCompleted,
                            })
                          }
                          className="inline-flex items-center gap-1.5 rounded-full bg-[var(--bg-surface)] border border-[var(--border-default)] hover:border-[var(--brand-primary)] px-2 py-0.5 text-[11px] font-medium text-[var(--text-primary)] transition cursor-pointer"
                        >
                          <span
                            className="w-4 h-4 rounded-full inline-flex items-center justify-center text-[9px] font-bold"
                            style={{
                              backgroundColor: 'var(--brand-soft)',
                              color: 'var(--brand-soft-fg)',
                            }}
                            aria-hidden="true"
                          >
                            {getInitials(c.name)}
                          </span>
                          <span>{c.name}</span>
                          <span className="text-[var(--text-muted)]">({c.count})</span>
                        </button>
                      );
                    })}
                  </div>
                ) : null}
              </div>

              {/* Listings Toolbar */}
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h3 className="text-sm font-bold text-[var(--text-primary)] m-0">
                  Listings in this project ({projectItems.length})
                </h3>

                {canContribute ? (
                  <button
                    type="button"
                    onClick={openAddItemsModal}
                    data-testid="project-add-listings-button"
                    className="bv-btn bv-btn-primary text-xs py-1.5 px-3"
                  >
                    <PackagePlus className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Add My Listings</span>
                  </button>
                ) : !user && activeProject.visibility === 'shared' ? (
                  <button
                    type="button"
                    onClick={onRequireAuth}
                    className="bv-btn bv-btn-secondary text-xs py-1.5 px-3"
                  >
                    Sign in to contribute listings
                  </button>
                ) : null}
              </div>

              {/* In-project item filter bar */}
              {projectItems.length > 0 ? (
                <search className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                  <div className="bv-pill-row" role="group" aria-label="Filter project listings by intent">
                    {(
                      [
                        { id: 'all', label: `All (${poolCounts.total})` },
                        { id: 'offer_trade', label: `Offers (${poolCounts.offers})` },
                        { id: 'want', label: `Wants (${poolCounts.wants})` },
                        { id: 'offer_gift', label: `Gifts (${poolCounts.gifts})` },
                      ] as const
                    ).map((opt) => {
                      const pressed = intentFilter === opt.id;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          aria-pressed={pressed}
                          onClick={() => setIntentFilter(opt.id)}
                          className={`bv-btn text-[11px] py-1 px-2.5 rounded-full ${
                            pressed
                              ? 'bg-[var(--brand-soft)] text-[var(--brand-soft-fg)] border-[var(--brand-primary)]'
                              : 'bv-btn-secondary'
                          }`}
                        >
                          {opt.label}
                        </button>
                      );
                    })}
                  </div>

                  {projectItems.length >= 3 ? (
                    <div className="sm:w-56">
                      <label htmlFor={itemSearchId} className="visually-hidden">
                        Search listings in project
                      </label>
                      <input
                        id={itemSearchId}
                        name="projectItemSearch"
                        type="search"
                        value={itemSearch}
                        onChange={(e) => setItemSearch(e.target.value)}
                        placeholder="Search items in pool…"
                        autoCorrect="off"
                        spellCheck={false}
                        className="bv-input text-xs py-1.5"
                      />
                    </div>
                  ) : null}
                </search>
              ) : null}

              {/* Project Item Cards */}
              {projectDetailQuery.isLoading && !activeProject.items ? (
                <div className="bv-project-items-grid" aria-busy="true" aria-label="Loading listings">
                  {[0, 1].map((n) => (
                    <div
                      key={n}
                      className="h-32 rounded-xl bg-[var(--bg-subtle)] animate-pulse border border-[var(--border-default)]"
                    />
                  ))}
                </div>
              ) : projectItems.length === 0 ? (
                <div className="rounded-xl border border-dashed border-[var(--border-strong)] py-10 px-4 text-center space-y-3">
                  <p className="text-xs text-[var(--text-muted)]">
                    No listings in this project yet. Add existing offers or wants, or create a new listing.
                  </p>
                  <div className="flex flex-wrap items-center justify-center gap-2">
                    {canContribute ? (
                      <button
                        type="button"
                        onClick={openAddItemsModal}
                        className="bv-btn bv-btn-primary text-xs py-1.5 px-3"
                      >
                        <PackagePlus className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>Add My Listings</span>
                      </button>
                    ) : null}
                    {user && onOpenCreateItem ? (
                      <button
                        type="button"
                        onClick={onOpenCreateItem}
                        className="bv-btn bv-btn-secondary text-xs py-1.5 px-3"
                      >
                        <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>List Single Item</span>
                      </button>
                    ) : null}
                  </div>
                </div>
              ) : filteredProjectItems.length === 0 ? (
                <div className="rounded-xl border border-dashed border-[var(--border-strong)] py-8 px-4 text-center space-y-2">
                  <p className="text-xs text-[var(--text-muted)]">
                    No listings match your current filter.
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      setIntentFilter('all');
                      setItemSearch('');
                    }}
                    className="bv-btn bv-btn-secondary text-xs py-1.5 px-3"
                  >
                    Reset filters
                  </button>
                </div>
              ) : (
                <div className="bv-project-items-grid">
                  {filteredProjectItems.map((item) => {
                    const badge = intentBadge(item.intent);
                    const BadgeIcon = badge.Icon;
                    const coverUrl = item.imageUrls?.[0];
                    const locationLabel = getLocationSummary(item);
                    const isOwnItem = Boolean(user && user.id === item.ownerId);
                    const canRemove = Boolean(
                      user &&
                        (user.id === activeProject.ownerId ||
                          user.id === item.ownerId ||
                          user.id === item.addedByUserId)
                    );

                    return (
                      <article
                        key={item.id}
                        data-testid="project-item-card"
                        className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-3.5 flex flex-col justify-between gap-3 hover:border-[var(--border-strong)] hover:shadow-md transition min-w-0"
                      >
                        <div
                          onClick={(e) => {
                            if (!onSelectItem) return;
                            if ((e.target as HTMLElement).closest('button, a, input, label')) return;
                            onSelectItem(item);
                          }}
                          className={`space-y-2.5 min-w-0${onSelectItem ? ' cursor-pointer' : ''}`}
                        >
                          <div className="flex items-start gap-3 min-w-0">
                            {coverUrl ? (
                              <img
                                src={coverUrl}
                                alt={item.name}
                                className="w-16 h-16 rounded-lg object-cover border border-[var(--border-default)] bg-[var(--bg-subtle)] shrink-0"
                              />
                            ) : (
                              <div
                                className="w-16 h-16 rounded-lg flex items-center justify-center shrink-0 border border-[var(--border-default)]"
                                style={{ backgroundColor: badge.bg, color: badge.fg }}
                                aria-hidden="true"
                              >
                                <BadgeIcon className="w-6 h-6" />
                              </div>
                            )}

                            <div className="min-w-0 flex-1 space-y-1">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span
                                  className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-bold"
                                  style={{ backgroundColor: badge.bg, color: badge.fg }}
                                >
                                  <BadgeIcon className="w-3 h-3" aria-hidden="true" />
                                  <span>{badge.label}</span>
                                </span>
                                {item.status !== 'available' ? (
                                  <span className="rounded-full px-2 py-0.5 text-[10px] font-bold bg-[var(--accent-amber-soft)] text-[var(--accent-amber)]">
                                    {item.status === 'pending' ? 'In trade' : 'Traded'}
                                  </span>
                                ) : null}
                              </div>

                              {onSelectItem ? (
                                <button
                                  type="button"
                                  onClick={() => onSelectItem(item)}
                                  aria-label={`View details for ${item.name}`}
                                  className="text-left bg-transparent border-0 p-0 cursor-pointer block w-full"
                                >
                                  <h4 className="text-sm font-bold text-[var(--text-primary)] hover:text-[var(--brand-primary)] transition truncate m-0">
                                    {item.name}
                                  </h4>
                                </button>
                              ) : (
                                <h4 className="text-sm font-bold text-[var(--text-primary)] truncate m-0">
                                  {item.name}
                                </h4>
                              )}

                              <p className="text-[11px] text-[var(--text-muted)] truncate">
                                {item.category}
                              </p>
                            </div>
                          </div>

                          {item.description ? (
                            <p className="text-xs text-[var(--text-secondary)] bv-line-clamp-2 leading-relaxed">
                              {item.description}
                            </p>
                          ) : null}

                          {locationLabel ? (
                            <div className="flex items-center gap-1 text-[11px] text-[var(--text-muted)]">
                              <MapPin className="w-3 h-3 shrink-0" aria-hidden="true" />
                              <span className="truncate">{locationLabel}</span>
                            </div>
                          ) : null}
                        </div>

                        <div className="pt-2.5 border-t border-[var(--border-default)] flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-1.5 min-w-0">
                            {onSelectTrader ? (
                              <button
                                type="button"
                                onClick={() =>
                                  onSelectTrader({
                                    id: item.ownerId,
                                    name: item.ownerName,
                                    ratingAvg: item.ownerRatingAvg,
                                    tradesCompleted: item.ownerTradesCompleted,
                                  })
                                }
                                className="text-[11px] font-semibold text-[var(--text-primary)] hover:text-[var(--brand-primary)] truncate bg-transparent border-0 p-0 cursor-pointer"
                              >
                                {item.ownerName}
                              </button>
                            ) : (
                              <span className="text-[11px] font-semibold text-[var(--text-primary)] truncate">
                                {item.ownerName}
                              </span>
                            )}
                            {isOwnItem ? (
                              <span className="rounded-full px-1.5 py-0.5 text-[10px] font-bold bg-[var(--bg-subtle)] text-[var(--text-secondary)]">
                                You
                              </span>
                            ) : (
                              <TrustBadge
                                tradesCompleted={item.ownerTradesCompleted}
                                ratingAvg={item.ownerRatingAvg}
                                compact
                              />
                            )}
                          </div>

                          <div className="flex flex-wrap items-center gap-1 shrink-0">
                            {!isOwnItem && item.status === 'available' && onMakeOffer ? (
                              <button
                                type="button"
                                data-testid="project-card-make-offer-button"
                                onClick={() => onMakeOffer(item)}
                                aria-label={`${item.intent === 'offer_gift' ? 'Claim' : 'Propose trade on'} ${item.name}`}
                                title={item.intent === 'offer_gift' ? 'Claim' : 'Make Proposal'}
                                className="bv-btn bv-btn-primary h-7 w-7 p-0 justify-center"
                              >
                                {item.intent === 'offer_gift' ? (
                                  <Gift className="w-3.5 h-3.5" aria-hidden="true" />
                                ) : (
                                  <ArrowLeftRight className="w-3.5 h-3.5" aria-hidden="true" />
                                )}
                              </button>
                            ) : null}
                            {isOwnItem && item.status === 'available' && onFindMatches ? (
                              <button
                                type="button"
                                onClick={() => onFindMatches(item)}
                                aria-label={`Find matches for ${item.name}`}
                                title="Find matches"
                                className="bv-btn bv-btn-secondary h-7 w-7 p-0 justify-center text-[var(--brand-primary)]"
                              >
                                <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
                              </button>
                            ) : null}
                            {canRemove ? (
                              <button
                                type="button"
                                disabled={removingItemId === item.id}
                                onClick={() => void handleRemoveItem(item)}
                                aria-label={`Remove ${item.name} from project`}
                                title={removingItemId === item.id ? 'Removing…' : 'Remove from project'}
                                className="bv-btn bv-btn-ghost h-7 w-7 p-0 justify-center text-[var(--accent-rose)]"
                              >
                                <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                              </button>
                            ) : null}
                          </div>
                        </div>
                      </article>
                    );
                  })}
                </div>
              )}

              {/* Embedded Pool Lounge (Experiments UI) */}
              {experimentsMode ? (
                <div
                  data-testid="project-pool-lounge"
                  className="border-t border-[var(--border-default)] pt-4 mt-4 space-y-2.5"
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
              {experimentsMode && isProjectOwner ? (
                <div
                  data-testid="project-bridges-section"
                  className="border-t border-[var(--border-default)] pt-4 mt-4 space-y-2.5"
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
                        setBridgeBusy(true);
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
                          setBridgeBusy(false);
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
                        <button type="submit" disabled={bridgeBusy} className="bv-btn bv-btn-primary text-xs shrink-0">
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
      </div>

      {/* Create / Edit Project Modal */}
      <ModalDialog
        open={formModalMode !== null}
        onClose={() => {
          if (!savingProject) {
            setFormModalMode(null);
            setFormName('');
            setFormDescription('');
            setFormNameTouched(false);
            setFormNameError(null);
          }
        }}
        title={formModalMode === 'edit' ? 'Edit Project' : 'Create New Project'}
        subtitle={
          formModalMode === 'edit'
            ? 'Update the title, goal, or visibility of this swap collection.'
            : 'Bundle listings for yourself or open a shared swap pool for the community.'
        }
        size="md"
      >
        <form
          onSubmit={(e) => void handleSubmitProjectForm(e)}
          aria-labelledby={formHeadingId}
          noValidate
          data-testid="project-form-modal"
          className="space-y-4"
        >
          <span id={formHeadingId} className="visually-hidden">
            {formModalMode === 'edit' ? 'Edit Project Form' : 'Create Project Form'}
          </span>

          <div className="space-y-1">
            <label
              htmlFor={formNameId}
              className="block text-xs font-bold text-[var(--text-primary)]"
            >
              Project <span aria-hidden="true">*</span>
            </label>
            <input
              ref={formNameInputRef}
              id={formNameId}
              name="projectName"
              type="text"
              required
              maxLength={120}
              value={formName}
              aria-invalid={formNameTouched && formNameError ? 'true' : undefined}
              aria-describedby={formNameTouched && formNameError ? formNameErrorId : undefined}
              onChange={(e) => {
                const next = e.target.value;
                setFormName(next);
                if (formNameError) {
                  setFormNameError(validateProjectName(next));
                }
              }}
              onBlur={() => {
                setFormNameTouched(true);
                setFormNameError(validateProjectName(formName));
              }}
              placeholder="e.g. Neighborhood Tool Share"
              className="bv-input text-sm"
            />
            {formNameTouched && formNameError ? (
              <p
                id={formNameErrorId}
                role="alert"
                className="text-xs font-medium text-[var(--accent-rose)] m-0"
              >
                {formNameError}
              </p>
            ) : null}
          </div>

          <div className="space-y-1">
            <label
              htmlFor={formDescId}
              className="block text-xs font-bold text-[var(--text-primary)]"
            >
              Goal or description
            </label>
            <textarea
              id={formDescId}
              name="projectDescription"
              rows={3}
              maxLength={2000}
              value={formDescription}
              onChange={(e) => setFormDescription(e.target.value)}
              placeholder="Describe the theme, location area, or what members are swapping…"
              className="bv-textarea text-sm"
            />
          </div>

          <fieldset className="space-y-2 border-0 p-0 m-0">
            <legend className="text-xs font-bold text-[var(--text-primary)] mb-1">
              Visibility
            </legend>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <label
                className={`rounded-xl border p-3 flex items-start gap-2.5 cursor-pointer transition ${
                  formVisibility === 'shared'
                    ? 'border-[var(--brand-primary)] bg-[color-mix(in_srgb,var(--brand-soft)_45%,var(--bg-surface))]'
                    : 'border-[var(--border-default)] bg-[var(--bg-surface)] hover:bg-[var(--bg-subtle)]'
                }`}
              >
                <input
                  type="radio"
                  name="visibility"
                  value="shared"
                  checked={formVisibility === 'shared'}
                  onChange={() => setFormVisibility('shared')}
                  className="mt-0.5 shrink-0"
                />
                <span className="space-y-0.5">
                  <span className="flex items-center gap-1.5 text-xs font-bold text-[var(--text-primary)]">
                    <Globe className="w-3.5 h-3.5 text-[var(--brand-primary)]" aria-hidden="true" />
                    <span>Shared pool</span>
                  </span>
                  <span className="block text-[11px] text-[var(--text-muted)]">
                    Anyone can browse and contribute their own listings.
                  </span>
                </span>
              </label>

              {(() => {
                const lockPrivate =
                  formModalMode === 'edit' && Boolean(blockedByMultiOwnerRule);
                return (
                  <label
                    className={`rounded-xl border p-3 flex items-start gap-2.5 transition ${
                      lockPrivate ? 'opacity-60 cursor-not-allowed' : 'cursor-pointer'
                    } ${
                      formVisibility === 'private'
                        ? 'border-[var(--brand-primary)] bg-[color-mix(in_srgb,var(--brand-soft)_45%,var(--bg-surface))]'
                        : 'border-[var(--border-default)] bg-[var(--bg-surface)] hover:bg-[var(--bg-subtle)]'
                    }`}
                  >
                    <input
                      type="radio"
                      name="visibility"
                      value="private"
                      disabled={lockPrivate}
                      aria-describedby={lockPrivate ? visibilityLockHelpId : undefined}
                      checked={formVisibility === 'private'}
                      onChange={() => setFormVisibility('private')}
                      className="mt-0.5 shrink-0"
                    />
                    <span className="space-y-0.5">
                      <span className="flex items-center gap-1.5 text-xs font-bold text-[var(--text-primary)]">
                        <Lock className="w-3.5 h-3.5 text-[var(--text-muted)]" aria-hidden="true" />
                        <span>Private</span>
                      </span>
                      <span className="block text-[11px] text-[var(--text-muted)]">
                        Only visible to you for personal swap planning.
                      </span>
                    </span>
                  </label>
                );
              })()}
            </div>
            {formModalMode === 'edit' && blockedByMultiOwnerRule ? (
              <p
                id={visibilityLockHelpId}
                className="text-[11px] text-[var(--accent-amber)] m-0"
              >
                Shared pools with items from multiple owners cannot be switched to private.
              </p>
            ) : null}
          </fieldset>

          <div className="flex justify-end gap-2 pt-2 border-t border-[var(--border-default)]">
            <button
              type="button"
              disabled={savingProject}
              onClick={() => setFormModalMode(null)}
              className="bv-btn bv-btn-secondary text-xs"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={savingProject}
              data-testid="project-form-submit"
              className="bv-btn bv-btn-primary text-xs"
            >
              {savingProject
                ? 'Saving…'
                : formModalMode === 'edit'
                  ? 'Save Changes'
                  : 'Create Project'}
            </button>
          </div>
        </form>
      </ModalDialog>

      {/* Add My Listings Modal */}
      <ModalDialog
        open={addModalOpen}
        onClose={() => {
          if (!addingItems) setAddModalOpen(false);
        }}
        title="Add Listings to Project"
        subtitle={activeProject ? `Choose listings to add to "${activeProject.name}"` : undefined}
        size="md"
      >
        <form
          onSubmit={(e) => void handleConfirmAddItems(e)}
          data-testid="project-add-items-modal"
          className="space-y-4"
        >
          {myItemsQuery.isLoading ? (
            <div className="py-6 text-center text-xs text-[var(--text-muted)]">
              Loading your listings…
            </div>
          ) : myItemsQuery.isError ? (
            <div className="rounded-xl border border-[var(--accent-rose)]/40 bg-[var(--accent-rose-soft)] p-4 text-center space-y-2">
              <p className="text-xs text-[var(--accent-rose)]">
                Could not load your listings right now.
              </p>
              <button
                type="button"
                onClick={() => void myItemsQuery.refetch()}
                className="bv-btn bv-btn-secondary text-xs py-1 px-3"
              >
                Retry
              </button>
            </div>
          ) : eligibleMyItems.length === 0 ? (
            <div className="rounded-xl border border-dashed border-[var(--border-strong)] p-6 text-center space-y-3">
              <p className="text-xs text-[var(--text-secondary)]">
                {myItems.length === 0
                  ? 'You do not have any listings yet. Create one first to add it here.'
                  : 'All of your current listings are already in this project.'}
              </p>
              <div className="flex flex-wrap items-center justify-center gap-2">
                {onOpenCreateItem ? (
                  <button
                    type="button"
                    onClick={() => {
                      setAddModalOpen(false);
                      onOpenCreateItem();
                    }}
                    className="bv-btn bv-btn-primary text-xs"
                  >
                    <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>List Single Item</span>
                  </button>
                ) : null}
                {onOpenQuickList ? (
                  <button
                    type="button"
                    onClick={() => {
                      setAddModalOpen(false);
                      onOpenQuickList();
                    }}
                    className="bv-btn bv-btn-secondary text-xs"
                  >
                    <Zap className="w-3.5 h-3.5 text-[var(--brand-primary)]" aria-hidden="true" />
                    <span>Quick-List with AI</span>
                  </button>
                ) : null}
              </div>
            </div>
          ) : (
            <>
              <div>
                <label htmlFor={addItemsSearchId} className="visually-hidden">
                  Filter your listings
                </label>
                <input
                  id={addItemsSearchId}
                  name="addItemsSearch"
                  type="search"
                  value={addItemSearch}
                  onChange={(e) => setAddItemSearch(e.target.value)}
                  placeholder="Filter your listings by title or category…"
                  autoCorrect="off"
                  spellCheck={false}
                  className="bv-input text-xs"
                />
              </div>

              <div className="max-h-72 overflow-y-auto space-y-2 pr-1">
                {filteredEligibleMyItems.length === 0 ? (
                  <p className="text-xs text-[var(--text-muted)] text-center py-4">
                    No eligible listings match "{addItemSearch}".
                  </p>
                ) : (
                  filteredEligibleMyItems.map((it) => {
                    const checked = selectedAddItemIds.includes(it.id);
                    const badge = intentBadge(it.intent);
                    const checkboxId = `add-proj-item-${it.id}`;
                    return (
                      <label
                        key={it.id}
                        htmlFor={checkboxId}
                        className={`rounded-xl border p-2.5 flex items-center gap-3 cursor-pointer transition ${
                          checked
                            ? 'border-[var(--brand-primary)] bg-[color-mix(in_srgb,var(--brand-soft)_45%,var(--bg-surface))]'
                            : 'border-[var(--border-default)] bg-[var(--bg-surface)] hover:bg-[var(--bg-subtle)]'
                        }`}
                      >
                        <input
                          id={checkboxId}
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleAddItemId(it.id)}
                          className="shrink-0"
                        />
                        {it.imageUrls?.[0] ? (
                          <img
                            src={it.imageUrls[0]}
                            alt=""
                            className="w-10 h-10 rounded-lg object-cover border border-[var(--border-default)] shrink-0"
                          />
                        ) : null}
                        <div className="min-w-0 flex-1">
                          <p className="text-xs font-bold text-[var(--text-primary)] truncate">
                            {it.name}
                          </p>
                          <p className="text-[11px] text-[var(--text-muted)] truncate">
                            {badge.label} · {it.category}
                          </p>
                        </div>
                      </label>
                    );
                  })
                )}
              </div>

              <div className="flex items-center justify-between gap-2 pt-2 border-t border-[var(--border-default)]">
                <span className="text-xs text-[var(--text-muted)]">
                  {selectedAddItemIds.length} selected
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={addingItems}
                    onClick={() => setAddModalOpen(false)}
                    className="bv-btn bv-btn-secondary text-xs"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={addingItems || selectedAddItemIds.length === 0}
                    data-testid="project-add-items-submit"
                    className="bv-btn bv-btn-primary text-xs"
                  >
                    {addingItems
                      ? 'Adding…'
                      : `Add ${selectedAddItemIds.length || ''} Listing${
                          selectedAddItemIds.length === 1 ? '' : 's'
                        }`}
                  </button>
                </div>
              </div>
            </>
          )}
        </form>
      </ModalDialog>

      {/* Delete Project Confirmation Modal */}
      <ModalDialog
        open={deleteModalOpen && Boolean(activeProject)}
        onClose={() => {
          if (!deletingProject) setDeleteModalOpen(false);
        }}
        title="Delete Project"
        size="sm"
      >
        <div data-testid="project-delete-modal" className="space-y-4">
          <p className="text-xs sm:text-sm text-[var(--text-secondary)] leading-relaxed">
            Delete <strong>{activeProject?.name}</strong>? This removes the project collection only
            and will not delete any of the listings inside it.
          </p>
          <div className="flex justify-end gap-2 pt-2 border-t border-[var(--border-default)]">
            <button
              type="button"
              disabled={deletingProject}
              onClick={() => setDeleteModalOpen(false)}
              className="bv-btn bv-btn-secondary text-xs"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={deletingProject}
              onClick={() => void handleConfirmDeleteProject()}
              data-testid="project-delete-confirm"
              className="bv-btn bv-btn-danger text-xs"
            >
              {deletingProject ? 'Deleting…' : 'Delete Project'}
            </button>
          </div>
        </div>
      </ModalDialog>
    </section>
  );
}
