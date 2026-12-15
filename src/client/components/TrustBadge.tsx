import { Award, ShieldCheck, Star } from 'lucide-react';

interface TrustBadgeProps {
  tradesCompleted: number;
  ratingAvg: number;
  compact?: boolean;
}

export function TrustBadge({ tradesCompleted, ratingAvg, compact = false }: TrustBadgeProps) {
  if (tradesCompleted < 3) {
    return (
      <span
        className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-semibold"
        style={{
          backgroundColor: 'var(--accent-indigo-soft)',
          color: 'var(--accent-indigo)',
        }}
        title="Trader with fewer than 3 completed trades"
      >
        <ShieldCheck className="w-3 h-3" />
        New Trader
      </span>
    );
  }

  return (
    <span
      className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-semibold"
      style={{
        backgroundColor: 'var(--accent-emerald-soft)',
        color: 'var(--accent-emerald)',
      }}
      title={`${tradesCompleted} completed trades, ${ratingAvg.toFixed(1)} average rating`}
    >
      <Award className="w-3 h-3" />
      <span>{tradesCompleted} trades</span>
      {!compact && ratingAvg > 0 ? (
        <span className="inline-flex items-center gap-0.5 ml-0.5">
          <Star className="w-3 h-3 fill-current" />
          {ratingAvg.toFixed(1)}
        </span>
      ) : null}
    </span>
  );
}
