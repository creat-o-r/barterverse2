import { useEffect, useId, useRef, useState } from 'react';
import {
  ArrowLeftRight,
  Bell,
  BellOff,
  BellRing,
  CheckCheck,
  MessageSquare,
  Sparkles,
  Star,
} from 'lucide-react';
import type { NotificationDTO, NotificationKind } from '../../core/domain/types';

interface NotificationBellProps {
  notifications: NotificationDTO[];
  unreadCount: number;
  permission: NotificationPermission;
  isDeviceSubscribed: boolean;
  isIosSafariNotInstalled: boolean;
  pushBusy: boolean;
  onMarkRead: (id: string) => void;
  onMarkAllRead: () => void;
  onNavigate: (url: string) => void;
  onEnablePush: () => void;
  onOpenIosGuide: () => void;
  onOpenSettings: () => void;
}

type PopoverEl = HTMLDivElement & {
  hidePopover?: () => void;
};

function hidePopoverSafe(el: PopoverEl | null): void {
  if (!el) return;
  try {
    if (el.matches(':popover-open')) {
      el.hidePopover?.();
    }
  } catch {
    // Ignore unsupported popover state
  }
}

function formatRelativeTime(iso: string): string {
  const diffSec = Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 1000));
  if (diffSec < 60) return 'just now';
  const mins = Math.floor(diffSec / 60);
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  const days = Math.floor(hrs / 24);
  return `${days}d ago`;
}

function iconForKind(kind: NotificationKind) {
  switch (kind) {
    case 'trade_message':
      return MessageSquare;
    case 'trade_rated':
      return Star;
    case 'match_found':
      return Sparkles;
    case 'system':
      return BellRing;
    default:
      return ArrowLeftRight;
  }
}

export function NotificationBell({
  notifications,
  unreadCount,
  permission,
  isDeviceSubscribed,
  isIosSafariNotInstalled,
  pushBusy,
  onMarkRead,
  onMarkAllRead,
  onNavigate,
  onEnablePush,
  onOpenIosGuide,
  onOpenSettings,
}: NotificationBellProps) {
  const popoverId = useId();
  const popoverRef = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    const el = popoverRef.current;
    if (!el) return;
    const handleToggle = (event: Event) => {
      const toggleEvent = event as Event & { newState?: string };
      if (typeof toggleEvent.newState === 'string') {
        setOpen(toggleEvent.newState === 'open');
      } else {
        setOpen(el.matches(':popover-open'));
      }
    };
    el.addEventListener('toggle', handleToggle);
    return () => el.removeEventListener('toggle', handleToggle);
  }, []);

  return (
    <div className="relative inline-flex items-center">
      <button
        type="button"
        popoverTarget={popoverId}
        popoverTargetAction="toggle"
        aria-controls={popoverId}
        aria-expanded={open}
        data-testid="notifications-button"
        title={unreadCount > 0 ? `Notifications (${unreadCount} unread)` : 'Notifications'}
        aria-label={unreadCount > 0 ? `Notifications (${unreadCount} unread)` : 'Notifications'}
        className={`bv-notifications-trigger relative inline-flex h-8 w-8 items-center justify-center rounded-full border bg-[var(--bg-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:border-[var(--border-strong)] cursor-pointer shrink-0 transition-colors focus-visible:outline-2 focus-visible:outline-[var(--brand-primary)] focus-visible:outline-offset-2 ${
          open ? 'border-[var(--brand-primary)] text-[var(--brand-primary)]' : 'border-[var(--border-default)]'
        }`}
      >
        <Bell className="w-4 h-4" aria-hidden="true" />
        {unreadCount > 0 ? (
          <span
            data-testid="notifications-unread-badge"
            className="absolute -top-1 -right-1 min-w-[1.05rem] h-[1.05rem] px-1 rounded-full text-[10px] font-bold leading-none inline-flex items-center justify-center"
            style={{
              backgroundColor: 'var(--brand-primary)',
              color: 'var(--brand-primary-fg)',
            }}
          >
            {unreadCount > 99 ? '99+' : unreadCount}
          </span>
        ) : null}
      </button>

      <div
        id={popoverId}
        ref={popoverRef}
        popover="auto"
        data-testid="notifications-popover"
        className="bv-notifications-popover bv-card w-[min(92vw,22rem)] p-3 text-[var(--text-primary)] shadow-xl"
      >
        <div className="space-y-2.5">
          <div className="flex items-center justify-between gap-2 border-b border-[var(--border-default)] pb-2">
            <div>
              <h2 className="text-xs font-bold text-[var(--text-primary)] m-0">Notifications</h2>
              <p className="text-[10px] text-[var(--text-muted)] m-0">
                {unreadCount > 0 ? `${unreadCount} unread` : 'All caught up'}
              </p>
            </div>
            <div className="flex items-center gap-1">
              {unreadCount > 0 ? (
                <button
                  type="button"
                  data-testid="notifications-mark-all-read"
                  onClick={onMarkAllRead}
                  className="bv-btn bv-btn-ghost text-[11px] px-2 py-1"
                >
                  <CheckCheck className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Mark all read</span>
                </button>
              ) : null}
              <button
                type="button"
                onClick={() => {
                  hidePopoverSafe(popoverRef.current as PopoverEl | null);
                  onOpenSettings();
                }}
                className="bv-btn bv-btn-ghost text-[11px] px-2 py-1"
              >
                Settings
              </button>
            </div>
          </div>

          {/* Device push bar */}
          <div className="rounded-lg bg-[var(--bg-subtle)] px-2.5 py-2 flex items-center justify-between gap-2">
            {isIosSafariNotInstalled ? (
              <>
                <span className="text-[11px] text-[var(--text-secondary)]">
                  Install to Home Screen for push alerts
                </span>
                <button
                  type="button"
                  onClick={() => {
                    hidePopoverSafe(popoverRef.current as PopoverEl | null);
                    onOpenIosGuide();
                  }}
                  className="bv-btn bv-btn-primary text-[11px] py-1 px-2 shrink-0"
                >
                  How
                </button>
              </>
            ) : permission === 'denied' ? (
              <span className="text-[11px] text-[var(--text-muted)] inline-flex items-center gap-1.5">
                <BellOff className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                Browser alerts blocked in site settings
              </span>
            ) : isDeviceSubscribed || permission === 'granted' ? (
              <>
                <span className="text-[11px] text-[var(--accent-emerald)] font-semibold inline-flex items-center gap-1.5">
                  <BellRing className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  {isDeviceSubscribed ? 'Push alerts active' : 'Browser alerts enabled'}
                </span>
                {!isDeviceSubscribed ? (
                  <button
                    type="button"
                    disabled={pushBusy}
                    onClick={onEnablePush}
                    className="bv-btn bv-btn-secondary text-[11px] py-1 px-2 shrink-0"
                  >
                    Sync device
                  </button>
                ) : null}
              </>
            ) : (
              <>
                <span className="text-[11px] text-[var(--text-secondary)]">
                  Get instant alerts for trades &amp; chat
                </span>
                <button
                  type="button"
                  disabled={pushBusy}
                  onClick={onEnablePush}
                  className="bv-btn bv-btn-primary text-[11px] py-1 px-2 shrink-0"
                >
                  {pushBusy ? 'Enabling…' : 'Enable push'}
                </button>
              </>
            )}
          </div>

          {/* Notification list */}
          <div className="max-h-72 overflow-y-auto space-y-1 pr-0.5">
            {notifications.length === 0 ? (
              <p className="py-6 text-center text-xs text-[var(--text-muted)]">
                No notifications yet. Trade offers, messages, and ratings appear here.
              </p>
            ) : (
              notifications.map((n) => {
                const Icon = iconForKind(n.kind);
                const unread = n.readAt === null;
                return (
                  <button
                    key={n.id}
                    type="button"
                    data-testid="notification-item"
                    onClick={() => {
                      if (unread) onMarkRead(n.id);
                      hidePopoverSafe(popoverRef.current as PopoverEl | null);
                      onNavigate(n.url || '/');
                    }}
                    className={`w-full text-left rounded-lg border px-2.5 py-2 transition-colors cursor-pointer flex items-start gap-2.5 ${
                      unread
                        ? 'bg-[var(--brand-soft)]/35 border-[var(--brand-primary)]/40 hover:bg-[var(--brand-soft)]/55'
                        : 'bg-transparent border-transparent hover:bg-[var(--bg-subtle)]'
                    }`}
                  >
                    <span
                      className="mt-0.5 inline-flex h-6 w-6 items-center justify-center rounded-md shrink-0"
                      style={{
                        backgroundColor: unread ? 'var(--brand-soft)' : 'var(--bg-subtle)',
                        color: unread ? 'var(--brand-soft-fg)' : 'var(--text-secondary)',
                      }}
                    >
                      <Icon className="w-3.5 h-3.5" aria-hidden="true" />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-[var(--text-primary)] truncate">
                          {n.title}
                        </span>
                        <span className="text-[10px] text-[var(--text-muted)] shrink-0">
                          {formatRelativeTime(n.createdAt)}
                        </span>
                      </span>
                      <span className="block text-[11px] text-[var(--text-secondary)] line-clamp-2 mt-0.5">
                        {n.body}
                      </span>
                    </span>
                    {unread ? (
                      <span
                        className="mt-1.5 h-2 w-2 rounded-full shrink-0"
                        style={{ backgroundColor: 'var(--brand-primary)' }}
                        aria-label="Unread"
                      />
                    ) : null}
                  </button>
                );
              })
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
