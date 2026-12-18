import { Plus, Zap } from 'lucide-react';
import type { ItemDTO, UserProfileDTO } from '../lib/api';
import type { ByoAiConnection } from '../lib/byo-ai/types';
import { CreateItemForm } from './CreateItemModal';
import { QuickListView, type QuickListInitialImages } from './QuickListView';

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
  initialQuickPrompt?: QuickListPromptRequest | null;
  onConsumeInitialQuickPrompt?: () => void;
  initialQuickImages?: QuickListImagesRequest | null;
  onConsumeInitialQuickImages?: () => void;
  initialRefineItem?: ItemDTO | null;
  onConsumeInitialRefineItem?: () => void;
  onRequireAuth: () => void;
  onUserUpdated?: () => Promise<void> | void;
  onOpenLocations?: () => void;
  onDone: () => void;
  onNotify: (tone: 'success' | 'error' | 'info', title: string, detail?: string) => void;
}

export function ListView({
  mode,
  onChangeMode,
  user,
  byoConnection,
  experimentsMode = false,
  initialQuickPrompt,
  onConsumeInitialQuickPrompt,
  initialQuickImages,
  onConsumeInitialQuickImages,
  initialRefineItem,
  onConsumeInitialRefineItem,
  onRequireAuth,
  onUserUpdated,
  onOpenLocations,
  onDone,
  onNotify,
}: ListViewProps) {
  return (
    <section className="space-y-5">
      {/* Compact Header & Segmented Mode Switcher */}
      <div className="bv-card p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-extrabold text-[var(--text-primary)]">List Something</h1>
          <p className="text-xs text-[var(--text-secondary)]">
            Type naturally or drop photo(s) with AI, or fill out the single-item form.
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
      ) : mode === 'quick' ? (
        <QuickListView
          user={user}
          byoConnection={byoConnection}
          experimentsMode={experimentsMode}
          initialPrompt={initialQuickPrompt}
          onConsumeInitialPrompt={onConsumeInitialQuickPrompt}
          initialImages={initialQuickImages}
          onConsumeInitialImages={onConsumeInitialQuickImages}
          initialRefineItem={initialRefineItem}
          onConsumeInitialRefineItem={onConsumeInitialRefineItem}
          onRequireAuth={onRequireAuth}
          onUserUpdated={onUserUpdated}
          onCommitted={onDone}
          onNotify={onNotify}
        />
      ) : (
        <div className="bv-card p-5 sm:p-6 max-w-3xl mx-auto">
          <CreateItemForm
            user={user}
            experimentsMode={experimentsMode}
            byoConnection={byoConnection}
            onUserUpdated={onUserUpdated}
            onOpenLocations={onOpenLocations}
            onCreated={onDone}
            onCancel={onDone}
            onNotify={onNotify}
          />
        </div>
      )}
    </section>
  );
}
