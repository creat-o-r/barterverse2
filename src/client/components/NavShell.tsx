import {
  ArrowLeftRight,
  Brain,
  Compass,
  FolderKanban,
  LogIn,
  LogOut,
  Monitor,
  Moon,
  Plus,
  Shield,
  Sparkles,
  Sun,
  UserCircle2,
  Zap,
} from 'lucide-react';
import type { UserProfileDTO } from '../lib/api';
import type { ByoAiConnection } from '../lib/byo-ai/types';
import type { ThemePreference } from '../lib/theme';

export type AppTab = 'discover' | 'quick-list' | 'matches' | 'projects' | 'trades' | 'admin';

interface NavShellProps {
  activeTab: AppTab;
  onSelectTab: (tab: AppTab) => void;
  user: UserProfileDTO | null;
  byoConnection: ByoAiConnection | null;
  theme: ThemePreference;
  onCycleTheme: () => void;
  onOpenAuth: () => void;
  onSignOut: () => void;
  onOpenCreateItem: () => void;
  onOpenConnectAi: () => void;
  onOpenProfile: () => void;
  pendingTradesCount: number;
}

const NAV_ITEMS: Array<{ id: AppTab; label: string; icon: typeof Compass; adminOnly?: boolean }> = [
  { id: 'discover', label: 'Discover', icon: Compass },
  { id: 'quick-list', label: 'Quick-List', icon: Zap },
  { id: 'matches', label: 'Matches & Cycles', icon: Sparkles },
  { id: 'projects', label: 'Projects', icon: FolderKanban },
  { id: 'trades', label: 'Trades & Chat', icon: ArrowLeftRight },
  { id: 'admin', label: 'Admin Learning', icon: Shield, adminOnly: true },
];

export function NavShell({
  activeTab,
  onSelectTab,
  user,
  byoConnection,
  theme,
  onCycleTheme,
  onOpenAuth,
  onSignOut,
  onOpenCreateItem,
  onOpenConnectAi,
  onOpenProfile,
  pendingTradesCount,
}: NavShellProps) {
  const ThemeIcon = theme === 'dark' ? Moon : theme === 'light' ? Sun : Monitor;

  return (
    <header className="sticky top-0 z-30 border-b border-[var(--border-default)] bg-[color-mix(in_srgb,var(--bg-surface)_92%,transparent)] backdrop-blur-md">
      <div className="mx-auto max-w-7xl px-4 sm:px-6">
        <div className="flex h-16 items-center justify-between gap-3">
          {/* Brand */}
          <div className="flex items-center gap-6 min-w-0">
            <button
              type="button"
              onClick={() => onSelectTab('discover')}
              className="flex items-center gap-2.5 text-left cursor-pointer bg-transparent border-0 p-0"
            >
              <span
                className="flex h-9 w-9 items-center justify-center rounded-xl font-display font-extrabold text-sm shadow-sm"
                style={{
                  backgroundColor: 'var(--brand-primary)',
                  color: 'var(--brand-primary-fg)',
                }}
              >
                BV
              </span>
              <div className="leading-tight">
                <span className="font-display font-extrabold text-base tracking-tight text-[var(--text-primary)] block">
                  BarterVerse <span className="text-[var(--brand-primary)]">v2</span>
                </span>
                <span className="text-[11px] text-[var(--text-muted)] hidden sm:block">
                  Zero-Vault Multi-Party Barter
                </span>
              </div>
            </button>

            {/* Desktop navigation */}
            <nav aria-label="Primary navigation" className="hidden lg:flex items-center gap-1">
              {NAV_ITEMS.filter((item) => !item.adminOnly || user?.role === 'admin').map((item) => {
                const Icon = item.icon;
                const active = activeTab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => onSelectTab(item.id)}
                    className={`bv-btn text-xs px-3 py-2 ${
                      active
                        ? 'bg-[var(--brand-soft)] text-[var(--brand-soft-fg)]'
                        : 'bv-btn-ghost'
                    }`}
                  >
                    <Icon className="w-4 h-4" />
                    <span>{item.label}</span>
                    {item.id === 'trades' && pendingTradesCount > 0 ? (
                      <span
                        className="ml-0.5 rounded-full px-1.5 py-0.5 text-[10px] font-bold"
                        style={{
                          backgroundColor: 'var(--brand-primary)',
                          color: 'var(--brand-primary-fg)',
                        }}
                      >
                        {pendingTradesCount}
                      </span>
                    ) : null}
                  </button>
                );
              })}
            </nav>
          </div>

          {/* Right actions */}
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onOpenConnectAi}
              className="bv-btn bv-btn-secondary text-xs px-2.5 py-1.5"
              title="Configure Zero-Vault Browser BYO-AI"
            >
              <Brain
                className="w-3.5 h-3.5"
                style={{ color: byoConnection ? 'var(--accent-emerald)' : 'var(--text-muted)' }}
              />
              <span className="hidden sm:inline">
                {byoConnection ? `AI: ${byoConnection.provider.split('_')[0]}` : 'Connect AI'}
              </span>
            </button>

            <button
              type="button"
              onClick={onCycleTheme}
              className="bv-btn bv-btn-ghost p-2"
              title={`Theme: ${theme} (click to switch)`}
              aria-label={`Switch theme, current is ${theme}`}
            >
              <ThemeIcon className="w-4 h-4" />
            </button>

            {user ? (
              <>
                <button
                  type="button"
                  onClick={onOpenCreateItem}
                  className="bv-btn bv-btn-primary text-xs px-3 py-2"
                >
                  <Plus className="w-4 h-4" />
                  <span className="hidden sm:inline">List Item</span>
                </button>
                <button
                  type="button"
                  onClick={onOpenProfile}
                  className="bv-btn bv-btn-secondary text-xs px-2.5 py-1.5"
                  title="Profile, locations & preferences"
                >
                  <UserCircle2 className="w-4 h-4" />
                  <span className="max-w-[7rem] truncate hidden md:inline">{user.name}</span>
                </button>
                <button
                  type="button"
                  onClick={onSignOut}
                  className="bv-btn bv-btn-ghost p-2"
                  title="Sign out"
                  aria-label="Sign out"
                >
                  <LogOut className="w-4 h-4" />
                </button>
              </>
            ) : (
              <button
                type="button"
                onClick={onOpenAuth}
                className="bv-btn bv-btn-primary text-xs px-3.5 py-2"
              >
                <LogIn className="w-4 h-4" />
                <span>Sign In</span>
              </button>
            )}
          </div>
        </div>

        {/* Mobile / tablet nav row */}
        <nav
          aria-label="Mobile navigation"
          className="flex lg:hidden items-center gap-1 overflow-x-auto pb-2.5 pt-0.5"
        >
          {NAV_ITEMS.filter((item) => !item.adminOnly || user?.role === 'admin').map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onSelectTab(item.id)}
                className={`bv-btn text-xs px-2.5 py-1.5 whitespace-nowrap shrink-0 ${
                  active ? 'bg-[var(--brand-soft)] text-[var(--brand-soft-fg)]' : 'bv-btn-ghost'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                <span>{item.label}</span>
                {item.id === 'trades' && pendingTradesCount > 0 ? (
                  <span
                    className="rounded-full px-1.5 py-0.2 text-[10px] font-bold"
                    style={{
                      backgroundColor: 'var(--brand-primary)',
                      color: 'var(--brand-primary-fg)',
                    }}
                  >
                    {pendingTradesCount}
                  </span>
                ) : null}
              </button>
            );
          })}
        </nav>
      </div>
    </header>
  );
}
