import { useEffect, useState } from 'react';
import { ArrowLeftRight, Compass, PlusCircle, Sparkles } from 'lucide-react';
import type { AppTab } from './NavShell';

interface MobileBottomNavProps {
  activeTab: AppTab;
  pendingTradesCount: number;
  onSelectTab: (tab: AppTab) => void;
  onOpenList: () => void;
}

export function MobileBottomNav({
  activeTab,
  pendingTradesCount,
  onSelectTab,
  onOpenList,
}: MobileBottomNavProps) {
  const [isMobileViewport, setIsMobileViewport] = useState<boolean>(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return false;
    return window.matchMedia('(max-width: 639px)').matches;
  });

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return undefined;
    const mq = window.matchMedia('(max-width: 639px)');
    const sync = () => setIsMobileViewport(mq.matches);
    sync();
    mq.addEventListener('change', sync);
    return () => mq.removeEventListener('change', sync);
  }, []);

  if (!isMobileViewport) {
    return null;
  }
  const items: Array<{
    id: AppTab;
    label: string;
    icon: typeof Compass;
    badge?: number;
    onClick: () => void;
  }> = [
    {
      id: 'discover',
      label: 'Discover',
      icon: Compass,
      onClick: () => onSelectTab('discover'),
    },
    {
      id: 'list',
      label: 'List',
      icon: PlusCircle,
      onClick: onOpenList,
    },
    {
      id: 'matches',
      label: 'Matches',
      icon: Sparkles,
      onClick: () => onSelectTab('matches'),
    },
    {
      id: 'trades',
      label: 'Trades',
      icon: ArrowLeftRight,
      badge: pendingTradesCount,
      onClick: () => onSelectTab('trades'),
    },
  ];

  return (
    <nav
      aria-label="Mobile quick navigation"
      data-testid="mobile-bottom-nav"
      className="bv-mobile-bottom-nav sm:hidden fixed inset-x-0 bottom-0 z-30 border-t border-[var(--border-default)] bg-[color-mix(in_srgb,var(--bg-surface)_94%,transparent)] backdrop-blur-md"
    >
      <div className="grid grid-cols-4 gap-1 px-2 pt-1.5 pb-1.5">
        {items.map((item) => {
          const Icon = item.icon;
          const active = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              data-testid={`mobile-nav-${item.id}`}
              aria-current={active ? 'page' : undefined}
              onClick={item.onClick}
              className={`relative flex flex-col items-center justify-center gap-0.5 rounded-xl py-1.5 px-1 text-[11px] font-semibold transition-colors cursor-pointer border-0 bg-transparent ${
                active
                  ? 'text-[var(--brand-primary)] bg-[var(--brand-soft)]/45'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              <span className="relative inline-flex">
                <Icon className="w-5 h-5" aria-hidden="true" />
                {item.badge && item.badge > 0 ? (
                  <span
                    className="absolute -top-1.5 -right-2.5 min-w-[1rem] h-4 px-1 rounded-full text-[9px] font-bold leading-none inline-flex items-center justify-center"
                    style={{
                      backgroundColor: 'var(--brand-primary)',
                      color: 'var(--brand-primary-fg)',
                    }}
                  >
                    {item.badge > 99 ? '99+' : item.badge}
                  </span>
                ) : null}
              </span>
              <span>{item.label}</span>
            </button>
          );
        })}
      </div>
    </nav>
  );
}
