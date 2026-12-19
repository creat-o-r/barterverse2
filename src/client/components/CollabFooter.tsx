import {
  FlaskConical,
  GitBranch,
  HelpCircle,
  Info,
  Layers,
  Network,
  Repeat,
  Sparkles,
  Users,
} from 'lucide-react';
import type { HelpInfoTab } from '../features/HelpInfoModal';
import type { CollabTab } from '../features/OpenCollabModal';

interface CollabFooterProps {
  nodeName?: string;
  qaMode: boolean;
  experimentsMode: boolean;
  onToggleExperiments: (enabled: boolean) => void;
  onOpenCollab: (tab: CollabTab) => void;
  onOpenInfo: (tab: HelpInfoTab) => void;
}

export function CollabFooter({
  nodeName,
  qaMode,
  experimentsMode,
  onToggleExperiments,
  onOpenCollab,
  onOpenInfo,
}: CollabFooterProps) {
  return (
    <footer className="bv-app-footer border-t border-[var(--border-default)]/70 bg-[var(--bg-canvas)]/80">
      <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-2 px-4 py-2.5 text-[11px] text-[var(--text-muted)] sm:px-6">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <span>all rights reserved</span>
            <span aria-hidden="true">·</span>
            <span>Node: {nodeName || 'BarterVerse Community Node'}</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono text-[10px]">barterverse/0.1</span>
          </div>

          <span aria-hidden="true" className="hidden sm:inline text-[var(--border-strong)]">
            |
          </span>

          <div
            role="group"
            aria-label="About and barter guide"
            className="flex flex-wrap items-center gap-0.5"
          >
            <button
              type="button"
              data-testid="footer-info-about"
              onClick={() => onOpenInfo('about')}
              className="bv-btn bv-btn-ghost px-2 py-1 text-[11px]"
            >
              <Info className="h-3 w-3 shrink-0" aria-hidden="true" />
              <span>About</span>
            </button>
            <button
              type="button"
              data-testid="footer-info-matching"
              onClick={() => onOpenInfo('matching')}
              className="bv-btn bv-btn-ghost px-2 py-1 text-[11px]"
            >
              <Repeat className="h-3 w-3 shrink-0" aria-hidden="true" />
              <span>How Matching Works</span>
            </button>
            <button
              type="button"
              data-testid="footer-info-listing"
              onClick={() => onOpenInfo('listing')}
              className="bv-btn bv-btn-ghost px-2 py-1 text-[11px]"
            >
              <Layers className="h-3 w-3 shrink-0" aria-hidden="true" />
              <span>Listing Tips</span>
            </button>
            <button
              type="button"
              data-testid="footer-info-help"
              onClick={() => onOpenInfo('faq')}
              className="bv-btn bv-btn-ghost px-2 py-1 text-[11px]"
            >
              <HelpCircle className="h-3 w-3 shrink-0" aria-hidden="true" />
              <span>Help &amp; FAQ</span>
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <div
            role="group"
            aria-label="UI version"
            data-testid="ui-version-toggle"
            className="inline-flex items-center rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)] p-0.5 mr-1"
          >
            <button
              type="button"
              data-testid="ui-mode-regular"
              aria-pressed={!experimentsMode}
              onClick={() => {
                if (experimentsMode) onToggleExperiments(false);
              }}
              className={`rounded-md px-2 py-0.5 text-[11px] font-semibold cursor-pointer border-0 transition-colors ${
                !experimentsMode
                  ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-sm'
                  : 'bg-transparent text-[var(--text-muted)] hover:text-[var(--text-primary)]'
              }`}
            >
              Regular
            </button>
            <button
              type="button"
              data-testid="ui-mode-experiments"
              aria-pressed={experimentsMode}
              onClick={() => {
                if (!experimentsMode) onToggleExperiments(true);
              }}
              className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] font-semibold cursor-pointer border-0 transition-colors ${
                experimentsMode
                  ? 'bg-[var(--brand-primary)] text-[var(--brand-primary-fg)] shadow-sm'
                  : 'bg-transparent text-[var(--text-muted)] hover:text-[var(--text-primary)]'
              }`}
            >
              <Sparkles className="h-3 w-3 shrink-0" aria-hidden="true" />
              <span>Experiments</span>
            </button>
          </div>

          {experimentsMode ? (
            <>
              {qaMode ? (
                <button
                  type="button"
                  data-testid="footer-collab-qa"
                  onClick={() => onOpenCollab('test')}
                  className="mr-1 rounded-full bg-[var(--brand-soft)] px-2 py-0.5 text-[10px] font-semibold text-[var(--brand-soft-fg)] cursor-pointer border-0"
                  title="Optional QA Mode is active — click to configure in Test Lab"
                >
                  QA on
                </button>
              ) : null}

              <button
                type="button"
                data-testid="footer-collab-design"
                onClick={() => onOpenCollab('design')}
                className="bv-btn bv-btn-ghost px-2 py-1 text-[11px]"
              >
                <GitBranch className="h-3 w-3" />
                <span>Co-Design</span>
              </button>

              <button
                type="button"
                data-testid="footer-collab-growth"
                onClick={() => onOpenCollab('growth')}
                className="bv-btn bv-btn-ghost px-2 py-1 text-[11px]"
              >
                <Users className="h-3 w-3" />
                <span>Roles</span>
              </button>

              <button
                type="button"
                data-testid="footer-collab-test"
                onClick={() => onOpenCollab('test')}
                className="bv-btn bv-btn-ghost px-2 py-1 text-[11px]"
              >
                <FlaskConical className="h-3 w-3" />
                <span>Test Lab</span>
              </button>

              <button
                type="button"
                data-testid="footer-collab-network"
                onClick={() => onOpenCollab('network')}
                className="bv-btn bv-btn-ghost px-2 py-1 text-[11px]"
              >
                <Network className="h-3 w-3" />
                <span>Network</span>
              </button>
            </>
          ) : null}
        </div>
      </div>
    </footer>
  );
}
