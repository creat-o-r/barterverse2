import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import {
  ArrowLeftRight,
  ArrowRight,
  Camera,
  Compass,
  Download,
  FolderKanban,
  Loader2,
  LogIn,
  LogOut,
  MapPin,
  Menu,
  MessageSquare,
  Monitor,
  Moon,
  Package,
  Plus,
  Shield,
  Sparkles,
  Sun,
  UserCircle2,
  X,
  Zap,
} from 'lucide-react';
import { AiStatusBadge } from './AiStatusBadge';
import { NotificationBell } from './NotificationBell';
import type { NotificationDTO } from '../../core/domain/types';
import type { ListMode, QuickListSessionState } from '../features/ListView';
import type { ProfileSection } from '../features/ProfileModal';
import type { AiActivityKind } from '../lib/ai-activity';
import type { UserProfileDTO } from '../lib/api';
import type { ByoAiConnection } from '../lib/byo-ai/types';
import type { ThemePreference } from '../lib/theme';

export type AppTab = 'discover' | 'list' | 'matches' | 'projects' | 'trades' | 'admin';

interface NavShellProps {
  activeTab: AppTab;
  listMode: ListMode;
  onSelectTab: (tab: AppTab) => void;
  user: UserProfileDTO | null;
  byoConnection: ByoAiConnection | null;
  platformAiProvider: string | null;
  healthStatus: 'loading' | 'ok' | 'error';
  isCheckingHealth: boolean;
  onRefreshHealth: () => void;
  theme: ThemePreference;
  onCycleTheme: () => void;
  onSetTheme: (pref: ThemePreference) => void;
  onOpenAuth: () => void;
  onSignOut: () => void;
  onOpenSingleList: () => void;
  onStartQuickList: (prompt?: string) => void;
  onStartQuickListWithImages: (files: File[], prompt?: string) => void;
  quickListSession?: QuickListSessionState;
  onOpenAiActivityTarget?: (kind: AiActivityKind) => void;
  onOpenConnectAi: () => void;
  onOpenProfile: (section?: ProfileSection) => void;
  onOpenMyListings: () => void;
  experimentsMode?: boolean;
  pendingTradesCount: number;
  unreadCommsCount: number;
  onOpenComms: () => void;
  notifications: NotificationDTO[];
  unreadNotificationsCount: number;
  notificationPermission: NotificationPermission;
  isPushSubscribed: boolean;
  isIosSafariNotInstalled: boolean;
  pushBusy: boolean;
  onMarkNotificationRead: (id: string) => void;
  onMarkAllNotificationsRead: () => void;
  onNavigateNotification: (url: string) => void;
  onEnablePush: () => void;
  onOpenIosGuide: () => void;
  canInstallApp: boolean;
  onInstallApp: () => void;
}

interface NavItemDef {
  id: AppTab;
  shortLabel: string;
  srSuffix?: string;
  description: string;
  icon: typeof Compass;
  adminOnly?: boolean;
}

const NAV_ITEMS: NavItemDef[] = [
  {
    id: 'discover',
    shortLabel: 'Discover',
    description: 'Browse local barter listings & skills',
    icon: Compass,
  },
  {
    id: 'matches',
    shortLabel: 'Matches',
    srSuffix: ' & Cycles',
    description: 'Swaps & 3-way barter loops',
    icon: Sparkles,
  },
  {
    id: 'trades',
    shortLabel: 'Trades',
    srSuffix: ' & Chat',
    description: 'Active offers & live chat',
    icon: ArrowLeftRight,
  },
  {
    id: 'admin',
    shortLabel: 'Admin',
    srSuffix: ' Learning',
    description: 'Matcher weights & golden benchmarks',
    icon: Shield,
    adminOnly: true,
  },
];

const THEME_OPTIONS: Array<{ id: ThemePreference; label: string; icon: typeof Monitor }> = [
  { id: 'system', label: 'System', icon: Monitor },
  { id: 'light', label: 'Light', icon: Sun },
  { id: 'dark', label: 'Dark', icon: Moon },
];

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0] ?? ''}${parts[parts.length - 1]?.[0] ?? ''}`.toUpperCase();
}

type PopoverEl = HTMLElement & {
  showPopover?: () => void;
  hidePopover?: () => void;
};

function hidePopoverSafe(el: PopoverEl | null): void {
  if (!el) return;
  try {
    if (el.matches(':popover-open')) {
      el.hidePopover?.();
    }
  } catch {
    // Ignore if popover is already closed or unsupported
  }
}

export function NavShell({
  activeTab,
  listMode,
  onSelectTab,
  user,
  byoConnection,
  platformAiProvider,
  healthStatus,
  isCheckingHealth,
  onRefreshHealth,
  theme,
  onCycleTheme,
  onSetTheme,
  onOpenAuth,
  onSignOut,
  onOpenSingleList,
  onStartQuickList,
  onStartQuickListWithImages,
  quickListSession,
  onOpenAiActivityTarget,
  onOpenConnectAi,
  onOpenProfile,
  onOpenMyListings,
  experimentsMode = false,
  pendingTradesCount,
  unreadCommsCount,
  onOpenComms,
  notifications,
  unreadNotificationsCount,
  notificationPermission,
  isPushSubscribed,
  isIosSafariNotInstalled,
  pushBusy,
  onMarkNotificationRead,
  onMarkAllNotificationsRead,
  onNavigateNotification,
  onEnablePush,
  onOpenIosGuide,
  canInstallApp,
  onInstallApp,
}: NavShellProps) {
  const navMenuId = useId();
  const accountMenuId = useId();

  const headerRef = useRef<HTMLElement>(null);
  const innerRef = useRef<HTMLDivElement>(null);
  const navListRef = useRef<HTMLUListElement>(null);
  const accountPopoverRef = useRef<HTMLDivElement>(null);
  const navPhotoInputRef = useRef<HTMLInputElement>(null);
  const lastWidthRef = useRef(0);
  const rafIdRef = useRef<number | null>(null);

  const [navMenuOpen, setNavMenuOpen] = useState(false);
  const [accountMenuOpen, setAccountMenuOpen] = useState(false);
  const [isScrolled, setIsScrolled] = useState(false);
  const [isWide, setIsWide] = useState(false);
  const [isMobileViewport, setIsMobileViewport] = useState<boolean>(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return false;
    return window.matchMedia('(max-width: 639px)').matches;
  });
  const [quickDraft, setQuickDraft] = useState('');

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return undefined;
    const mq = window.matchMedia('(max-width: 639px)');
    const sync = () => setIsMobileViewport(mq.matches);
    sync();
    mq.addEventListener('change', sync);
    return () => mq.removeEventListener('change', sync);
  }, []);

  const visibleNavItems = NAV_ITEMS.filter((item) => !item.adminOnly || user?.role === 'admin');
  const ThemeIcon = theme === 'dark' ? Moon : theme === 'light' ? Sun : Monitor;

  const syncNavLayout = useCallback((force = false) => {
    const header = headerRef.current;
    const inner = innerRef.current;
    if (!header || !inner) return;

    if (isMobileViewport) {
      header.classList.remove('is-wide', 'is-measuring');
      setIsWide(false);
      setNavMenuOpen(false);
      return;
    }

    const list = navListRef.current as PopoverEl | null;
    if (!list) return;

    const currentlyWide = header.classList.contains('is-wide');
    const currentWidth = header.clientWidth;

    if (!force && !currentlyWide && currentWidth <= lastWidthRef.current) {
      return;
    }

    const wasOpen = list.hasAttribute('popover') && list.matches(':popover-open');

    if (rafIdRef.current !== null) {
      window.cancelAnimationFrame(rafIdRef.current);
      rafIdRef.current = null;
    }

    header.classList.add('is-measuring');
    header.classList.add('is-wide');
    list.removeAttribute('popover');

    const fits = inner.scrollWidth <= inner.clientWidth + 1;

    if (fits) {
      header.classList.add('is-wide');
      list.removeAttribute('popover');
      setIsWide(true);
      setNavMenuOpen(false);
    } else {
      header.classList.remove('is-wide');
      list.setAttribute('popover', 'auto');
      setIsWide(false);
      if (wasOpen) {
        try {
          list.showPopover?.();
        } catch {
          // Ignore if element cannot be promoted in current environment
        }
      }
      setNavMenuOpen(list.matches(':popover-open'));
    }

    lastWidthRef.current = currentWidth;
    rafIdRef.current = window.requestAnimationFrame(() => {
      header.classList.remove('is-measuring');
      rafIdRef.current = null;
    });
  }, [isMobileViewport]);

  // Measure auto-fit inline vs collapsed popover navigation
  useLayoutEffect(() => {
    const header = headerRef.current;
    if (!header) return;

    let disposed = false;
    syncNavLayout(true);

    const observer = new ResizeObserver(() => {
      if (!disposed) {
        syncNavLayout(false);
      }
    });
    observer.observe(header);
    const list = navListRef.current;
    if (list) {
      observer.observe(list);
    }

    if (document.fonts?.ready) {
      void document.fonts.ready.then(() => {
        if (!disposed) {
          syncNavLayout(true);
        }
      });
    }

    return () => {
      disposed = true;
      observer.disconnect();
      if (rafIdRef.current !== null) {
        window.cancelAnimationFrame(rafIdRef.current);
        rafIdRef.current = null;
      }
    };
  }, [
    syncNavLayout,
    isMobileViewport,
    user?.role,
    Boolean(user),
    pendingTradesCount,
    unreadNotificationsCount,
    byoConnection?.label,
    platformAiProvider,
    healthStatus,
  ]);

  // Sync aria-expanded for native nav popover
  useEffect(() => {
    const list = navListRef.current;
    if (!list) return;

    const handleToggle = (event: Event) => {
      const toggleEvent = event as Event & { newState?: string };
      if (typeof toggleEvent.newState === 'string') {
        setNavMenuOpen(toggleEvent.newState === 'open');
      } else {
        setNavMenuOpen(list.matches(':popover-open'));
      }
    };

    list.addEventListener('toggle', handleToggle);
    return () => {
      list.removeEventListener('toggle', handleToggle);
    };
  }, [isMobileViewport]);

  // Sync aria-expanded for native account popover
  useEffect(() => {
    const pop = accountPopoverRef.current;
    if (!pop) return;

    const handleToggle = (event: Event) => {
      const toggleEvent = event as Event & { newState?: string };
      if (typeof toggleEvent.newState === 'string') {
        setAccountMenuOpen(toggleEvent.newState === 'open');
      } else {
        setAccountMenuOpen(pop.matches(':popover-open'));
      }
    };

    pop.addEventListener('toggle', handleToggle);
    return () => {
      pop.removeEventListener('toggle', handleToggle);
    };
  }, [user?.id]);

  // Subtle header elevation when scrolled
  useEffect(() => {
    const handleScroll = () => {
      setIsScrolled(window.scrollY > 8);
    };
    handleScroll();
    window.addEventListener('scroll', handleScroll, { passive: true });
    return () => {
      window.removeEventListener('scroll', handleScroll);
    };
  }, []);

  function handleSelectNavTab(tab: AppTab) {
    hidePopoverSafe(navListRef.current as PopoverEl | null);
    onSelectTab(tab);
  }

  function handleQuickSubmit(e: React.FormEvent) {
    e.preventDefault();
    const text = quickDraft.trim();
    setQuickDraft('');
    onStartQuickList(text || undefined);
  }

  return (
    <>
      <a href="#main-content" className="bv-skip-link">
        Skip to content
      </a>

      <header
        ref={headerRef}
        className={`bv-header sticky top-0 z-30 border-b border-[var(--border-default)] bg-[color-mix(in_srgb,var(--bg-surface)_92%,transparent)] backdrop-blur-md ${
          isWide ? 'is-wide' : ''
        } ${isScrolled ? 'is-scrolled' : ''}`}
      >
        <div className="mx-auto max-w-7xl px-2.5 sm:px-6">
          <div
            ref={innerRef}
            className="bv-header-inner flex h-15 sm:h-16 items-center justify-between gap-2 sm:gap-3"
          >
            {/* Desktop/tablet primary navigation (mobile uses MobileBottomNav to avoid duplication) */}
            {!isMobileViewport ? (
              <nav aria-label="Primary navigation" className="bv-nav flex items-center">
              <button
                type="button"
                popoverTarget={navMenuId}
                popoverTargetAction="toggle"
                aria-controls={navMenuId}
                aria-expanded={navMenuOpen}
                data-testid="nav-menu-button"
                className="bv-btn bv-btn-secondary bv-nav-menu-btn text-xs px-2 sm:px-2.5 py-1.5"
              >
                {navMenuOpen ? (
                  <X className="w-4 h-4 shrink-0" aria-hidden="true" />
                ) : (
                  <Menu className="w-4 h-4 shrink-0" aria-hidden="true" />
                )}
                <span className="sr-only sm:not-sr-only">Menu</span>
              </button>

              <ul
                id={navMenuId}
                ref={navListRef}
                data-testid="primary-nav-list"
                className="bv-nav-list"
              >
                {visibleNavItems.map((item) => {
                  const Icon = item.icon;
                  const active = activeTab === item.id;
                  return (
                    <li key={item.id} className="list-none">
                      <button
                        type="button"
                        onClick={() => handleSelectNavTab(item.id)}
                        aria-current={active ? 'page' : undefined}
                        className="bv-nav-item"
                      >
                        <span className="flex items-center gap-2.5 min-w-0">
                          <span className="bv-nav-item-icon" aria-hidden="true">
                            <Icon className="w-4 h-4" />
                          </span>
                          <span className="min-w-0">
                            <span className="block truncate">
                              {item.shortLabel}
                              {item.srSuffix ? (
                                <span className="visually-hidden">{item.srSuffix}</span>
                              ) : null}
                            </span>
                            <span className="bv-nav-item-desc">{item.description}</span>
                          </span>
                        </span>

                        {item.id === 'trades' && pendingTradesCount > 0 ? (
                          <span
                            className="rounded-full px-1.5 py-0.5 text-[10px] font-bold leading-none shrink-0"
                            style={{
                              backgroundColor: 'var(--brand-primary)',
                              color: 'var(--brand-primary-fg)',
                            }}
                          >
                            {pendingTradesCount}
                          </span>
                        ) : null}
                      </button>
                    </li>
                  );
                })}

                {/* Narrow-only theme picker inside navigation popover */}
                <li
                  role="presentation"
                  className="bv-nav-mobile-only mt-1.5 border-t border-[var(--border-default)] pt-2.5 px-1 space-y-2.5"
                >
                  <div className="space-y-1">
                    <span className="block px-1 text-[10px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
                      Appearance
                    </span>
                    <div className="grid grid-cols-3 gap-1 rounded-lg bg-[var(--bg-subtle)] p-1">
                      {THEME_OPTIONS.map((opt) => {
                        const OptIcon = opt.icon;
                        const selected = theme === opt.id;
                        return (
                          <button
                            key={opt.id}
                            type="button"
                            aria-pressed={selected}
                            onClick={() => onSetTheme(opt.id)}
                            className={`bv-btn text-[11px] py-1.5 px-2 ${
                              selected
                                ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-sm'
                                : 'bv-btn-ghost'
                            }`}
                          >
                            <OptIcon className="w-3.5 h-3.5" aria-hidden="true" />
                            <span>{opt.label}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                  {canInstallApp ? (
                    <button
                      type="button"
                      onClick={() => {
                        hidePopoverSafe(navListRef.current as PopoverEl | null);
                        onInstallApp();
                      }}
                      className="bv-btn bv-btn-secondary w-full justify-start text-xs px-2.5 py-2"
                    >
                      <Download className="w-4 h-4 shrink-0" aria-hidden="true" />
                      <span>Install App</span>
                    </button>
                  ) : null}
                </li>
              </ul>
            </nav>
            ) : null}

            {/* Right actions */}
            <div className="bv-header-actions flex items-center gap-1 sm:gap-2">
              {user ? (
                <>
                  <div
                    data-testid="nav-list-pill"
                    className={`flex items-stretch flex-1 min-w-0 sm:flex-initial sm:max-w-none rounded-xl border bg-[var(--bg-subtle)] overflow-hidden focus-within:border-[var(--brand-primary)] focus-within:ring-2 focus-within:ring-[color-mix(in_srgb,var(--brand-primary)_22%,transparent)] ${
                      activeTab === 'list'
                        ? 'border-[var(--brand-primary)]'
                        : 'border-[var(--border-default)]'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={onOpenSingleList}
                      data-testid="list-single-button"
                      aria-label="List single item"
                      title="List a single item"
                      aria-current={activeTab === 'list' && listMode === 'single' ? 'page' : undefined}
                      className="inline-flex items-center justify-center px-2.5 py-1.5 rounded-none bg-[var(--brand-primary)] text-[var(--brand-primary-fg)] hover:bg-[var(--brand-primary-hover)] transition-colors cursor-pointer shrink-0 focus-visible:outline-2 focus-visible:outline-[var(--brand-primary)] focus-visible:-outline-offset-2"
                    >
                      <Plus className="w-4 h-4 shrink-0" aria-hidden="true" />
                    </button>

                    <form
                      onSubmit={handleQuickSubmit}
                      className="flex items-center flex-1 min-w-0"
                    >
                      <input
                        type="text"
                        value={quickDraft}
                        onChange={(e) => setQuickDraft(e.target.value)}
                        placeholder="Quick-list with AI…"
                        aria-label="Quick-list multiple items with AI"
                        data-testid="nav-quick-list-input"
                        className="w-0 flex-1 min-w-0 sm:flex-none sm:w-44 lg:w-60 xl:w-76 bg-transparent px-2 sm:px-2.5 py-1.5 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none"
                      />
                      <input
                        ref={navPhotoInputRef}
                        type="file"
                        accept="image/png,image/jpeg,image/webp,image/gif"
                        multiple
                        data-testid="nav-photo-list-input"
                        onChange={(e) => {
                          const files = Array.from(e.target.files ?? []);
                          e.target.value = '';
                          if (files.length === 0) return;
                          const text = quickDraft.trim();
                          setQuickDraft('');
                          onStartQuickListWithImages(files, text || undefined);
                        }}
                        className="sr-only"
                      />
                      <button
                        type="button"
                        data-testid="nav-photo-list-button"
                        aria-label="Auto-list from photo"
                        title="Auto-list from photo"
                        onClick={() => navPhotoInputRef.current?.click()}
                        className="inline-flex items-center justify-center px-1.5 py-1.5 text-[var(--text-secondary)] hover:text-[var(--brand-primary)] hover:bg-[var(--bg-surface)] transition-colors cursor-pointer shrink-0 focus-visible:outline-2 focus-visible:outline-[var(--brand-primary)] focus-visible:-outline-offset-2"
                      >
                        <Camera className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                      </button>
                      {(() => {
                        const isOnQuickList = activeTab === 'list' && listMode === 'quick';
                        const hasDraftText = Boolean(quickDraft.trim());
                        const showExtracting =
                          !hasDraftText && !isOnQuickList && Boolean(quickListSession?.busy);
                        const draftCount = quickListSession?.draftCount ?? 0;
                        const showDraftBadge =
                          !hasDraftText && !isOnQuickList && !showExtracting && draftCount > 0;
                        const submitLabel = hasDraftText
                          ? 'Extract listings with AI'
                          : showExtracting
                            ? 'Quick-List extracting — click to return'
                            : showDraftBadge
                              ? `Return to Quick-List (${draftCount} draft${draftCount === 1 ? '' : 's'})`
                              : 'Open Quick-List (AI)';
                        return (
                          <button
                            type="submit"
                            data-testid="nav-quick-list-submit"
                            aria-label={submitLabel}
                            title={submitLabel}
                            aria-current={isOnQuickList ? 'page' : undefined}
                            className="inline-flex items-center justify-center px-2 py-1.5 text-[var(--brand-primary)] hover:bg-[var(--bg-surface)] transition-colors cursor-pointer shrink-0 focus-visible:outline-2 focus-visible:outline-[var(--brand-primary)] focus-visible:-outline-offset-2"
                          >
                            {hasDraftText ? (
                              <ArrowRight className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                            ) : showExtracting ? (
                              <Loader2
                                className="w-3.5 h-3.5 bv-ai-spin shrink-0"
                                aria-hidden="true"
                              />
                            ) : showDraftBadge ? (
                              <>
                                <Zap className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                                <span
                                  data-testid="nav-quick-list-draft-count"
                                  className="ml-1 rounded-full bg-[var(--brand-soft)] px-1.5 text-[10px] font-bold leading-4 text-[var(--brand-soft-fg)]"
                                >
                                  {draftCount}
                                </span>
                              </>
                            ) : (
                              <Zap className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                            )}
                          </button>
                        );
                      })()}
                    </form>
                  </div>

                  <AiStatusBadge
                    byoConnection={byoConnection}
                    platformAiProvider={platformAiProvider}
                    healthStatus={healthStatus}
                    isCheckingHealth={isCheckingHealth}
                    hideWhenIdleOnMobile
                    onRefreshHealth={onRefreshHealth}
                    onOpenConnectAi={onOpenConnectAi}
                    onOpenActivityTarget={onOpenAiActivityTarget}
                  />

                  {experimentsMode ? (
                    <button
                      type="button"
                      data-testid="nav-comms-button"
                      onClick={onOpenComms}
                      aria-label={
                        unreadCommsCount > 0
                          ? `Messages (${unreadCommsCount} unread)`
                          : 'Messages & Threads'
                      }
                      title="Messages & Threads"
                      className="relative inline-flex h-8 w-8 items-center justify-center rounded-full border border-[var(--border-default)] bg-[var(--bg-subtle)] text-[var(--text-secondary)] hover:border-[var(--brand-primary)] hover:text-[var(--brand-primary)] transition-colors cursor-pointer shrink-0"
                    >
                      <MessageSquare className="w-4 h-4" aria-hidden="true" />
                      {unreadCommsCount > 0 ? (
                        <span
                          data-testid="nav-comms-unread-badge"
                          className="absolute -top-1 -right-1 rounded-full bg-[var(--brand-primary)] text-[var(--brand-primary-fg)] px-1 min-w-4 h-4 text-[10px] font-bold flex items-center justify-center"
                        >
                          {unreadCommsCount > 99 ? '99+' : unreadCommsCount}
                        </span>
                      ) : null}
                    </button>
                  ) : null}

                  <NotificationBell
                    notifications={notifications}
                    unreadCount={unreadNotificationsCount}
                    permission={notificationPermission}
                    isDeviceSubscribed={isPushSubscribed}
                    isIosSafariNotInstalled={isIosSafariNotInstalled}
                    pushBusy={pushBusy}
                    onMarkRead={onMarkNotificationRead}
                    onMarkAllRead={onMarkAllNotificationsRead}
                    onNavigate={onNavigateNotification}
                    onEnablePush={onEnablePush}
                    onOpenIosGuide={onOpenIosGuide}
                    onOpenSettings={() => onOpenProfile('notifications')}
                  />

                  <div className="relative inline-flex items-center">
                    <button
                      type="button"
                      popoverTarget={accountMenuId}
                      popoverTargetAction="toggle"
                      aria-controls={accountMenuId}
                      aria-expanded={accountMenuOpen}
                      data-testid="account-menu-button"
                      title={`${user.name} — Account`}
                      aria-label={`${user.name} — open account menu`}
                      className={`bv-account-trigger inline-flex h-8 w-8 items-center justify-center rounded-full border p-0 overflow-hidden cursor-pointer shrink-0 transition-shadow focus-visible:outline-2 focus-visible:outline-[var(--brand-primary)] focus-visible:outline-offset-2 ${
                        accountMenuOpen
                          ? 'border-[var(--brand-primary)] ring-2 ring-[color-mix(in_srgb,var(--brand-primary)_28%,transparent)]'
                          : 'border-[var(--border-default)] hover:border-[var(--border-strong)]'
                      }`}
                      style={
                        user.image
                          ? undefined
                          : {
                              backgroundColor: 'var(--brand-soft)',
                              color: 'var(--brand-soft-fg)',
                            }
                      }
                    >
                      {user.image ? (
                        <img
                          src={user.image}
                          alt=""
                          className="h-full w-full object-cover"
                        />
                      ) : (
                        <span className="text-[11px] font-bold leading-none" aria-hidden="true">
                          {getInitials(user.name)}
                        </span>
                      )}
                    </button>

                    <div
                      id={accountMenuId}
                      ref={accountPopoverRef}
                      popover="auto"
                      data-testid="account-menu-popover"
                      className="bv-account-popover bv-card w-[min(90vw,18.5rem)] p-3 text-[var(--text-primary)] shadow-xl"
                    >
                      <div className="space-y-3">
                        {/* Identity summary */}
                        <div className="flex items-center gap-2.5 border-b border-[var(--border-default)] pb-2.5">
                          {user.image ? (
                            <img
                              src={user.image}
                              alt=""
                              className="w-9 h-9 rounded-full object-cover shrink-0"
                            />
                          ) : (
                            <span
                              className="flex h-9 w-9 items-center justify-center rounded-full text-xs font-extrabold shrink-0"
                              style={{
                                backgroundColor: 'var(--brand-soft)',
                                color: 'var(--brand-soft-fg)',
                              }}
                              aria-hidden="true"
                            >
                              {getInitials(user.name)}
                            </span>
                          )}
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-1.5">
                              <span className="text-sm font-bold text-[var(--text-primary)] truncate">
                                {user.name}
                              </span>
                              {user.role === 'admin' ? (
                                <span
                                  className="rounded-full px-1.5 py-0.5 text-[10px] font-bold uppercase shrink-0"
                                  style={{
                                    backgroundColor: 'var(--accent-indigo-soft)',
                                    color: 'var(--accent-indigo)',
                                  }}
                                >
                                  Admin
                                </span>
                              ) : null}
                            </div>
                            <p className="text-[11px] text-[var(--text-muted)] truncate">
                              {user.email}
                            </p>
                            <p className="text-[10px] text-[var(--text-secondary)] mt-0.5">
                              {user.tradesCompleted} swaps
                              {user.ratingsCount > 0
                                ? ` · ${user.ratingAvg.toFixed(1)}★ (${user.ratingsCount})`
                                : ''}
                            </p>
                          </div>
                        </div>

                        {/* Primary Profile & Preferences shortcut */}
                        <div className="space-y-1">
                          <button
                            type="button"
                            data-testid="account-profile-button"
                            onClick={() => {
                              hidePopoverSafe(accountPopoverRef.current as PopoverEl | null);
                              onOpenProfile('profile');
                            }}
                            className="w-full flex items-start gap-2.5 rounded-xl border border-[var(--brand-primary)]/30 bg-[var(--brand-soft)]/45 hover:bg-[var(--brand-soft)]/75 px-2.5 py-2 text-left transition-colors cursor-pointer"
                          >
                            <UserCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-[var(--brand-primary)]" aria-hidden="true" />
                            <span className="min-w-0 flex-1">
                              <span className="block text-xs font-bold text-[var(--text-primary)]">
                                Profile &amp; Locations
                              </span>
                              <span className="block text-[10px] text-[var(--text-secondary)] truncate">
                                <MapPin className="w-2.5 h-2.5 inline mr-0.5 -mt-0.5" aria-hidden="true" />
                                {(user.locations?.find((l) => l.isDefault) ?? user.locations?.[0])
                                  ? `Settings, theme & AI · ${(user.locations?.find((l) => l.isDefault) ?? user.locations?.[0])?.displayArea} · ${user.logisticsPreferences?.maxDistanceKm ?? 25} km`
                                  : `Settings, theme & AI · Set location · ${user.logisticsPreferences?.maxDistanceKm ?? 25} km`}
                              </span>
                            </span>
                          </button>
                        </div>

                        {/* 3-way Theme segmented control */}
                        <div className="space-y-1">
                          <span className="block text-[10px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
                            Appearance
                          </span>
                          <div className="grid grid-cols-3 gap-1 rounded-lg bg-[var(--bg-subtle)] p-1">
                            {THEME_OPTIONS.map((opt) => {
                              const OptIcon = opt.icon;
                              const selected = theme === opt.id;
                              return (
                                <button
                                  key={opt.id}
                                  type="button"
                                  aria-pressed={selected}
                                  onClick={() => onSetTheme(opt.id)}
                                  className={`bv-btn text-[11px] py-1.5 px-2 ${
                                    selected
                                      ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-sm'
                                      : 'bv-btn-ghost'
                                  }`}
                                >
                                  <OptIcon className="w-3.5 h-3.5" aria-hidden="true" />
                                  <span>{opt.label}</span>
                                </button>
                              );
                            })}
                          </div>
                        </div>

                        {/* Account actions */}
                        <div className="space-y-1">
                          <button
                            type="button"
                            data-testid="account-my-listings-button"
                            onClick={() => {
                              hidePopoverSafe(accountPopoverRef.current as PopoverEl | null);
                              onOpenMyListings();
                            }}
                            className="bv-btn bv-btn-ghost w-full justify-start text-xs px-2.5 py-2"
                          >
                            <Package className="w-4 h-4 shrink-0" aria-hidden="true" />
                            <span>My Listings</span>
                          </button>

                          <button
                            type="button"
                            onClick={() => {
                              hidePopoverSafe(accountPopoverRef.current as PopoverEl | null);
                              onSelectTab('projects');
                            }}
                            className="bv-btn bv-btn-ghost w-full justify-start text-xs px-2.5 py-2"
                          >
                            <FolderKanban className="w-4 h-4 shrink-0" aria-hidden="true" />
                            <span>My Projects</span>
                          </button>

                          {user.role === 'admin' ? (
                            <button
                              type="button"
                              onClick={() => {
                                hidePopoverSafe(accountPopoverRef.current as PopoverEl | null);
                                onSelectTab('admin');
                              }}
                              className="bv-btn bv-btn-ghost w-full justify-start text-xs px-2.5 py-2"
                            >
                              <Shield className="w-4 h-4 shrink-0" aria-hidden="true" />
                              <span>Admin Learning</span>
                            </button>
                          ) : null}

                          {canInstallApp ? (
                            <button
                              type="button"
                              onClick={() => {
                                hidePopoverSafe(accountPopoverRef.current as PopoverEl | null);
                                onInstallApp();
                              }}
                              className="bv-btn bv-btn-ghost w-full justify-start text-xs px-2.5 py-2"
                            >
                              <Download className="w-4 h-4 shrink-0" aria-hidden="true" />
                              <span>Install App</span>
                            </button>
                          ) : null}
                        </div>

                        <div className="border-t border-[var(--border-default)] pt-2">
                          <button
                            type="button"
                            onClick={() => {
                              hidePopoverSafe(accountPopoverRef.current as PopoverEl | null);
                              onSignOut();
                            }}
                            className="bv-btn bv-btn-danger w-full justify-start text-xs px-2.5 py-2"
                          >
                            <LogOut className="w-4 h-4 shrink-0" aria-hidden="true" />
                            <span>Sign Out</span>
                          </button>
                        </div>
                      </div>
                    </div>
                  </div>
                </>
              ) : (
                <>
                  <AiStatusBadge
                    byoConnection={byoConnection}
                    platformAiProvider={platformAiProvider}
                    healthStatus={healthStatus}
                    isCheckingHealth={isCheckingHealth}
                    onRefreshHealth={onRefreshHealth}
                    onOpenConnectAi={onOpenConnectAi}
                    onOpenActivityTarget={onOpenAiActivityTarget}
                  />

                  <button
                    type="button"
                    onClick={onCycleTheme}
                    className="bv-btn bv-btn-ghost inline-flex p-2"
                    title={`Theme: ${theme} (click to switch)`}
                    aria-label={`Switch theme, current is ${theme}`}
                  >
                    <ThemeIcon className="w-4 h-4" aria-hidden="true" />
                  </button>

                  <button
                    type="button"
                    onClick={onOpenAuth}
                    className="bv-btn bv-btn-primary text-xs px-3 sm:px-3.5 py-1.5"
                  >
                    <LogIn className="w-4 h-4 shrink-0" aria-hidden="true" />
                    <span>Sign In</span>
                  </button>
                </>
              )}
            </div>
          </div>
        </div>
      </header>
    </>
  );
}
