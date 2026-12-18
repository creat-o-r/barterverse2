import { useEffect, useId, useRef, useState, type CSSProperties, type ReactNode } from 'react';

export const DISTANCE_SLIDER_STOPS = [5, 10, 15, 25, 50, 100, 250, 500, 1000] as const;
export const DISTANCE_QUICK_PRESETS = [5, 10, 25, 50, 100, 250] as const;

export interface MaxDistanceControlProps {
  value: number | null;
  onChange: (next: number | null) => void;
  onCommit?: (next: number | null) => void;
  allowAny?: boolean;
  maxKm?: number;
  label?: string;
  inputId?: string;
  compact?: boolean;
  disabled?: boolean;
  saving?: boolean;
  testIdPrefix?: string;
  helperText?: ReactNode;
}

function closestStopIndex(value: number | null, stops: ReadonlyArray<number | null>): number {
  if (value === null) {
    const anyIdx = stops.indexOf(null);
    return anyIdx >= 0 ? anyIdx : stops.length - 1;
  }
  let bestIdx = 0;
  let bestDiff = Infinity;
  for (let i = 0; i < stops.length; i++) {
    const stop = stops[i];
    if (stop === null) continue;
    const diff = Math.abs(stop - value);
    if (diff < bestDiff) {
      bestDiff = diff;
      bestIdx = i;
    }
  }
  return bestIdx;
}

export function MaxDistanceControl({
  value,
  onChange,
  onCommit,
  allowAny = true,
  maxKm = 2000,
  label = 'Max Distance',
  inputId,
  compact = false,
  disabled = false,
  saving = false,
  testIdPrefix = 'max-distance',
  helperText,
}: MaxDistanceControlProps) {
  const autoSliderId = useId();
  const autoInputId = useId();
  const sliderId = `${testIdPrefix}-slider-${autoSliderId}`;
  const customInputId = inputId ?? `${testIdPrefix}-input-${autoInputId}`;

  const stops: ReadonlyArray<number | null> = allowAny
    ? [...DISTANCE_SLIDER_STOPS, null]
    : [...DISTANCE_SLIDER_STOPS];

  const sliderIndex = closestStopIndex(value, stops);
  const progressPct = stops.length > 1 ? (sliderIndex / (stops.length - 1)) * 100 : 0;

  const [customText, setCustomText] = useState(() => (value !== null ? String(value) : ''));
  const sliderDirtyRef = useRef(false);
  const latestSliderValueRef = useRef<number | null>(value);

  useEffect(() => {
    setCustomText(value !== null ? String(value) : '');
    latestSliderValueRef.current = value;
  }, [value]);

  const valueText = value === null ? 'Any distance' : `Within ${value} km`;
  const isBusy = disabled || saving;

  function applyAndCommit(next: number | null) {
    sliderDirtyRef.current = false;
    latestSliderValueRef.current = next;
    onChange(next);
    onCommit?.(next);
  }

  function flushSliderCommit() {
    if (!sliderDirtyRef.current) return;
    sliderDirtyRef.current = false;
    onCommit?.(latestSliderValueRef.current);
  }

  function commitCustomInput() {
    const trimmed = customText.trim();
    if (!trimmed) {
      if (allowAny && value !== null) {
        applyAndCommit(null);
      } else {
        setCustomText(value !== null ? String(value) : '');
      }
      return;
    }
    const parsed = Math.round(Number(trimmed));
    if (!Number.isFinite(parsed) || parsed < 1) {
      setCustomText(value !== null ? String(value) : '');
      return;
    }
    const clamped = Math.min(maxKm, Math.max(1, parsed));
    setCustomText(String(clamped));
    if (clamped !== value) {
      applyAndCommit(clamped);
    }
  }

  return (
    <div data-testid={testIdPrefix} className={compact ? 'space-y-2' : 'space-y-2.5'}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <label
          htmlFor={sliderId}
          className="text-xs font-semibold text-[var(--text-secondary)]"
        >
          {label}
        </label>
        <span
          data-testid={`${testIdPrefix}-badge`}
          className="inline-flex items-center rounded-full px-2.5 py-0.5 text-[11px] font-bold tabular-nums bg-[var(--brand-soft)] text-[var(--brand-soft-fg)]"
        >
          {saving ? 'Saving…' : valueText}
        </span>
      </div>

      <input
        id={sliderId}
        type="range"
        min={0}
        max={stops.length - 1}
        step={1}
        value={sliderIndex}
        disabled={isBusy}
        aria-valuetext={valueText}
        data-testid={`${testIdPrefix}-slider`}
        style={{ '--slider-progress': `${progressPct}%` } as CSSProperties}
        onChange={(e) => {
          const idx = Number(e.target.value);
          const next = stops[idx] ?? null;
          sliderDirtyRef.current = true;
          latestSliderValueRef.current = next;
          onChange(next);
        }}
        onPointerUp={flushSliderCommit}
        onKeyUp={flushSliderCommit}
        onBlur={flushSliderCommit}
        className="bv-range"
      />

      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Distance presets">
          {DISTANCE_QUICK_PRESETS.map((km) => {
            const active = value === km;
            return (
              <button
                key={km}
                type="button"
                disabled={isBusy}
                aria-pressed={active}
                data-testid={`${testIdPrefix}-preset-${km}`}
                onClick={() => applyAndCommit(km)}
                className={`bv-btn text-[11px] py-1 px-2 rounded-full tabular-nums ${
                  active
                    ? 'bg-[var(--brand-primary)] text-[var(--brand-primary-fg)]'
                    : 'bv-btn-secondary'
                }`}
              >
                {km} km
              </button>
            );
          })}
          {allowAny ? (
            <button
              type="button"
              disabled={isBusy}
              aria-pressed={value === null}
              data-testid={`${testIdPrefix}-preset-any`}
              onClick={() => applyAndCommit(null)}
              className={`bv-btn text-[11px] py-1 px-2.5 rounded-full ${
                value === null
                  ? 'bg-[var(--brand-primary)] text-[var(--brand-primary-fg)]'
                  : 'bv-btn-secondary'
              }`}
            >
              Any
            </button>
          ) : null}
        </div>

        <div className="flex items-center gap-1.5">
          <label
            htmlFor={customInputId}
            className="text-[11px] font-semibold text-[var(--text-muted)] whitespace-nowrap"
          >
            Custom km
          </label>
          <input
            id={customInputId}
            type="number"
            min={1}
            max={maxKm}
            disabled={isBusy}
            value={customText}
            placeholder="Any"
            data-testid={`${testIdPrefix}-input`}
            onChange={(e) => {
              const raw = e.target.value;
              setCustomText(raw);
              if (!raw.trim() && allowAny) {
                onChange(null);
              } else {
                const n = Math.round(Number(raw));
                if (Number.isFinite(n) && n >= 1 && n <= maxKm) {
                  onChange(n);
                }
              }
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                e.preventDefault();
                commitCustomInput();
              }
            }}
            onBlur={commitCustomInput}
            className="bv-input text-xs w-20 py-1 px-2 tabular-nums"
          />
        </div>
      </div>

      {helperText ? (
        <p className="text-[11px] text-[var(--text-muted)]">{helperText}</p>
      ) : null}
    </div>
  );
}
