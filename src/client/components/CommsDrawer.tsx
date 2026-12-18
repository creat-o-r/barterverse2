import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  ArrowLeft,
  ArrowLeftRight,
  ExternalLink,
  FolderKanban,
  Globe,
  MessageCircle,
  MessageSquare,
  Tag,
  X,
} from 'lucide-react';
import type { CommsRoomScope } from '../../core/comms/types';
import { api, type UserProfileDTO } from '../lib/api';
import { CommsThread } from './CommsThread';

export interface ActiveCommsRoom {
  scope: CommsRoomScope;
  entityId: string;
  title?: string;
}

interface CommsDrawerProps {
  open: boolean;
  onClose: () => void;
  user: UserProfileDTO | null;
  activeRoom: ActiveCommsRoom | null;
  onSelectRoom: (room: ActiveCommsRoom | null) => void;
  onRequireAuth: () => void;
  onOpenItem: (itemId: string) => void;
  onOpenTrade: (tradeOfferId: string) => void;
  onOpenProject: (projectId: string) => void;
  onNotify: (tone: 'success' | 'error' | 'info', title: string, detail?: string) => void;
}

type InboxFilter = 'all' | CommsRoomScope;

function scopeLabel(scope: CommsRoomScope): string {
  switch (scope) {
    case 'trade':
      return 'Trade';
    case 'dm':
      return 'Direct';
    case 'project':
      return 'Pool';
    case 'item':
      return 'Q&A';
    case 'collab':
      return 'Open Lab';
    case 'federated':
      return 'Other Community';
  }
}

function ScopeIcon({ scope }: { scope: CommsRoomScope }) {
  switch (scope) {
    case 'trade':
      return <ArrowLeftRight className="w-3.5 h-3.5 text-[var(--brand-primary)]" aria-hidden="true" />;
    case 'project':
      return <FolderKanban className="w-3.5 h-3.5 text-[var(--accent-emerald)]" aria-hidden="true" />;
    case 'item':
      return <Tag className="w-3.5 h-3.5 text-[var(--accent-amber)]" aria-hidden="true" />;
    case 'federated':
      return <Globe className="w-3.5 h-3.5 text-[var(--accent-indigo)]" aria-hidden="true" />;
    default:
      return <MessageCircle className="w-3.5 h-3.5 text-[var(--brand-primary)]" aria-hidden="true" />;
  }
}

export function CommsDrawer({
  open,
  onClose,
  user,
  activeRoom,
  onSelectRoom,
  onRequireAuth,
  onOpenItem,
  onOpenTrade,
  onOpenProject,
  onNotify,
}: CommsDrawerProps) {
  const [filter, setFilter] = useState<InboxFilter>('all');

  const inboxQuery = useQuery({
    queryKey: ['comms-inbox', user?.id],
    queryFn: () => api.getCommsInbox(),
    enabled: Boolean(user && open),
  });

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  const rooms = inboxQuery.data?.rooms ?? [];
  const filteredRooms =
    filter === 'all' ? rooms : rooms.filter((r) => r.scope === filter);

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-black/45 backdrop-blur-[1px]"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <aside
        role="dialog"
        aria-modal="true"
        aria-label="Social Communications Drawer"
        data-testid="comms-drawer"
        className="w-full sm:w-[440px] max-w-full h-full bg-[var(--bg-surface)] border-l border-[var(--border-default)] shadow-2xl flex flex-col"
      >
        {/* Header */}
        <div className="px-4 py-3 border-b border-[var(--border-default)] flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            {activeRoom ? (
              <button
                type="button"
                onClick={() => onSelectRoom(null)}
                aria-label="Back to inbox"
                className="bv-btn bv-btn-ghost p-1.5"
              >
                <ArrowLeft className="w-4 h-4" aria-hidden="true" />
              </button>
            ) : (
              <MessageSquare className="w-4 h-4 text-[var(--brand-primary)] shrink-0" aria-hidden="true" />
            )}
            <div className="min-w-0">
              <h2 className="text-sm font-extrabold text-[var(--text-primary)] truncate">
                {activeRoom
                  ? activeRoom.title || `${scopeLabel(activeRoom.scope)} Thread`
                  : 'Messages & Threads'}
              </h2>
              {activeRoom ? (
                <span className="text-[10px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                  {scopeLabel(activeRoom.scope)}
                </span>
              ) : null}
            </div>
          </div>

          <div className="flex items-center gap-1 shrink-0">
            {activeRoom?.scope === 'trade' ? (
              <button
                type="button"
                onClick={() => {
                  onOpenTrade(activeRoom.entityId);
                  onClose();
                }}
                className="bv-btn bv-btn-secondary text-[11px] py-1 px-2"
              >
                <ExternalLink className="w-3 h-3" aria-hidden="true" />
                <span>Trade</span>
              </button>
            ) : activeRoom?.scope === 'item' ? (
              <button
                type="button"
                onClick={() => {
                  onOpenItem(activeRoom.entityId);
                  onClose();
                }}
                className="bv-btn bv-btn-secondary text-[11px] py-1 px-2"
              >
                <ExternalLink className="w-3 h-3" aria-hidden="true" />
                <span>Listing</span>
              </button>
            ) : activeRoom?.scope === 'project' ? (
              <button
                type="button"
                onClick={() => {
                  onOpenProject(activeRoom.entityId);
                  onClose();
                }}
                className="bv-btn bv-btn-secondary text-[11px] py-1 px-2"
              >
                <ExternalLink className="w-3 h-3" aria-hidden="true" />
                <span>Pool</span>
              </button>
            ) : null}
            <button
              type="button"
              onClick={onClose}
              aria-label="Close messages drawer"
              className="bv-btn bv-btn-ghost p-1.5"
            >
              <X className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-4">
          {!user ? (
            <div className="bv-card p-6 text-center space-y-3">
              <p className="text-xs text-[var(--text-secondary)]">
                Sign in to view your trade chats, direct messages, listing Q&amp;As, and pool lounges.
              </p>
              <button type="button" onClick={onRequireAuth} className="bv-btn bv-btn-primary text-xs">
                Sign In
              </button>
            </div>
          ) : activeRoom ? (
            <CommsThread
              scope={activeRoom.scope}
              entityId={activeRoom.entityId}
              user={user}
              onRequireAuth={onRequireAuth}
              onOpenItem={(id) => {
                onOpenItem(id);
                onClose();
              }}
              onOpenTrade={(id) => {
                onOpenTrade(id);
                onClose();
              }}
              onNotify={onNotify}
            />
          ) : (
            <div className="space-y-3">
              <div className="flex flex-wrap gap-1.5">
                {(
                  [
                    { id: 'all', label: 'All' },
                    { id: 'trade', label: 'Trades' },
                    { id: 'dm', label: 'Direct' },
                    { id: 'project', label: 'Pools' },
                    { id: 'item', label: 'Q&A' },
                    { id: 'federated', label: 'Other Communities' },
                  ] as Array<{ id: InboxFilter; label: string }>
                ).map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setFilter(tab.id)}
                    className={`bv-btn text-[11px] py-1 px-2.5 rounded-full ${
                      filter === tab.id ? 'bv-btn-primary' : 'bv-btn-secondary'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>

              {inboxQuery.isLoading ? (
                <p className="text-xs text-[var(--text-muted)] py-8 text-center">
                  Loading conversations…
                </p>
              ) : filteredRooms.length === 0 ? (
                <div className="bv-card p-6 text-center text-xs text-[var(--text-muted)] space-y-1.5">
                  <p className="font-semibold text-[var(--text-primary)]">No conversations yet</p>
                  <p>
                    Message a trader on any listing, ask a question in Q&amp;A, or join a Shared
                    Project Pool Lounge.
                  </p>
                </div>
              ) : (
                <div className="space-y-2">
                  {filteredRooms.map((r) => (
                    <button
                      key={r.id}
                      type="button"
                      data-testid={`inbox-room-${r.scope}`}
                      onClick={() =>
                        onSelectRoom({
                          scope: r.scope,
                          entityId: r.entityId,
                          title: r.title,
                        })
                      }
                      className="w-full text-left rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] hover:bg-[var(--bg-subtle)] p-3 transition cursor-pointer space-y-1"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <ScopeIcon scope={r.scope} />
                          <span className="text-xs font-bold text-[var(--text-primary)] truncate">
                            {r.title}
                          </span>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          {r.unreadCount > 0 ? (
                            <span className="rounded-full bg-[var(--brand-primary)] text-[var(--brand-primary-fg)] px-1.5 py-0.5 text-[10px] font-bold">
                              {r.unreadCount}
                            </span>
                          ) : null}
                          <span className="rounded-full bg-[var(--bg-subtle)] px-2 py-0.5 text-[10px] font-semibold text-[var(--text-muted)]">
                            {scopeLabel(r.scope)}
                          </span>
                        </div>
                      </div>
                      {r.lastMessagePreview ? (
                        <p className="text-[11px] text-[var(--text-secondary)] truncate">
                          {r.lastMessagePreview}
                        </p>
                      ) : null}
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      </aside>
    </div>
  );
}
