interface ScoreBarProps {
  label: string;
  value: number;
  tone?: 'brand' | 'indigo' | 'emerald' | 'amber';
}

export function ScoreBar({ label, value, tone = 'brand' }: ScoreBarProps) {
  const clamped = Math.max(0, Math.min(1, Number.isFinite(value) ? value : 0));
  const pct = Math.round(clamped * 100);

  const colorVar =
    tone === 'indigo'
      ? 'var(--accent-indigo)'
      : tone === 'emerald'
        ? 'var(--accent-emerald)'
        : tone === 'amber'
          ? 'var(--accent-amber)'
          : 'var(--brand-primary)';

  return (
    <div className="space-y-1">
      <div className="flex items-center justify-between text-xs">
        <span className="text-[var(--text-secondary)] font-medium">{label}</span>
        <span className="font-semibold tabular-nums text-[var(--text-primary)]">{pct}%</span>
      </div>
      <div
        className="h-1.5 w-full rounded-full overflow-hidden"
        style={{ backgroundColor: 'var(--bg-subtle)' }}
        role="progressbar"
        aria-label={label}
        aria-valuenow={pct}
        aria-valuemin={0}
        aria-valuemax={100}
      >
        <div
          className="h-full rounded-full transition-[width] duration-300"
          style={{ width: `${pct}%`, backgroundColor: colorVar }}
        />
      </div>
    </div>
  );
}
