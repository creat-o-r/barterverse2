import { useEffect, useId, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeftRight,
  Check,
  Gift,
  HelpCircle,
  Scale,
  X,
} from 'lucide-react';
import {
  VALUE_TIERS,
  getTierParityInfo,
  getValueTierInfo,
  type ValueTierTone,
} from '../../core/domain/types';

function getTierPalette(tone: ValueTierTone): {
  bg: string;
  fg: string;
  accent: string;
  border: string;
} {
  switch (tone) {
    case 'slate':
      return {
        bg: 'var(--bg-subtle)',
        fg: 'var(--text-secondary)',
        accent: 'var(--text-muted)',
        border: 'var(--border-strong)',
      };
    case 'emerald':
      return {
        bg: 'var(--accent-emerald-soft)',
        fg: 'var(--accent-emerald)',
        accent: 'var(--accent-emerald)',
        border: 'var(--accent-emerald)',
      };
    case 'teal':
      return {
        bg: 'var(--brand-soft)',
        fg: 'var(--brand-soft-fg)',
        accent: 'var(--brand-primary)',
        border: 'var(--brand-primary)',
      };
    case 'indigo':
      return {
        bg: 'var(--accent-indigo-soft)',
        fg: 'var(--accent-indigo)',
        accent: 'var(--accent-indigo)',
        border: 'var(--accent-indigo)',
      };
    case 'amber':
      return {
        bg: 'var(--accent-amber-soft)',
        fg: 'var(--accent-amber)',
        accent: 'var(--accent-amber)',
        border: 'var(--accent-amber)',
      };
  }
}

function usePopoverToggleState() {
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
    return () => {
      el.removeEventListener('toggle', handleToggle);
    };
  }, []);

  function closePopover() {
    const el = popoverRef.current as (HTMLDivElement & { hidePopover?: () => void }) | null;
    try {
      el?.hidePopover?.();
    } catch {
      // Ignore if already closed
    }
  }

  return { popoverId, popoverRef, open, closePopover };
}

const BAR_HEIGHTS = [6, 8, 10, 12, 14] as const;

export function ValueTierMeter({
  tier,
  activeColor,
}: {
  tier: number;
  activeColor?: string;
}) {
  const info = getValueTierInfo(tier);
  const color = activeColor ?? getTierPalette(info.tone).accent;
  return (
    <span className="inline-flex items-end gap-[2px] shrink-0" aria-hidden="true">
      {BAR_HEIGHTS.map((height, idx) => {
        const filled = idx + 1 <= info.tier;
        return (
          <span
            key={height}
            className="w-[3px] rounded-full transition-colors"
            style={{
              height: `${height}px`,
              backgroundColor: filled ? color : 'var(--border-strong)',
              opacity: filled ? 1 : 0.45,
            }}
          />
        );
      })}
    </span>
  );
}

interface ValueTierPopoverPanelProps {
  highlightTier?: number;
  onClose: () => void;
}

export function ValueTierPopoverPanel({
  highlightTier,
  onClose,
}: ValueTierPopoverPanelProps) {
  const activeTier =
    typeof highlightTier === 'number' ? getValueTierInfo(highlightTier).tier : null;

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-2 border-b border-[var(--border-default)] pb-2">
        <div>
          <h3 className="text-sm font-bold text-[var(--text-primary)]">
            Swap Tier Guide (1–5)
          </h3>
          <p className="text-[11px] text-[var(--text-muted)]">
            No cash values — items &amp; skills are matched by relative barter weight
          </p>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close swap tier guide"
          className="bv-btn bv-btn-ghost p-1 rounded-lg"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <ul className="space-y-1.5 list-none p-0 m-0">
        {VALUE_TIERS.map((t) => {
          const palette = getTierPalette(t.tone);
          const isCurrent = activeTier === t.tier;
          return (
            <li
              key={t.tier}
              className="rounded-lg px-2.5 py-2 border text-xs flex items-start justify-between gap-2"
              style={{
                backgroundColor: isCurrent ? palette.bg : 'var(--bg-subtle)',
                borderColor: isCurrent ? palette.border : 'var(--border-default)',
              }}
            >
              <div className="space-y-0.5 min-w-0">
                <div className="flex flex-wrap items-center gap-1.5">
                  <ValueTierMeter tier={t.tier} activeColor={palette.accent} />
                  <span className="font-bold text-[var(--text-primary)]">
                    Tier {t.tier} · {t.label}
                  </span>
                  {isCurrent ? (
                    <span
                      className="rounded-full px-1.5 py-0.5 text-[10px] font-bold"
                      style={{
                        backgroundColor: 'var(--bg-surface)',
                        color: palette.fg,
                      }}
                    >
                      This item
                    </span>
                  ) : null}
                </div>
                <p className="text-[11px] text-[var(--text-muted)] leading-snug">
                  {t.examples}
                </p>
              </div>
              <span
                className="font-bold whitespace-nowrap shrink-0"
                style={{ color: palette.fg }}
              >
                {t.effortAnchor}
              </span>
            </li>
          );
        })}
      </ul>

      <p className="text-[11px] text-[var(--text-secondary)] border-t border-[var(--border-default)] pt-2 leading-relaxed">
        <strong>How matching uses tiers:</strong> Same tier = balanced · ±1 tier = close
        swap · ±2+ tiers = bundle to balance · Gifts = always fair.
      </p>
    </div>
  );
}

export interface ValueTierBadgeProps {
  tier: number;
  variant?: 'compact' | 'default' | 'full';
  interactive?: boolean;
  isGift?: boolean;
  className?: string;
}

export function ValueTierBadge({
  tier,
  variant = 'default',
  interactive = false,
  isGift = false,
  className = '',
}: ValueTierBadgeProps) {
  const info = getValueTierInfo(tier);
  const giftMode = isGift && variant !== 'full';
  const palette = giftMode ? getTierPalette('emerald') : getTierPalette(info.tone);
  const { popoverId, popoverRef, open, closePopover } = usePopoverToggleState();

  const labelText = giftMode
    ? variant === 'compact'
      ? 'Free share'
      : 'Free share · No swap needed'
    : variant === 'compact'
      ? `Tier ${info.tier} · ${info.label}`
      : variant === 'full'
        ? isGift
          ? `Free share · Tier ${info.tier} of 5 (${info.label})`
          : `Tier ${info.tier} of 5 · ${info.label} (${info.effortAnchor})`
        : `Tier ${info.tier} · ${info.label} (${info.effortAnchor})`;

  const pillTitle = isGift
    ? `Free share (Tier ${info.tier} of 5 · ${info.label}) — freely gifted, no equal swap expected`
    : `Tier ${info.tier} of 5 · ${info.label} (${info.effortAnchor}): ${info.examples}`;

  if (!interactive) {
    return (
      <span
        title={pillTitle}
        className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-semibold whitespace-nowrap ${className}`}
        style={{ backgroundColor: palette.bg, color: palette.fg }}
      >
        {giftMode ? (
          <Gift className="w-3 h-3 shrink-0" aria-hidden="true" />
        ) : (
          <ValueTierMeter tier={info.tier} activeColor={palette.accent} />
        )}
        <span>{labelText}</span>
      </span>
    );
  }

  return (
    <span className={`relative inline-flex items-center ${className}`}>
      <button
        type="button"
        popoverTarget={popoverId}
        aria-expanded={open}
        data-testid="value-tier-badge"
        title={pillTitle}
        className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-semibold whitespace-nowrap border-0 cursor-pointer transition hover:opacity-90"
        style={{ backgroundColor: palette.bg, color: palette.fg }}
      >
        {giftMode ? (
          <Gift className="w-3 h-3 shrink-0" aria-hidden="true" />
        ) : (
          <ValueTierMeter tier={info.tier} activeColor={palette.accent} />
        )}
        <span>{labelText}</span>
        <HelpCircle className="w-3 h-3 opacity-70 shrink-0" aria-hidden="true" />
      </button>

      <div
        id={popoverId}
        ref={popoverRef}
        popover="auto"
        className="bv-tier-popover bv-card w-[min(92vw,23rem)] p-3.5 text-left text-[var(--text-primary)] shadow-xl"
      >
        <ValueTierPopoverPanel highlightTier={info.tier} onClose={closePopover} />
      </div>
    </span>
  );
}

export interface ValueTierGuideButtonProps {
  highlightTier?: number;
  label?: string;
  className?: string;
}

export function ValueTierGuideButton({
  highlightTier,
  label = 'Swap Tiers (1–5)',
  className = '',
}: ValueTierGuideButtonProps) {
  const { popoverId, popoverRef, open, closePopover } = usePopoverToggleState();

  return (
    <div className={`relative inline-flex items-center ${className}`}>
      <button
        type="button"
        popoverTarget={popoverId}
        aria-expanded={open}
        data-testid="value-tier-guide-btn"
        className="bv-btn bv-btn-secondary text-xs py-1.5 px-2.5"
      >
        <HelpCircle className="w-3.5 h-3.5 text-[var(--brand-primary)]" aria-hidden="true" />
        <span>{label}</span>
      </button>

      <div
        id={popoverId}
        ref={popoverRef}
        popover="auto"
        data-testid="value-tier-guide-popover"
        className="bv-tier-popover bv-card w-[min(92vw,23rem)] p-3.5 text-left text-[var(--text-primary)] shadow-xl"
      >
        <ValueTierPopoverPanel highlightTier={highlightTier} onClose={closePopover} />
      </div>
    </div>
  );
}

export interface ValueTierParityPillProps {
  myTier: number;
  otherTier: number;
  isGift?: boolean;
  showDetail?: boolean;
}

export function ValueTierParityPill({
  myTier,
  otherTier,
  isGift = false,
  showDetail = false,
}: ValueTierParityPillProps) {
  const parity = getTierParityInfo(myTier, otherTier, isGift);

  const styleByStatus = {
    gift: {
      bg: 'var(--accent-emerald-soft)',
      fg: 'var(--accent-emerald)',
      Icon: Gift,
    },
    even: {
      bg: 'var(--accent-emerald-soft)',
      fg: 'var(--accent-emerald)',
      Icon: Check,
    },
    close: {
      bg: 'var(--brand-soft)',
      fg: 'var(--brand-soft-fg)',
      Icon: ArrowLeftRight,
    },
    gap: {
      bg: 'var(--accent-amber-soft)',
      fg: 'var(--accent-amber)',
      Icon: Scale,
    },
    lopsided: {
      bg: 'var(--accent-rose-soft)',
      fg: 'var(--accent-rose)',
      Icon: AlertTriangle,
    },
  }[parity.status];

  const { Icon } = styleByStatus;

  if (showDetail) {
    return (
      <div
        className="rounded-lg px-3 py-2 text-xs flex items-start gap-2"
        style={{ backgroundColor: styleByStatus.bg, color: styleByStatus.fg }}
      >
        <Icon className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
        <div>
          <span className="font-bold">{parity.shortLabel}: </span>
          <span>{parity.detail}</span>
        </div>
      </div>
    );
  }

  return (
    <span
      title={parity.detail}
      className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-bold whitespace-nowrap"
      style={{ backgroundColor: styleByStatus.bg, color: styleByStatus.fg }}
    >
      <Icon className="w-3 h-3 shrink-0" aria-hidden="true" />
      <span>{parity.shortLabel}</span>
    </span>
  );
}

export interface ValueTierSelectorProps {
  value: number;
  onChange: (tier: number) => void;
  isGift?: boolean;
  compact?: boolean;
  name?: string;
}

export function ValueTierSelector({
  value,
  onChange,
  isGift = false,
  compact = false,
  name,
}: ValueTierSelectorProps) {
  const fallbackName = useId();
  const groupName = name ?? `value-tier-${fallbackName}`;
  const selected = getValueTierInfo(value);
  const selectedPalette = getTierPalette(selected.tone);

  return (
    <fieldset className="space-y-2 border-0 p-0 m-0">
      <legend className="block text-xs font-semibold text-[var(--text-secondary)] p-0 mb-1.5">
        Swap Tier —{' '}
        <strong className="text-[var(--text-primary)]">
          Tier {selected.tier} of 5 · {selected.label} ({selected.effortAnchor})
        </strong>
      </legend>

      <div className="grid grid-cols-1 sm:grid-cols-5 gap-2">
        {VALUE_TIERS.map((t) => {
          const palette = getTierPalette(t.tone);
          const isChecked = selected.tier === t.tier;
          const inputId = `${groupName}-tier-${t.tier}`;
          return (
            <div key={t.tier} className="relative">
              <input
                type="radio"
                id={inputId}
                name={groupName}
                value={t.tier}
                checked={isChecked}
                onChange={() => onChange(t.tier)}
                className="bv-tier-radio-input"
              />
              <label
                htmlFor={inputId}
                title={`Tier ${t.tier} · ${t.label} (${t.effortAnchor}) — ${t.examples}`}
                className={`bv-tier-radio-card flex sm:flex-col items-center sm:items-start justify-between rounded-xl border cursor-pointer transition h-full ${
                  compact ? 'gap-1 p-1.5' : 'gap-1.5 p-2.5'
                }`}
                style={{
                  backgroundColor: isChecked ? palette.bg : 'var(--bg-subtle)',
                  borderColor: isChecked ? palette.border : 'var(--border-default)',
                }}
              >
                <div className="flex items-center justify-between gap-1.5 w-full">
                  <span
                    className="text-[11px] font-bold"
                    style={{ color: isChecked ? palette.fg : 'var(--text-muted)' }}
                  >
                    Tier {t.tier}
                  </span>
                  <ValueTierMeter tier={t.tier} activeColor={palette.accent} />
                </div>
                <div className="text-right sm:text-left">
                  <div className="text-xs font-bold text-[var(--text-primary)] leading-tight">
                    {t.label}
                  </div>
                  <div
                    className="text-[11px] font-semibold leading-tight mt-0.5"
                    style={{ color: isChecked ? palette.fg : 'var(--text-secondary)' }}
                  >
                    {t.effortAnchor}
                  </div>
                </div>
              </label>
            </div>
          );
        })}
      </div>

      {!compact ? (
        <p
          className="rounded-lg px-3 py-2 text-[11px] leading-relaxed border"
          style={{
            backgroundColor: 'var(--bg-subtle)',
            borderColor: selectedPalette.border,
            color: 'var(--text-secondary)',
          }}
        >
          <strong className="text-[var(--text-primary)]">
            Tier {selected.tier} · {selected.label} ({selected.effortAnchor}):
          </strong>{' '}
          Typical examples: {selected.examples}.{' '}
          {isGift
            ? 'Gift listings are freely shared — recipients are not expected to match value.'
            : 'Matches pair best within ±1 tier; larger gaps may suggest bundling extras.'}
        </p>
      ) : null}
    </fieldset>
  );
}

export interface ValueTierStripProps {
  selectedTier?: number | null;
  onSelectTier?: (tier: number | null) => void;
  className?: string;
}

export function ValueTierStrip({
  selectedTier = null,
  onSelectTier,
  className = '',
}: ValueTierStripProps) {
  if (!onSelectTier) {
    return (
      <div
        data-testid="value-tier-strip"
        className={`rounded-xl border border-[var(--border-default)] bg-[var(--bg-subtle)]/70 p-2.5 space-y-2 ${className}`}
      >
        <div className="flex flex-wrap items-center justify-between gap-1 text-[11px]">
          <span className="font-bold text-[var(--text-primary)]">
            Swap Tiers (1–5) — no cash values
          </span>
          <span className="text-[var(--text-muted)]">
            Matched by relative barter weight &amp; effort
          </span>
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-1.5">
          {VALUE_TIERS.map((t) => {
            const palette = getTierPalette(t.tone);
            return (
              <div
                key={t.tier}
                title={`Tier ${t.tier} · ${t.label} (${t.effortAnchor}) — ${t.examples}`}
                className="rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] px-2 py-1.5 space-y-0.5"
              >
                <div className="flex items-center justify-between gap-1">
                  <span className="text-[11px] font-bold" style={{ color: palette.fg }}>
                    Tier {t.tier} · {t.label}
                  </span>
                  <ValueTierMeter tier={t.tier} activeColor={palette.accent} />
                </div>
                <div className="text-[10px] text-[var(--text-muted)] truncate">
                  {t.effortAnchor}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    );
  }

  return (
    <div
      data-testid="value-tier-strip"
      className={`flex flex-wrap items-center gap-1.5 pt-1 ${className}`}
    >
      <span className="text-[11px] font-semibold text-[var(--text-muted)] mr-1">
        Swap Tiers:
      </span>
      <button
        type="button"
        aria-pressed={selectedTier === null}
        onClick={() => onSelectTier(null)}
        className={`bv-btn text-[11px] py-1 px-2.5 rounded-full ${
          selectedTier === null
            ? 'bg-[var(--brand-primary)] text-[var(--brand-primary-fg)]'
            : 'bv-btn-secondary'
        }`}
      >
        All Tiers
      </button>
      {VALUE_TIERS.map((t) => {
        const palette = getTierPalette(t.tone);
        const active = selectedTier === t.tier;
        return (
          <button
            key={t.tier}
            type="button"
            aria-pressed={active}
            title={`Tier ${t.tier} · ${t.label} (${t.effortAnchor}) — ${t.examples}`}
            onClick={() => onSelectTier(active ? null : t.tier)}
            className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-semibold border cursor-pointer transition"
            style={{
              backgroundColor: active ? palette.bg : 'var(--bg-subtle)',
              color: active ? palette.fg : 'var(--text-secondary)',
              borderColor: active ? palette.border : 'var(--border-default)',
            }}
          >
            <ValueTierMeter tier={t.tier} activeColor={palette.accent} />
            <span>
              Tier {t.tier} · {t.label}
            </span>
          </button>
        );
      })}
    </div>
  );
}
