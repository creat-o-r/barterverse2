import type { GoldenBenchmarkReport, StrategyBenchmarkMetrics } from '../domain/types';

export const OPEN_LAB_GATE_THRESHOLDS = {
  minFixtures: 42,
  minNdcgAt10: 0.75,
  minCyclePrecision: 0.9,
  maxDealbreakerFpr: 0.15,
  requiredStrategies: ['det_fts_rules@v1', 'det_hybrid_rrf@v1'] as const,
  requiredInvariantCategories: [
    'gift_override',
    'digital_bypass',
    'block_guard',
    'temporal_guard',
  ] as const,
} as const;

export interface OpenLabGateEvaluation {
  passed: boolean;
  evaluatedAt: string;
  thresholds: typeof OPEN_LAB_GATE_THRESHOLDS;
  fixtureCount: number;
  failures: string[];
  strategies: StrategyBenchmarkMetrics[];
}

export function evaluateOpenLabGate(report: GoldenBenchmarkReport): OpenLabGateEvaluation {
  const failures: string[] = [];
  const fixtureCount = report.fixtureDetails.length;

  if (fixtureCount < OPEN_LAB_GATE_THRESHOLDS.minFixtures) {
    failures.push(
      `Golden fixture count ${fixtureCount} is below minimum ${OPEN_LAB_GATE_THRESHOLDS.minFixtures}`
    );
  }

  const strategiesById = new Map(report.strategies.map((s) => [s.strategyId, s]));

  for (const strategyId of OPEN_LAB_GATE_THRESHOLDS.requiredStrategies) {
    const metrics = strategiesById.get(strategyId);
    if (!metrics) {
      failures.push(`Required strategy "${strategyId}" missing from Golden Benchmark report`);
      continue;
    }

    if (metrics.totalFixtures < OPEN_LAB_GATE_THRESHOLDS.minFixtures) {
      failures.push(
        `${strategyId}: totalFixtures=${metrics.totalFixtures} < ${OPEN_LAB_GATE_THRESHOLDS.minFixtures}`
      );
    }
    if (metrics.ndcgAt10 < OPEN_LAB_GATE_THRESHOLDS.minNdcgAt10) {
      failures.push(
        `${strategyId}: ndcgAt10=${metrics.ndcgAt10.toFixed(4)} < ${OPEN_LAB_GATE_THRESHOLDS.minNdcgAt10}`
      );
    }
    if (metrics.cyclePrecision < OPEN_LAB_GATE_THRESHOLDS.minCyclePrecision) {
      failures.push(
        `${strategyId}: cyclePrecision=${metrics.cyclePrecision.toFixed(4)} < ${OPEN_LAB_GATE_THRESHOLDS.minCyclePrecision}`
      );
    }
    if (metrics.dealbreakerFalsePositiveRate > OPEN_LAB_GATE_THRESHOLDS.maxDealbreakerFpr) {
      failures.push(
        `${strategyId}: dealbreakerFalsePositiveRate=${metrics.dealbreakerFalsePositiveRate.toFixed(4)} > ${OPEN_LAB_GATE_THRESHOLDS.maxDealbreakerFpr}`
      );
    }
  }

  for (const category of OPEN_LAB_GATE_THRESHOLDS.requiredInvariantCategories) {
    const fixture = report.fixtureDetails.find((f) => f.category === category);
    if (!fixture) {
      failures.push(`Required Golden invariant category "${category}" not found in fixtures`);
      continue;
    }
    const hybridResult = fixture.resultsByStrategy['det_hybrid_rrf@v1'];
    if (!hybridResult || !hybridResult.passed) {
      failures.push(
        `Invariant "${category}" failed for det_hybrid_rrf@v1: ${hybridResult?.notes ?? 'missing result'}`
      );
      continue;
    }
    if (category === 'gift_override' && hybridResult.topScore < 0.9) {
      failures.push(
        `Invariant "gift_override" topScore ${hybridResult.topScore.toFixed(3)} < 0.900 for det_hybrid_rrf@v1`
      );
    }
  }

  return {
    passed: failures.length === 0,
    evaluatedAt: report.runAt,
    thresholds: OPEN_LAB_GATE_THRESHOLDS,
    fixtureCount,
    failures,
    strategies: report.strategies,
  };
}

export function formatOpenLabGateMarkdown(
  evaluation: OpenLabGateEvaluation,
  meta?: {
    title?: string;
    environment?: string;
    gitSha?: string | null;
    url?: string | null;
    protocolVersion?: string | null;
    nodeId?: string | null;
    totalEntries?: number | null;
    activePeerCount?: number | null;
  }
): string {
  const lines: string[] = [];
  const heading = meta?.title ?? '### Open Lab Gate & Golden Benchmark';
  lines.push(heading);
  lines.push('');

  const statusText = evaluation.passed ? 'PASS' : 'FAIL';
  const summaryParts: string[] = [
    `**Gate:** \`${statusText}\``,
    `**Fixtures:** ${evaluation.fixtureCount}`,
  ];
  if (meta?.environment) {
    summaryParts.push(`**Env:** \`${meta.environment}\``);
  }
  if (meta?.gitSha) {
    summaryParts.push(`**SHA:** \`${meta.gitSha.slice(0, 7)}\``);
  }
  if (meta?.url) {
    summaryParts.push(`**URL:** ${meta.url}`);
  }
  if (meta?.protocolVersion) {
    summaryParts.push(`**Protocol:** \`${meta.protocolVersion}\``);
  }
  if (meta?.nodeId) {
    summaryParts.push(`**Node:** \`${meta.nodeId}\``);
  }
  if (typeof meta?.totalEntries === 'number') {
    summaryParts.push(`**RFCs/Tests:** ${meta.totalEntries}`);
  }
  if (typeof meta?.activePeerCount === 'number') {
    summaryParts.push(`**Active Peers:** ${meta.activePeerCount}`);
  }

  lines.push(summaryParts.join(' · '));
  lines.push('');
  lines.push(
    '| Strategy | Passed | NDCG@10 | Top-1 | Cycle Precision | Dealbreaker FPR | Avg Latency |'
  );
  lines.push('| --- | --- | --- | --- | --- | --- | --- |');

  for (const s of evaluation.strategies) {
    lines.push(
      `| \`${s.strategyId}\` | ${s.passedFixtures}/${s.totalFixtures} | ${s.ndcgAt10.toFixed(4)} | ${s.top1Accuracy.toFixed(4)} | ${s.cyclePrecision.toFixed(4)} | ${s.dealbreakerFalsePositiveRate.toFixed(4)} | ${s.avgLatencyMs.toFixed(2)} ms |`
    );
  }

  if (evaluation.failures.length > 0) {
    lines.push('');
    lines.push('**Failures:**');
    for (const failure of evaluation.failures) {
      lines.push(`- ${failure}`);
    }
  }

  lines.push('');
  return lines.join('\n');
}
