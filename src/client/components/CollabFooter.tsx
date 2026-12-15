import { FlaskConical, GitBranch, Network } from 'lucide-react';
import type { CollabTab } from '../features/OpenCollabModal';

interface CollabFooterProps {
  nodeName?: string;
  qaMode: boolean;
  onOpenCollab: (tab: CollabTab) => void;
}

export function CollabFooter({ nodeName, qaMode, onOpenCollab }: CollabFooterProps) {
  return (
    <footer className="border-t border-[var(--border-default)]/70 bg-[var(--bg-canvas)]/80">
      <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-2 px-4 py-2.5 text-[11px] text-[var(--text-muted)] sm:px-6">
        <div className="flex flex-wrap items-center gap-1.5">
          <span>all rights reserved</span>
          <span aria-hidden="true">·</span>
          <span>Node: {nodeName || 'BarterVerse Community Node'}</span>
          <span aria-hidden="true">·</span>
          <span className="font-mono text-[10px]">barterverse/0.1</span>
        </div>

        <div className="flex items-center gap-1">
          {qaMode ? (
            <button
              type="button"
              onClick={() => onOpenCollab('test')}
              className="mr-1 rounded-full bg-[var(--brand-soft)] px-2 py-0.5 text-[10px] font-semibold text-[var(--brand-soft-fg)] cursor-pointer border-0"
              title="Optional QA Mode is active — click to configure in Test Lab"
            >
              QA on
            </button>
          ) : null}

          <button
            type="button"
            onClick={() => onOpenCollab('design')}
            className="bv-btn bv-btn-ghost px-2 py-1 text-[11px]"
          >
            <GitBranch className="h-3 w-3" />
            <span>Co-Design</span>
          </button>

          <button
            type="button"
            onClick={() => onOpenCollab('test')}
            className="bv-btn bv-btn-ghost px-2 py-1 text-[11px]"
          >
            <FlaskConical className="h-3 w-3" />
            <span>Test Lab</span>
          </button>

          <button
            type="button"
            onClick={() => onOpenCollab('network')}
            className="bv-btn bv-btn-ghost px-2 py-1 text-[11px]"
          >
            <Network className="h-3 w-3" />
            <span>Network</span>
          </button>
        </div>
      </div>
    </footer>
  );
}
