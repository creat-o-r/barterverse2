import { appendFileSync, mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { runGoldenBenchmark } from '../src/core/learning/golden';
import {
  evaluateOpenLabGate,
  formatOpenLabGateMarkdown,
} from '../src/core/learning/open-lab-gate';
import {
  BARTERVERSE_PROTOCOL_VERSION,
  buildNodeManifest,
} from '../src/core/network/protocol';

interface CliOptions {
  json: boolean;
  outPath: string | null;
  summaryPath: string | null;
  githubSummary: boolean;
}

function parseArgs(argv: string[]): CliOptions {
  let json = false;
  let outPath: string | null = null;
  let summaryPath: string | null = null;
  let githubSummary = false;

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--json') {
      json = true;
    } else if (arg === '--github-summary') {
      githubSummary = true;
    } else if (arg === '--out') {
      outPath = argv[i + 1] ?? null;
      i++;
    } else if (arg?.startsWith('--out=')) {
      outPath = arg.slice('--out='.length);
    } else if (arg === '--summary') {
      summaryPath = argv[i + 1] ?? null;
      i++;
    } else if (arg?.startsWith('--summary=')) {
      summaryPath = arg.slice('--summary='.length);
    }
  }

  return { json, outPath, summaryPath, githubSummary };
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  const gitSha = process.env.GITHUB_SHA?.trim() || process.env.GIT_SHA?.trim() || null;

  const report = await runGoldenBenchmark({
    strategyIds: ['det_fts_rules@v1', 'det_hybrid_rrf@v1', 'learned_ltr@v1'],
  });
  const evaluation = evaluateOpenLabGate(report);

  const manifest = buildNodeManifest({
    origin: 'https://barterverse2.tlayenplatform.workers.dev',
    environment: process.env.ENVIRONMENT?.trim() || 'ci',
    gitSha,
    stats: {
      publicItems: 0,
      activePeers: 0,
      openProposals: 0,
    },
  });

  const protocolFailures: string[] = [];
  if (manifest.protocolVersion !== BARTERVERSE_PROTOCOL_VERSION) {
    protocolFailures.push(
      `Protocol version mismatch: got "${manifest.protocolVersion}", expected "${BARTERVERSE_PROTOCOL_VERSION}"`
    );
  }
  if (!manifest.capabilities.includes('open-lab-cicd')) {
    protocolFailures.push('NodeManifest capabilities missing "open-lab-cicd"');
  }
  if (!manifest.capabilities.includes('collaborative-qa')) {
    protocolFailures.push('NodeManifest capabilities missing "collaborative-qa"');
  }
  if (manifest.endpoints.collabSummary !== '/api/collab/summary') {
    protocolFailures.push(
      `NodeManifest endpoints.collabSummary expected "/api/collab/summary", got "${manifest.endpoints.collabSummary}"`
    );
  }
  if (manifest.endpoints.manifest !== '/.well-known/barterverse-node.json') {
    protocolFailures.push(
      `NodeManifest endpoints.manifest expected "/.well-known/barterverse-node.json", got "${manifest.endpoints.manifest}"`
    );
  }

  const allFailures = [...evaluation.failures, ...protocolFailures];
  const combinedEvaluation = {
    ...evaluation,
    passed: allFailures.length === 0,
    failures: allFailures,
  };

  const payload = {
    ok: combinedEvaluation.passed,
    evaluation: combinedEvaluation,
    protocol: {
      protocolVersion: manifest.protocolVersion,
      nodeId: manifest.nodeId,
      capabilities: manifest.capabilities,
      endpoints: manifest.endpoints,
    },
    report,
  };

  if (opts.outPath) {
    const resolvedOut = path.resolve(opts.outPath);
    mkdirSync(path.dirname(resolvedOut), { recursive: true });
    writeFileSync(resolvedOut, JSON.stringify(payload, null, 2), 'utf8');
  }

  const markdown = formatOpenLabGateMarkdown(combinedEvaluation, {
    title: '### Open Lab CI Gate & Golden Benchmark',
    environment: process.env.ENVIRONMENT?.trim() || 'ci',
    gitSha,
    protocolVersion: manifest.protocolVersion,
    nodeId: manifest.nodeId,
  });

  if (opts.summaryPath) {
    const resolvedSummary = path.resolve(opts.summaryPath);
    mkdirSync(path.dirname(resolvedSummary), { recursive: true });
    appendFileSync(resolvedSummary, `${markdown}\n`, 'utf8');
  }

  if (opts.githubSummary && process.env.GITHUB_STEP_SUMMARY) {
    appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${markdown}\n`, 'utf8');
  }

  if (opts.json) {
    console.log(JSON.stringify(payload, null, 2));
  } else {
    console.log(
      `[open-lab] Gate ${combinedEvaluation.passed ? 'PASS' : 'FAIL'} | fixtures=${combinedEvaluation.fixtureCount} | protocol=${manifest.protocolVersion}`
    );
    for (const s of combinedEvaluation.strategies) {
      console.log(
        `  - ${s.strategyId.padEnd(20)} passed=${String(s.passedFixtures).padStart(2)}/${s.totalFixtures} | ndcg=${s.ndcgAt10.toFixed(4)} | cycle=${s.cyclePrecision.toFixed(4)} | fpr=${s.dealbreakerFalsePositiveRate.toFixed(4)} | latency=${s.avgLatencyMs.toFixed(2)}ms`
      );
    }
    if (combinedEvaluation.failures.length > 0) {
      console.error('[open-lab] Failures:');
      for (const f of combinedEvaluation.failures) {
        console.error(`  * ${f}`);
      }
    }
  }

  if (!combinedEvaluation.passed) {
    process.exit(1);
  }
}

main().catch((err) => {
  console.error('[open-lab] FAIL:', err instanceof Error ? err.message : err);
  process.exit(1);
});
