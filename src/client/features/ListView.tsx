import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ChevronDown,
  ChevronUp,
  FileEdit,
  Loader2,
  Pencil,
  Plus,
  Send,
  Trash2,
  Zap,
} from 'lucide-react';
import { api, type ItemDTO, type UserProfileDTO } from '../lib/api';
import type { ItemIntent } from '../../core/domain/types';
import type { ByoAiConnection } from '../lib/byo-ai/types';
import { CreateItemForm } from './CreateItemModal';
import {
  QuickListView,
  type QuickListInitialImages,
  type QuickListSessionState,
} from './QuickListView';

export type { QuickListSessionState };

export type ListMode = 'quick' | 'single';

export interface QuickListPromptRequest {
  id: number;
  text: string;
}

export type QuickListImagesRequest = QuickListInitialImages;

interface ListViewProps {
  mode: ListMode;
  onChangeMode: (mode: ListMode) => void;
  user: UserProfileDTO | null;
  byoConnection: ByoAiConnection | null;
  experimentsMode?: boolean;
  isQuickListActive?: boolean;
  keepQuickListMounted?: boolean;
  onQuickListSessionChange?: (state: QuickListSessionState) => void;
  initialQuickPrompt?: QuickListPromptRequest | null;
  onConsumeInitialQuickPrompt?: () => void;
  initialQuickImages?: QuickListImagesRequest | null;
  onConsumeInitialQuickImages?: () => void;
  initialRefineItem?: ItemDTO | null;
  onConsumeInitialRefineItem?: () => void;
  initialSingleIntent?: { id: number; intent: ItemIntent } | null;
  onConsumeInitialSingleIntent?: () => void;
  onRequireAuth: () => void;
  onUserUpdated?: () => Promise<void> | void;
  onOpenLocations?: () => void;
  onSavedDraft?: () => void;
  onDone: (publishedItems?: ItemDTO[]) => void;
  onNotify: (tone: 'success' | 'error' | 'info', title: string, detail?: string) => void;
}

function intentLabel(intent: ItemDTO['intent']): string {
  if (intent === 'offer_gift') return 'Gift';
  if (intent === 'want') return 'Want';
  return 'Offer';
}

export function ListView({
  mode,
  onChangeMode,
  user,
  byoConnection,
  experimentsMode = false,
  isQuickListActive,
  keepQuickListMounted = false,
  onQuickListSessionChange,
  initialQuickPrompt,
  onConsumeInitialQuickPrompt,
  initialQuickImages,
  onConsumeInitialQuickImages,
  initialRefineItem,
  onConsumeInitialRefineItem,
  initialSingleIntent,
  onConsumeInitialSingleIntent,
  onRequireAuth,
  onUserUpdated,
  onOpenLocations,
  onSavedDraft,
  onDone,
  onNotify,
}: ListViewProps) {
  const qc = useQueryClient();
  const [draftsOpen, setDraftsOpen] = useState(true);
  const [busyDraftId, setBusyDraftId] = useState<string | null>(null);
  const [queuedQuickDraft, setQueuedQuickDraft] = useState<ItemDTO | null>(null);
  const [editingSingleDraft, setEditingSingleDraft] = useState<ItemDTO | null>(null);

  const draftsQuery = useQuery({
    queryKey: ['my-drafts', user?.id],
    queryFn: () =>
      api.listItems({
        ownerId: user!.id,
        status: 'draft',
        limit: 50,
      }),
    enabled: Boolean(user?.id),
  });

  const savedDrafts = draftsQuery.data?.items ?? [];

  function invalidateDraftQueries() {
    void qc.invalidateQueries({ queryKey: ['my-drafts'] });
    void qc.invalidateQueries({ queryKey: ['items'] });
    void qc.invalidateQueries({ queryKey: ['my-quick-list-items'] });
    void qc.invalidateQueries({ queryKey: ['my-items-for-matches'] });
    void qc.invalidateQueries({ queryKey: ['projects'] });
  }

  async function handlePublishDraft(draft: ItemDTO) {
    setBusyDraftId(draft.id);
    try {
      const res = await api.updateItem(draft.id, { status: 'available' });
      onNotify('success', 'Draft published!', res.item.name);
      invalidateDraftQueries();
    } catch (err) {
      onNotify(
        'error',
        'Could not publish draft',
        err instanceof Error ? err.message : 'Add a description before publishing.'
      );
    } finally {
      setBusyDraftId(null);
    }
  }

  async function handleDeleteDraft(draft: ItemDTO) {
    setBusyDraftId(draft.id);
    try {
      await api.deleteItem(draft.id);
      onNotify('info', 'Draft deleted', draft.name);
      invalidateDraftQueries();
    } catch (err) {
      onNotify(
        'error',
        'Could not delete draft',
        err instanceof Error ? err.message : undefined
      );
    } finally {
      setBusyDraftId(null);
    }
  }

  const effectiveRefineItem = queuedQuickDraft ?? initialRefineItem;

  return (
    <section className="space-y-5">
      {/* Compact Header & Segmented Mode Switcher */}
      <div className="bv-card p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-extrabold text-[var(--text-primary)]">List Something</h1>
          <p className="text-xs text-[var(--text-secondary)]">
            Type naturally or drop photo(s) with AI, save drafts for later, or fill out the single-item form.
          </p>
        </div>

        <div
          role="tablist"
          aria-label="Listing mode"
          className="inline-flex items-center rounded-xl bg-[var(--bg-subtle)] p-1 border border-[var(--border-default)] self-start sm:self-auto"
        >
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'quick'}
            onClick={() => onChangeMode('quick')}
            className={`bv-btn text-xs py-1.5 px-3 ${
              mode === 'quick'
                ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-sm'
                : 'bv-btn-ghost'
            }`}
          >
            <Zap className="w-3.5 h-3.5 text-[var(--brand-primary)]" aria-hidden="true" />
            <span>Quick-List (AI)</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'single'}
            onClick={() => onChangeMode('single')}
            className={`bv-btn text-xs py-1.5 px-3 ${
              mode === 'single'
                ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-sm'
                : 'bv-btn-ghost'
            }`}
          >
            <Plus className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Single Item</span>
          </button>
        </div>
      </div>

      {/* Saved Drafts Shelf */}
      {user && savedDrafts.length > 0 ? (
        <div
          data-testid="saved-drafts-panel"
          className="bv-card p-4 sm:p-5 space-y-3 border-[var(--accent-amber)]/35"
        >
          <div className="flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => setDraftsOpen((prev) => !prev)}
              aria-expanded={draftsOpen}
              className="flex items-center gap-2 bg-transparent border-0 p-0 text-left cursor-pointer"
            >
              <FileEdit className="w-4 h-4 text-[var(--accent-amber)]" aria-hidden="true" />
              <h2 className="text-sm font-extrabold text-[var(--text-primary)] m-0">
                Saved Drafts
              </h2>
              <span className="rounded-full bg-[var(--bg-subtle)] px-2 py-0.5 text-[10px] font-bold text-[var(--text-secondary)]">
                {savedDrafts.length}
              </span>
              {draftsOpen ? (
                <ChevronUp className="w-4 h-4 text-[var(--text-muted)]" aria-hidden="true" />
              ) : (
                <ChevronDown className="w-4 h-4 text-[var(--text-muted)]" aria-hidden="true" />
              )}
            </button>
            <span className="text-[11px] text-[var(--text-muted)] hidden sm:inline">
              Private until you publish
            </span>
          </div>

          {draftsOpen ? (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
              {savedDrafts.map((draft) => {
                const needsDesc = draft.description.trim().length < 3;
                const isBusy = busyDraftId === draft.id;
                const thumbUrl = draft.imageUrls?.[0];
                return (
                  <div
                    key={draft.id}
                    data-testid={`saved-draft-card-${draft.id}`}
                    className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-subtle)]/40 p-3 flex flex-col gap-2.5"
                  >
                    <div className="flex items-start gap-2.5 min-w-0">
                      {thumbUrl ? (
                        <img
                          src={thumbUrl}
                          alt={draft.name}
                          className="h-11 w-11 rounded-lg object-cover border border-[var(--border-default)] shrink-0"
                        />
                      ) : (
                        <div className="h-11 w-11 rounded-lg bg-[var(--bg-surface)] border border-dashed border-[var(--border-strong)] flex items-center justify-center shrink-0">
                          <FileEdit className="w-4 h-4 text-[var(--text-muted)]" aria-hidden="true" />
                        </div>
                      )}
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="text-xs font-bold text-[var(--text-primary)] truncate max-w-full">
                            {draft.name}
                          </span>
                          <span className="rounded-full bg-[var(--bg-surface)] border border-[var(--border-default)] px-1.5 py-0.5 text-[10px] font-semibold text-[var(--text-secondary)]">
                            {intentLabel(draft.intent)}
                          </span>
                          {draft.listingScope === 'general' ? (
                            <span className="rounded-full bg-[var(--accent-indigo-soft)] text-[var(--accent-indigo)] px-1.5 py-0.5 text-[10px] font-bold">
                              General
                            </span>
                          ) : null}
                          {needsDesc ? (
                            <span className="rounded-full bg-[var(--accent-amber-soft,var(--bg-subtle))] text-[var(--accent-amber)] px-1.5 py-0.5 text-[10px] font-semibold">
                              Needs description
                            </span>
                          ) : null}
                        </div>
                        <p className="text-[11px] text-[var(--text-muted)] m-0 truncate">
                          {draft.category}
                          {draft.description.trim() ? ` · ${draft.description.trim()}` : ' · No description yet'}
                        </p>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5 pt-1 border-t border-[var(--border-default)]/70">
                      <button
                        type="button"
                        data-testid={`draft-resume-quick-${draft.id}`}
                        disabled={isBusy}
                        onClick={() => {
                          setQueuedQuickDraft(draft);
                          onChangeMode('quick');
                        }}
                        className="bv-btn bv-btn-secondary text-[11px] py-1 px-2"
                      >
                        <Zap className="w-3 h-3 text-[var(--brand-primary)]" aria-hidden="true" />
                        <span>Resume in Quick-List</span>
                      </button>
                      <button
                        type="button"
                        data-testid={`draft-resume-single-${draft.id}`}
                        disabled={isBusy}
                        onClick={() => {
                          setEditingSingleDraft(draft);
                          onChangeMode('single');
                        }}
                        className="bv-btn bv-btn-secondary text-[11px] py-1 px-2"
                      >
                        <Pencil className="w-3 h-3" aria-hidden="true" />
                        <span>Edit in Form</span>
                      </button>
                      <button
                        type="button"
                        data-testid={`draft-publish-${draft.id}`}
                        disabled={isBusy}
                        onClick={() => void handlePublishDraft(draft)}
                        className="bv-btn bv-btn-primary text-[11px] py-1 px-2.5 ml-auto"
                      >
                        {isBusy ? (
                          <Loader2 className="w-3 h-3 animate-spin" aria-hidden="true" />
                        ) : (
                          <Send className="w-3 h-3" aria-hidden="true" />
                        )}
                        <span>Publish</span>
                      </button>
                      <button
                        type="button"
                        data-testid={`draft-delete-${draft.id}`}
                        disabled={isBusy}
                        aria-label={`Delete draft ${draft.name}`}
                        onClick={() => void handleDeleteDraft(draft)}
                        className="bv-btn bv-btn-ghost text-[11px] p-1 text-[var(--accent-rose)]"
                      >
                        <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          ) : null}
        </div>
      ) : null}

      {!user ? (
        <div className="bv-card p-8 text-center space-y-3">
          <Plus className="w-8 h-8 text-[var(--brand-primary)] mx-auto" aria-hidden="true" />
          <div className="space-y-1">
            <h2 className="text-lg font-extrabold text-[var(--text-primary)]">
              Sign in to publish listings
            </h2>
            <p className="text-xs text-[var(--text-secondary)] max-w-md mx-auto">
              Sign in to post items, skills, or gifts and automatically match with nearby traders.
            </p>
          </div>
          <button type="button" onClick={onRequireAuth} className="bv-btn bv-btn-primary">
            Sign In
          </button>
        </div>
      ) : (
        <>
          {mode === 'quick' || keepQuickListMounted ? (
            <div hidden={mode !== 'quick'}>
              <QuickListView
                user={user}
                byoConnection={byoConnection}
                experimentsMode={experimentsMode}
                isActive={isQuickListActive ?? mode === 'quick'}
                onSessionChange={onQuickListSessionChange}
                initialPrompt={initialQuickPrompt}
                onConsumeInitialPrompt={onConsumeInitialQuickPrompt}
                initialImages={initialQuickImages}
                onConsumeInitialImages={onConsumeInitialQuickImages}
                initialRefineItem={effectiveRefineItem}
                onConsumeInitialRefineItem={() => {
                  if (queuedQuickDraft) {
                    setQueuedQuickDraft(null);
                  } else {
                    onConsumeInitialRefineItem?.();
                  }
                }}
                onRequireAuth={onRequireAuth}
                onUserUpdated={onUserUpdated}
                onSavedDraft={() => {
                  invalidateDraftQueries();
                  onSavedDraft?.();
                }}
                onCommitted={(committedItems) => onDone(committedItems)}
                onNotify={onNotify}
              />
            </div>
          ) : null}
          {mode === 'single' ? (
            <div className="bv-card p-5 sm:p-6 max-w-3xl mx-auto">
              <CreateItemForm
                user={user}
                experimentsMode={experimentsMode}
                byoConnection={byoConnection}
                initialDraftItem={editingSingleDraft}
                onConsumeInitialDraftItem={() => setEditingSingleDraft(null)}
                initialIntentRequest={initialSingleIntent}
                onConsumeInitialIntentRequest={onConsumeInitialSingleIntent}
                onUserUpdated={onUserUpdated}
                onOpenLocations={onOpenLocations}
                onSavedDraft={() => {
                  invalidateDraftQueries();
                  onSavedDraft?.();
                }}
                onCreated={(createdItem) => onDone(createdItem ? [createdItem] : undefined)}
                onCancel={() => onDone()}
                onNotify={onNotify}
              />
            </div>
          ) : null}
        </>
      )}
    </section>
  );
}
