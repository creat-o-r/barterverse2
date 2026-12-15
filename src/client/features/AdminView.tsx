import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Award,
  Check,
  FlaskConical,
  Gavel,
  Play,
  RotateCcw,
  Shield,
  Sliders,
  Sparkles,
} from 'lucide-react';
import { api, type MatcherStrategyDTO, type UserProfileDTO } from '../lib/api';

interface AdminViewProps {
  user: UserProfileDTO | null;
  onNotify: (tone: 'success' | 'error' | 'info', title: string, detail?: string) => void;
}

export function AdminView({ user, onNotify }: AdminViewProps) {
  const qc = useQueryClient();
  const [busyTask, setBusyTask] = useState<string | null>(null);
  const [fitTargetStrategy, setFitTargetStrategy] = useState('learned_ltr@v1');

  const overviewQuery = useQuery({
    queryKey: ['admin-overview'],
    queryFn: () => api.getAdminOverview(),
    enabled: user?.role === 'admin',
  });

  if (!user || user.role !== 'admin') {
    return (
      <section className="bv-card p-8 text-center space-y-2">
        <Shield className="w-8 h-8 text-[var(--accent-amber)] mx-auto" />
        <h1 className="text-lg font-extrabold text-[var(--text-primary)]">Admin Access Required</h1>
        <p className="text-xs text-[var(--text-secondary)]">
          Sign in with the <strong>Admin</strong> quick-login account to inspect the 3-Loop
          Learning Engine and Moderation Queue.
        </p>
      </section>
    );
  }

  async function runTask(key: string, fn: () => Promise<unknown>, successTitle: string) {
    setBusyTask(key);
    try {
      await fn();
      await qc.invalidateQueries({ queryKey: ['admin-overview'] });
      await qc.invalidateQueries({ queryKey: ['learning-strategies'] });
      onNotify('success', successTitle);
    } catch (err) {
      onNotify('error', 'Admin action failed', err instanceof Error ? err.message : undefined);
    } finally {
      setBusyTask(null);
    }
  }

  const data = overviewQuery.data;
  const strategies = data?.strategies ?? [];
  const golden = data?.latestGoldenReport ?? null;
  const audits = data?.flaggedAudits ?? [];
  const proposals = data?.weightProposals ?? [];
  const reports = data?.moderationReports ?? [];

  return (
    <section className="space-y-5">
      {/* Control Banner */}
      <div className="bv-card p-4 sm:p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-extrabold text-[var(--text-primary)] inline-flex items-center gap-2">
            <Shield className="w-5 h-5 text-[var(--brand-primary)]" />
            3-Loop Learning Engine &amp; Moderation Console
          </h1>
          <p className="text-xs text-[var(--text-secondary)] mt-0.5">
            Loop A (Golden Benchmark + Frontier Judge), Loop B (Behavioral Rewards), Loop C (TS
            Weight &amp; Calibration Fitter with 1-Click Approval Gate).
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={busyTask !== null}
            onClick={() =>
              void runTask(
                'golden',
                () => api.runGoldenBenchmark(),
                'Golden Benchmark Suite completed'
              )
            }
            className="bv-btn bv-btn-primary text-xs"
          >
            <Play className="w-3.5 h-3.5" />
            <span>{busyTask === 'golden' ? 'Running…' : 'Run Golden Benchmark'}</span>
          </button>

          <button
            type="button"
            disabled={busyTask !== null}
            onClick={() =>
              void runTask(
                'audit',
                () => api.auditSampleWithJudge(5),
                'Frontier Judge sample audit complete'
              )
            }
            className="bv-btn bv-btn-secondary text-xs"
          >
            <Gavel className="w-3.5 h-3.5" />
            <span>{busyTask === 'audit' ? 'Auditing…' : 'Audit Sample with Frontier Judge'}</span>
          </button>

          <div className="flex items-center gap-1.5">
            <select
              aria-label="Target strategy for weight fitting"
              value={fitTargetStrategy}
              onChange={(e) => setFitTargetStrategy(e.target.value)}
              className="bv-select text-xs w-40"
            >
              <option value="learned_ltr@v1">learned_ltr@v1</option>
              <option value="det_hybrid_rrf@v1">det_hybrid_rrf@v1</option>
              <option value="det_fts_rules@v1">det_fts_rules@v1</option>
            </select>
            <button
              type="button"
              disabled={busyTask !== null}
              onClick={() =>
                void runTask(
                  'fit',
                  () => api.fitWeights(fitTargetStrategy),
                  'Fitted candidate weights & replayed Golden Suite'
                )
              }
              className="bv-btn bv-btn-secondary text-xs"
            >
              <Sliders className="w-3.5 h-3.5" />
              <span>{busyTask === 'fit' ? 'Fitting…' : 'Fit Weights & Calibrate'}</span>
            </button>
          </div>
        </div>
      </div>

      {/* Strategy Leaderboard */}
      <div className="bv-card p-4 sm:p-5 space-y-3 overflow-x-auto">
        <div className="flex items-center justify-between">
          <h2 className="text-base font-bold text-[var(--text-primary)] inline-flex items-center gap-2">
            <Award className="w-4 h-4 text-[var(--brand-primary)]" />
            Matcher Strategy Leaderboard &amp; Thompson Sampling
          </h2>
          {data?.totals ? (
            <span className="text-xs text-[var(--text-muted)]">
              {data.totals.impressions} impressions · {data.totals.outcomes} outcomes ·{' '}
              {data.totals.trades} trades
            </span>
          ) : null}
        </div>

        <table className="w-full text-left text-xs border-collapse min-w-[44rem]">
          <thead>
            <tr className="border-b border-[var(--border-default)] text-[var(--text-muted)]">
              <th className="py-2 pr-3 font-semibold">Strategy</th>
              <th className="py-2 px-3 font-semibold">Cost Tier</th>
              <th className="py-2 px-3 font-semibold">NDCG@10</th>
              <th className="py-2 px-3 font-semibold">Cycle Prec.</th>
              <th className="py-2 px-3 font-semibold">Dealbreaker FP</th>
              <th className="py-2 px-3 font-semibold">TS α / β</th>
              <th className="py-2 pl-3 font-semibold">Status</th>
            </tr>
          </thead>
          <tbody>
            {strategies.map((s: MatcherStrategyDTO) => {
              const m = s.metricsJson ?? {};
              const tsMean = s.alphaSuccess / Math.max(1, s.alphaSuccess + s.betaFailure);
              return (
                <tr key={s.id} className="border-b border-[var(--border-default)]/60">
                  <td className="py-2.5 pr-3">
                    <div className="font-bold text-[var(--text-primary)]">{s.label}</div>
                    <div className="text-[11px] font-mono text-[var(--text-muted)]">{s.id}</div>
                  </td>
                  <td className="py-2.5 px-3">
                    {s.costTier === 'free' ? (
                      <span
                        className="inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-semibold"
                        style={{
                          backgroundColor: 'var(--accent-emerald-soft)',
                          color: 'var(--accent-emerald)',
                        }}
                      >
                        Free ($0)
                      </span>
                    ) : s.costTier === 'platform_quota' ? (
                      <span
                        className="inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-semibold"
                        style={{
                          backgroundColor: 'var(--accent-indigo-soft)',
                          color: 'var(--accent-indigo)',
                        }}
                      >
                        Platform AI
                      </span>
                    ) : (
                      <span
                        className="inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-semibold"
                        style={{
                          backgroundColor: 'var(--brand-soft)',
                          color: 'var(--brand-soft-fg)',
                        }}
                      >
                        User BYO-AI
                      </span>
                    )}
                  </td>
                  <td className="py-2.5 px-3 font-mono font-semibold">
                    {typeof m.ndcgAt10 === 'number' ? m.ndcgAt10.toFixed(3) : '—'}
                  </td>
                  <td className="py-2.5 px-3 font-mono">
                    {typeof m.cyclePrecision === 'number'
                      ? `${Math.round(m.cyclePrecision * 100)}%`
                      : '—'}
                  </td>
                  <td className="py-2.5 px-3 font-mono">
                    {typeof m.dealbreakerFalsePositiveRate === 'number'
                      ? `${(m.dealbreakerFalsePositiveRate * 100).toFixed(1)}%`
                      : '—'}
                  </td>
                  <td className="py-2.5 px-3 font-mono">
                    {s.alphaSuccess.toFixed(1)} / {s.betaFailure.toFixed(1)} ({Math.round(tsMean * 100)}%)
                  </td>
                  <td className="py-2.5 pl-3">
                    <select
                      aria-label={`Status for ${s.id}`}
                      value={s.status}
                      onChange={(e) =>
                        void runTask(
                          `status-${s.id}`,
                          () =>
                            api.updateStrategyStatus(
                              s.id,
                              e.target.value as 'active' | 'candidate' | 'shadow' | 'retired'
                            ),
                          `Updated ${s.id} status`
                        )
                      }
                      className="bv-select text-xs py-1 w-28"
                    >
                      <option value="active">active</option>
                      <option value="candidate">candidate</option>
                      <option value="shadow">shadow</option>
                      <option value="retired">retired</option>
                    </select>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {/* Golden Benchmark Report */}
      {golden ? (
        <div className="bv-card p-4 sm:p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-bold text-[var(--text-primary)] inline-flex items-center gap-2">
              <FlaskConical className="w-4 h-4 text-[var(--brand-primary)]" />
              Latest Golden Benchmark Report
            </h2>
            <span className="text-xs text-[var(--text-muted)]">
              Run at {new Date(golden.runAt).toLocaleString()}
            </span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            {golden.strategies.map((sm) => (
              <div key={sm.strategyId} className="rounded-xl border border-[var(--border-default)] p-3 text-xs space-y-1">
                <p className="font-bold font-mono text-[var(--text-primary)] truncate">
                  {sm.strategyId}
                </p>
                <p>
                  Passed: <strong>{sm.passedFixtures}/{sm.totalFixtures}</strong>
                </p>
                <p>
                  NDCG@10: <strong>{sm.ndcgAt10.toFixed(3)}</strong> · Top-1:{' '}
                  <strong>{Math.round(sm.top1Accuracy * 100)}%</strong>
                </p>
                <p className="text-[var(--text-muted)]">
                  Cycle Prec: {Math.round(sm.cyclePrecision * 100)}% · DB FP:{' '}
                  {(sm.dealbreakerFalsePositiveRate * 100).toFixed(1)}%
                </p>
              </div>
            ))}
          </div>
        </div>
      ) : null}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        {/* Loop C: Weight Fit Proposals */}
        <div className="bv-card p-4 sm:p-5 space-y-3">
          <h2 className="text-base font-bold text-[var(--text-primary)] inline-flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-[var(--brand-primary)]" />
            Loop C — Weight &amp; Calibration Proposals ({proposals.length})
          </h2>
          {proposals.length === 0 ? (
            <p className="text-xs text-[var(--text-muted)]">
              Click &ldquo;Fit Weights &amp; Calibrate&rdquo; to train from outcome rewards and
              replay the Golden Suite.
            </p>
          ) : (
            <div className="space-y-3">
              {proposals.map((prop) => (
                <div
                  key={prop.id}
                  className="rounded-xl border border-[var(--border-default)] p-3.5 space-y-2 text-xs"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold font-mono text-[var(--text-primary)]">
                      {prop.targetStrategyId}
                    </span>
                    <span className="uppercase font-bold px-2 py-0.5 rounded bg-[var(--bg-subtle)]">
                      {prop.status}
                    </span>
                  </div>
                  <div className="flex flex-wrap gap-3 text-[var(--text-secondary)]">
                    <span>
                      Replay Lift:{' '}
                      <strong className="text-[var(--accent-emerald)]">
                        {prop.replayLiftPct >= 0 ? '+' : ''}
                        {prop.replayLiftPct.toFixed(2)}%
                      </strong>
                    </span>
                    <span>
                      Golden Regressions:{' '}
                      <strong
                        className={
                          prop.goldenRegressions === 0
                            ? 'text-[var(--accent-emerald)]'
                            : 'text-[var(--accent-rose)]'
                        }
                      >
                        {prop.goldenRegressions}
                      </strong>
                    </span>
                  </div>
                  <pre className="text-[11px] bg-[var(--bg-subtle)] p-2 rounded-lg overflow-x-auto font-mono">
                    {JSON.stringify(prop.proposedWeightsJson)}
                  </pre>
                  <div className="flex items-center justify-end gap-2">
                    {prop.status === 'pending' ? (
                      <button
                        type="button"
                        disabled={busyTask !== null}
                        onClick={() =>
                          void runTask(
                            `approve-${prop.id}`,
                            () => api.approveWeightProposal(prop.id),
                            'Approved & promoted fitted weights'
                          )
                        }
                        className="bv-btn bv-btn-primary text-xs py-1"
                      >
                        <Check className="w-3.5 h-3.5" />
                        Approve &amp; Promote
                      </button>
                    ) : null}
                    {prop.status === 'approved' ? (
                      <button
                        type="button"
                        disabled={busyTask !== null}
                        onClick={() =>
                          void runTask(
                            `rollback-${prop.id}`,
                            () => api.rollbackWeightProposal(prop.id),
                            'Rolled back weight proposal'
                          )
                        }
                        className="bv-btn bv-btn-danger text-xs py-1"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                        Rollback
                      </button>
                    ) : null}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Loop A: Frontier Judge Flagged Audits */}
        <div className="bv-card p-4 sm:p-5 space-y-3">
          <h2 className="text-base font-bold text-[var(--text-primary)] inline-flex items-center gap-2">
            <Gavel className="w-4 h-4 text-[var(--brand-primary)]" />
            Loop A — Frontier Judge Audits ({audits.length})
          </h2>
          {audits.length === 0 ? (
            <p className="text-xs text-[var(--text-muted)]">
              Run &ldquo;Audit Sample with Frontier Judge&rdquo; to detect high-disagreement false
              positives and promote them into Golden Fixtures.
            </p>
          ) : (
            <div className="space-y-2.5">
              {audits.map((a) => (
                <div
                  key={a.outcomeId}
                  className="rounded-xl border border-[var(--border-default)] p-3 text-xs space-y-1.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold text-[var(--text-primary)] truncate">
                      {a.queryItemName || a.queryItemId} → {a.candidateItemName || a.candidateItemId}
                    </span>
                    <span className="font-mono shrink-0">
                      Model {(a.strategyScore * 100).toFixed(0)}% vs Judge {a.judgeScore}/3
                    </span>
                  </div>
                  <p className="text-[var(--text-secondary)]">{a.judgeNotes}</p>
                  <div className="flex justify-end">
                    {a.promotedToGolden ? (
                      <span className="text-[11px] font-bold text-[var(--accent-emerald)]">
                        ✓ Promoted to Golden Suite
                      </span>
                    ) : (
                      <button
                        type="button"
                        disabled={busyTask !== null}
                        onClick={() =>
                          void runTask(
                            `promote-${a.outcomeId}`,
                            () => api.promoteAuditToGolden(a.outcomeId),
                            'Promoted edge case to Golden Fixtures'
                          )
                        }
                        className="bv-btn bv-btn-secondary text-xs py-1"
                      >
                        Promote to Golden
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Moderation Queue */}
      <div className="bv-card p-4 sm:p-5 space-y-3">
        <h2 className="text-base font-bold text-[var(--text-primary)]">
          Moderation Queue ({reports.length})
        </h2>
        {reports.length === 0 ? (
          <p className="text-xs text-[var(--text-muted)]">No moderation reports in queue.</p>
        ) : (
          <div className="space-y-2">
            {reports.map((rep) => (
              <div
                key={rep.id}
                className="rounded-xl border border-[var(--border-default)] p-3 text-xs flex flex-wrap items-center justify-between gap-3"
              >
                <div className="space-y-0.5">
                  <div className="flex items-center gap-2">
                    <span className="font-bold uppercase text-[10px] px-1.5 py-0.5 rounded bg-[var(--bg-subtle)]">
                      {rep.targetType} · {rep.severity}
                    </span>
                    <span className="font-semibold text-[var(--text-primary)]">
                      Target: {rep.targetId}
                    </span>
                    <span className="text-[var(--text-muted)]">({rep.status})</span>
                  </div>
                  <p className="text-[var(--text-secondary)]">{rep.reason}</p>
                </div>

                {rep.status === 'open' ? (
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={busyTask !== null}
                      onClick={() =>
                        void runTask(
                          `mod-res-${rep.id}`,
                          () =>
                            api.resolveModerationReport(rep.id, {
                              status: 'resolved',
                              resolutionNotes: 'Resolved by admin',
                            }),
                          'Report resolved'
                        )
                      }
                      className="bv-btn bv-btn-primary text-xs py-1"
                    >
                      Resolve
                    </button>
                    <button
                      type="button"
                      disabled={busyTask !== null}
                      onClick={() =>
                        void runTask(
                          `mod-dis-${rep.id}`,
                          () =>
                            api.resolveModerationReport(rep.id, {
                              status: 'dismissed',
                              resolutionNotes: 'Dismissed by admin',
                            }),
                          'Report dismissed'
                        )
                      }
                      className="bv-btn bv-btn-secondary text-xs py-1"
                    >
                      Dismiss
                    </button>
                  </div>
                ) : null}
              </div>
            ))}
          </div>
        )}
      </div>
    </section>
  );
}
