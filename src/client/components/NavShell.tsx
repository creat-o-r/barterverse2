import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import {
  ArrowLeftRight,
  Brain,
  ChevronDown,
  Compass,
  FolderKanban,
  LogIn,
  LogOut,
  Menu,
  Monitor,
  Moon,
  Plus,
  Shield,
  Sparkles,
  Sun,
  UserCircle2,
  X,
  Zap,
} from 'lucide-react';
import { AiStatusBadge } from './AiStatusBadge';
import type { UserProfileDTO } from '../lib/api';
import type { ByoAiConnection } from '../lib/byo-ai/types';
import type { ThemePreference } from '../lib/theme';

export type AppTab = 'discover' | 'quick-list' | 'matches' | 'projects' | 'trades' | 'admin';

interface NavShellProps {
  activeTab: AppTab;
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
  onOpenCreateItem: () => void;
  onOpenConnectAi: () => void;
  onOpenProfile: () => void;
  pendingTradesCount: number;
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
  onOpenCreateItem,
  onOpenConnectAi,
  onOpenProfile,
  pendingTradesCount,
}: NavShellProps) {
  const navMenuId = useId();
  const listMenuId = useId();
  const accountMenuId = useId();

  const headerRef = useRef<HTMLElement>(null);
  const innerRef = useRef<HTMLDivElement>(null);
  const navListRef = useRef<HTMLUListElement>(null);
  const listPopoverRef = useRef<HTMLDivElement>(null);
  const accountPopoverRef = useRef<HTMLDivElement>(null);
  const lastWidthRef = useRef(0);
  const rafIdRef = useRef<number | null>(null);

  const [navMenuOpen, setNavMenuOpen] = useState(false);
  const [listMenuOpen, setListMenuOpen] = useState(false);
  const [accountMenuOpen, setAccountMenuOpen] = useState(false);
  const [isScrolled, setIsScrolled] = useState(false);

  const visibleNavItems = NAV_ITEMS.filter((item) => !item.adminOnly || user?.role === 'admin');
  const ThemeIcon = theme === 'dark' ? Moon : theme === 'light' ? Sun : Monitor;

  const syncNavLayout = useCallback((force = false) => {
    const header = headerRef.current;
    const inner = innerRef.current;
    const list = navListRef.current as PopoverEl | null;
    if (!header || !inner || !list) return;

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
      setNavMenuOpen(false);
    } else {
      header.classList.remove('is-wide');
      list.setAttribute('popover', 'auto');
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
  }, []);

  // Measure auto-fit inline vs collapsed popover navigation
  useLayoutEffect(() => {
    const header = headerRef.current;
    const list = navListRef.current;
    if (!header || !list) return;

    let disposed = false;
    syncNavLayout(true);

    const observer = new ResizeObserver(() => {
      if (!disposed) {
        syncNavLayout(false);
      }
    });
    observer.observe(header);
    observer.observe(list);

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
    user?.role,
    Boolean(user),
    pendingTradesCount,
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
  }, []);

  // Sync aria-expanded for native list popover
  useEffect(() => {
    const pop = listPopoverRef.current;
    if (!pop) return;

    const handleToggle = (event: Event) => {
      const toggleEvent = event as Event & { newState?: string };
      if (typeof toggleEvent.newState === 'string') {
        setListMenuOpen(toggleEvent.newState === 'open');
      } else {
        setListMenuOpen(pop.matches(':popover-open'));
      }
    };

    pop.addEventListener('toggle', handleToggle);
    return () => {
      pop.removeEventListener('toggle', handleToggle);
    };
  }, [user?.id]);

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

  function handleMobileCreateItem() {
    hidePopoverSafe(navListRef.current as PopoverEl | null);
    onOpenCreateItem();
  }

  function handleMobileQuickList() {
    hidePopoverSafe(navListRef.current as PopoverEl | null);
    onSelectTab('quick-list');
  }

  return (
    <>
      <a href="#main-content" className="bv-skip-link">
        Skip to content
      </a>

      <header
        ref={headerRef}
        className={`bv-header sticky top-0 z-30 border-b border-[var(--border-default)] bg-[color-mix(in_srgb,var(--bg-surface)_92%,transparent)] backdrop-blur-md ${
          isScrolled ? 'is-scrolled' : ''
        }`}
      >
        <div className="mx-auto max-w-7xl px-2.5 sm:px-6">
          <div
            ref={innerRef}
            className="bv-header-inner flex h-15 sm:h-16 items-center justify-between gap-2 sm:gap-3"
          >
            {/* Brand */}
            <button
              type="button"
              onClick={() => handleSelectNavTab('discover')}
              className="bv-header-brand flex items-center gap-2 sm:gap-2.5 text-left cursor-pointer bg-transparent border-0 p-0 rounded-xl focus-visible:outline-2 focus-visible:outline-[var(--brand-primary)] focus-visible:outline-offset-2"
            >
              <span
                className="flex h-8 w-8 sm:h-9 sm:w-9 items-center justify-center rounded-xl font-display font-extrabold text-xs sm:text-sm shadow-sm shrink-0"
                style={{
                  backgroundColor: 'var(--brand-primary)',
                  color: 'var(--brand-primary-fg)',
                }}
                aria-hidden="true"
              >
                BV
              </span>
              <span className="leading-tight">
                <span className="font-display font-extrabold text-sm sm:text-base tracking-tight text-[var(--text-primary)] block">
                  BarterVerse <span className="text-[var(--brand-primary)] hidden sm:inline">v2</span>
                </span>
                <span className="text-[11px] text-[var(--text-muted)] hidden xl:block">
                  Zero-Vault Multi-Party Barter
                </span>
              </span>
            </button>

            {/* Single unified navigation landmark (inline on wide, native popover when collapsed) */}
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
                <span className="visually-hidden sm:not-sr-only">Menu</span>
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

                {/* Narrow-only quick actions & theme picker inside navigation popover */}
                <li
                  role="presentation"
                  className="bv-nav-mobile-only mt-1.5 border-t border-[var(--border-default)] pt-2.5 px-1 space-y-2.5"
                >
                  {user ? (
                    <div className="grid grid-cols-2 gap-1.5">
                      <button
                        type="button"
                        onClick={handleMobileQuickList}
                        className="bv-btn bv-btn-primary text-xs py-2 px-2.5"
                      >
                        <Zap className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                        <span>Quick-List</span>
                      </button>
                      <button
                        type="button"
                        onClick={handleMobileCreateItem}
                        className="bv-btn bv-btn-secondary text-xs py-2 px-2.5"
                      >
                        <Plus className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                        <span>List Item</span>
                      </button>
                    </div>
                  ) : null}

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
                </li>
              </ul>
            </nav>

            {/* Right actions */}
            <div className="bv-header-actions flex items-center gap-1 sm:gap-2">
              <AiStatusBadge
                byoConnection={byoConnection}
                platformAiProvider={platformAiProvider}
                healthStatus={healthStatus}
                isCheckingHealth={isCheckingHealth}
                onRefreshHealth={onRefreshHealth}
                onOpenConnectAi={onOpenConnectAi}
              />

              {user ? (
                <>
                  <div className="relative inline-flex items-center">
                    <button
                      type="button"
                      popoverTarget={listMenuId}
                      popoverTargetAction="toggle"
                      aria-controls={listMenuId}
                      aria-expanded={listMenuOpen}
                      data-testid="list-menu-button"
                      className="bv-btn bv-btn-primary bv-list-trigger text-xs px-2 sm:px-3 py-1.5 gap-1 sm:gap-1.5"
                    >
                      <Plus className="w-4 h-4 shrink-0" aria-hidden="true" />
                      <span className="visually-hidden sm:not-sr-only">List</span>
                      <ChevronDown
                        className={`w-3.5 h-3.5 shrink-0 transition-transform duration-150 ${
                          listMenuOpen ? 'rotate-180' : ''
                        }`}
                        aria-hidden="true"
                      />
                    </button>

                    <div
                      id={listMenuId}
                      ref={listPopoverRef}
                      popover="auto"
                      data-testid="list-menu-popover"
                      className="bv-list-popover bv-card w-[min(90vw,19.5rem)] p-2 text-[var(--text-primary)] shadow-xl"
                    >
                      <div className="space-y-1">
                        <button
                          type="button"
                          onClick={() => {
                            hidePopoverSafe(listPopoverRef.current as PopoverEl | null);
                            onSelectTab('quick-list');
                          }}
                          className="bv-btn bv-btn-ghost w-full justify-start text-left px-2.5 py-2.5 rounded-xl"
                        >
                          <span
                            className="flex h-8 w-8 items-center justify-center rounded-lg shrink-0"
                            style={{
                              backgroundColor: 'var(--brand-soft)',
                              color: 'var(--brand-soft-fg)',
                            }}
                            aria-hidden="true"
                          >
                            <Zap className="w-4 h-4" />
                          </span>
                          <span className="min-w-0 flex-1">
                            <span className="flex items-center gap-1.5 text-xs font-bold text-[var(--text-primary)]">
                              <span>Quick-List with AI</span>
                              <span
                                className="rounded-full px-1.5 py-0.5 text-[10px] font-bold"
                                style={{
                                  backgroundColor: 'var(--brand-soft)',
                                  color: 'var(--brand-soft-fg)',
                                }}
                              >
                                Fast
                              </span>
                            </span>
                            <span className="block text-[11px] font-normal text-[var(--text-muted)] mt-0.5 leading-snug whitespace-normal">
                              Describe what you have &amp; want — AI drafts cards
                            </span>
                          </span>
                        </button>

                        <button
                          type="button"
                          onClick={() => {
                            hidePopoverSafe(listPopoverRef.current as PopoverEl | null);
                            onOpenCreateItem();
                          }}
                          className="bv-btn bv-btn-ghost w-full justify-start text-left px-2.5 py-2.5 rounded-xl"
                        >
                          <span
                            className="flex h-8 w-8 items-center justify-center rounded-lg bg-[var(--bg-subtle)] text-[var(--text-secondary)] shrink-0"
                            aria-hidden="true"
                          >
                            <Plus className="w-4 h-4" />
                          </span>
                          <span className="min-w-0 flex-1">
                            <span className="block text-xs font-bold text-[var(--text-primary)]">
                              List Item
                            </span>
                            <span className="block text-[11px] font-normal text-[var(--text-muted)] mt-0.5 leading-snug whitespace-normal">
                              Single listing form with photos &amp; meetup details
                            </span>
                          </span>
                        </button>
                      </div>
                    </div>
                  </div>

                  <div className="relative inline-flex items-center">
                    <button
                      type="button"
                      popoverTarget={accountMenuId}
                      popoverTargetAction="toggle"
                      aria-controls={accountMenuId}
                      aria-expanded={accountMenuOpen}
                      data-testid="account-menu-button"
                      className="bv-btn bv-btn-secondary bv-account-trigger text-xs px-1.5 sm:px-2 py-1.5"
                    >
                      {user.image ? (
                        <img
                          src={user.image}
                          alt=""
                          className="w-5 h-5 rounded-full object-cover shrink-0"
                        />
                      ) : (
                        <span
                          className="flex h-5 w-5 items-center justify-center rounded-full text-[10px] font-bold shrink-0"
                          style={{
                            backgroundColor: 'var(--brand-soft)',
                            color: 'var(--brand-soft-fg)',
                          }}
                          aria-hidden="true"
                        >
                          {getInitials(user.name)}
                        </span>
                      )}
                      <span className="max-w-[6.5rem] truncate hidden md:inline">{user.name}</span>
                      <ChevronDown
                        className={`w-3.5 h-3.5 text-[var(--text-muted)] shrink-0 transition-transform duration-150 ${
                          accountMenuOpen ? 'rotate-180' : ''
                        }`}
                        aria-hidden="true"
                      />
                      <span className="visually-hidden"> — open account menu</span>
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
                            onClick={() => {
                              hidePopoverSafe(accountPopoverRef.current as PopoverEl | null);
                              onOpenProfile();
                            }}
                            className="bv-btn bv-btn-ghost w-full justify-start text-xs px-2.5 py-2"
                          >
                            <UserCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
                            <span>Profile &amp; Locations</span>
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

                          <button
                            type="button"
                            onClick={() => {
                              hidePopoverSafe(accountPopoverRef.current as PopoverEl | null);
                              onOpenConnectAi();
                            }}
                            className="bv-btn bv-btn-ghost w-full justify-start text-xs px-2.5 py-2"
                          >
                            <Brain className="w-4 h-4 shrink-0" aria-hidden="true" />
                            <span>AI Settings</span>
                          </button>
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
                  <button
                    type="button"
                    onClick={onCycleTheme}
                    className="bv-btn bv-btn-ghost hidden sm:inline-flex p-2"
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
