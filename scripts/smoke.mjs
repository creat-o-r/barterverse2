import { appendFileSync } from 'node:fs';

const baseUrl = (process.env.SMOKE_BASE_URL ?? process.argv[2] ?? 'http://127.0.0.1:4173').replace(
  /\/+$/,
  ''
);
const expectedSha = process.env.SMOKE_EXPECT_SHA?.trim() || '';
const maxAttempts = Math.max(1, Number(process.env.SMOKE_ATTEMPTS ?? 6) || 6);
const retryDelayMs = Math.max(500, Number(process.env.SMOKE_RETRY_DELAY_MS ?? 4000) || 4000);
const writeSummary = process.env.SMOKE_WRITE_SUMMARY === '1';
const summaryTarget = process.env.SMOKE_SUMMARY_FILE?.trim() || process.env.GITHUB_STEP_SUMMARY?.trim() || '';
const envLabel = process.env.SMOKE_ENV_LABEL?.trim() || '';

function formatSmokeSummaryMarkdown({
  healthJson,
  nodeJson,
  summaryJson,
  entriesCount,
  peersCount,
  feedCount,
}) {
  const env = envLabel || healthJson.environment || 'unknown';
  const sha = healthJson.gitSha || nodeJson.gitSha || 'unknown';
  const strategies = summaryJson.latestGoldenReport?.strategies ?? [];
  const gate = summaryJson.gateEvaluation;

  const lines = [];
  lines.push(`### Open Lab & Live Smoke Verification (\`${env}\`)`);
  lines.push('');
  lines.push('| Field | Value |');
  lines.push('| --- | --- |');
  lines.push(`| Environment | \`${env}\` |`);
  lines.push(`| URL | ${baseUrl} |`);
  lines.push(`| Commit SHA | \`${sha}\` |`);
  lines.push(`| Protocol | \`${nodeJson.protocolVersion}\` (\`${nodeJson.nodeId}\`) |`);
  lines.push(
    `| Open Lab Gate | \`${gate?.passed ? 'PASS' : 'FAIL'}\` (${summaryJson.goldenFixtureCount} fixtures) |`
  );
  lines.push(
    `| Entries / Peers / Feed | ${entriesCount} entries (${summaryJson.totalEntries ?? entriesCount} total) · ${peersCount} peers (${summaryJson.activePeerCount ?? 0} active) · ${feedCount} feed items |`
  );

  if (strategies.length > 0) {
    lines.push('');
    lines.push('| Strategy | Passed | NDCG@10 | Cycle Precision | Dealbreaker FPR | Avg Latency |');
    lines.push('| --- | --- | --- | --- | --- | --- |');
    for (const s of strategies) {
      lines.push(
        `| \`${s.strategyId}\` | ${s.passedFixtures}/${s.totalFixtures} | ${Number(s.ndcgAt10).toFixed(4)} | ${Number(s.cyclePrecision).toFixed(4)} | ${Number(s.dealbreakerFalsePositiveRate).toFixed(4)} | ${Number(s.avgLatencyMs).toFixed(2)} ms |`
      );
    }
  }
  lines.push('');
  return lines.join('\n');
}

async function runOnce() {
  // 1. Health check
  const healthRes = await fetch(`${baseUrl}/api/health`);
  if (!healthRes.ok) {
    throw new Error(`/api/health failed with HTTP ${healthRes.status}`);
  }
  const healthJson = await healthRes.json();
  if (!healthJson || healthJson.ok !== true) {
    throw new Error(`/api/health returned unexpected payload: ${JSON.stringify(healthJson)}`);
  }
  if (expectedSha && healthJson.gitSha !== expectedSha) {
    throw new Error(
      `/api/health returned gitSha=${healthJson.gitSha ?? 'missing'}, expected ${expectedSha}`
    );
  }
  console.log(
    `[smoke] PASS GET /api/health (aiProvider=${healthJson.aiProvider ?? 'unknown'}, gitSha=${healthJson.gitSha ?? 'unknown'})`
  );

  // 2. SPA HTML check
  const homeRes = await fetch(`${baseUrl}/`, { headers: { Accept: 'text/html' } });
  if (!homeRes.ok) {
    throw new Error(`GET / failed with HTTP ${homeRes.status}`);
  }
  const homeHtml = await homeRes.text();
  if (!homeHtml.includes('<div id="root">')) {
    throw new Error('GET / did not contain <div id="root">');
  }
  console.log('[smoke] PASS GET / (SPA root present)');

  // 3. Items feed JSON check
  const itemsRes = await fetch(`${baseUrl}/api/items`);
  if (!itemsRes.ok) {
    throw new Error(`GET /api/items failed with HTTP ${itemsRes.status}`);
  }
  const itemsJson = await itemsRes.json();
  if (!itemsJson || !Array.isArray(itemsJson.items)) {
    throw new Error(`GET /api/items returned invalid shape: ${JSON.stringify(itemsJson)}`);
  }
  console.log(`[smoke] PASS GET /api/items (count=${itemsJson.items.length})`);

  // 4. OpenGraph tag injection on /items/:id
  if (itemsJson.items.length > 0 && itemsJson.items[0]?.id) {
    const itemId = encodeURIComponent(itemsJson.items[0].id);
    const ogRes = await fetch(`${baseUrl}/items/${itemId}`, {
      headers: { Accept: 'text/html' },
    });
    if (!ogRes.ok) {
      throw new Error(`GET /items/${itemId} failed with HTTP ${ogRes.status}`);
    }
    const ogHtml = await ogRes.text();
    if (!ogHtml.includes('property="og:title"')) {
      throw new Error(`GET /items/${itemId} missing property="og:title"`);
    }
    console.log(`[smoke] PASS GET /items/${itemId} (OpenGraph tags injected)`);
  } else {
    console.log('[smoke] SKIP /items/:id OG check (no items returned)');
  }

  // 5. Decentralized node discovery manifest & Open Lab protocol contract check
  const nodeRes = await fetch(`${baseUrl}/.well-known/barterverse-node.json`);
  if (!nodeRes.ok) {
    throw new Error(`GET /.well-known/barterverse-node.json failed with HTTP ${nodeRes.status}`);
  }
  const nodeJson = await nodeRes.json();
  if (
    !nodeJson ||
    nodeJson.protocolVersion !== 'barterverse/0.1' ||
    !Array.isArray(nodeJson.capabilities) ||
    !nodeJson.capabilities.includes('open-lab-cicd') ||
    nodeJson.endpoints?.collabSummary !== '/api/collab/summary'
  ) {
    throw new Error(
      `GET /.well-known/barterverse-node.json failed Open Lab contract: ${JSON.stringify(nodeJson)}`
    );
  }
  if (expectedSha && nodeJson.gitSha !== expectedSha) {
    throw new Error(
      `/.well-known/barterverse-node.json returned gitSha=${nodeJson.gitSha ?? 'missing'}, expected ${expectedSha}`
    );
  }
  console.log(
    `[smoke] PASS GET /.well-known/barterverse-node.json (${nodeJson.nodeId}, protocol=${nodeJson.protocolVersion})`
  );

  // 6. Live Open Lab Golden Benchmark & CI/CD Summary check
  const summaryRes = await fetch(`${baseUrl}/api/collab/summary?runCheck=1`);
  if (!summaryRes.ok) {
    throw new Error(`GET /api/collab/summary?runCheck=1 failed with HTTP ${summaryRes.status}`);
  }
  const summaryJson = await summaryRes.json();
  if (
    !summaryJson ||
    typeof summaryJson.goldenFixtureCount !== 'number' ||
    summaryJson.goldenFixtureCount < 42 ||
    !Array.isArray(summaryJson.latestGoldenReport?.strategies) ||
    summaryJson.latestGoldenReport.strategies.length < 2
  ) {
    throw new Error(
      `GET /api/collab/summary?runCheck=1 returned invalid benchmark shape: ${JSON.stringify(summaryJson)}`
    );
  }
  if (summaryJson.gateEvaluation?.passed !== true) {
    const reasons = Array.isArray(summaryJson.gateEvaluation?.failures)
      ? summaryJson.gateEvaluation.failures.join('; ')
      : 'gateEvaluation.passed !== true';
    throw new Error(`Live Open Lab gate failed on ${baseUrl}: ${reasons}`);
  }
  if (expectedSha && summaryJson.cicd?.gitSha !== expectedSha) {
    throw new Error(
      `/api/collab/summary returned cicd.gitSha=${summaryJson.cicd?.gitSha ?? 'missing'}, expected ${expectedSha}`
    );
  }

  const primaryStrategy =
    summaryJson.latestGoldenReport.strategies.find((s) => s.strategyId === 'det_hybrid_rrf@v1') ??
    summaryJson.latestGoldenReport.strategies[0];
  console.log(
    `[smoke] PASS GET /api/collab/summary?runCheck=1 (gate=PASS, fixtures=${summaryJson.goldenFixtureCount}, primary=${primaryStrategy?.strategyId ?? 'n/a'}, ndcg=${primaryStrategy?.ndcgAt10?.toFixed?.(2) ?? '?'}, cycle=${primaryStrategy?.cyclePrecision?.toFixed?.(2) ?? '?'}, entries=${summaryJson.totalEntries ?? 0}, peers=${summaryJson.activePeerCount ?? 0})`
  );

  // 7. Open Lab entries, network peers, and public feed endpoints
  const [entriesRes, peersRes, feedRes] = await Promise.all([
    fetch(`${baseUrl}/api/collab/entries`),
    fetch(`${baseUrl}/api/network/peers`),
    fetch(`${baseUrl}/api/network/feed?limit=5`),
  ]);

  if (!entriesRes.ok) {
    throw new Error(`GET /api/collab/entries failed with HTTP ${entriesRes.status}`);
  }
  if (!peersRes.ok) {
    throw new Error(`GET /api/network/peers failed with HTTP ${peersRes.status}`);
  }
  if (!feedRes.ok) {
    throw new Error(`GET /api/network/feed?limit=5 failed with HTTP ${feedRes.status}`);
  }

  const [entriesJson, peersJson, feedJson] = await Promise.all([
    entriesRes.json(),
    peersRes.json(),
    feedRes.json(),
  ]);

  if (!Array.isArray(entriesJson?.entries)) {
    throw new Error(`GET /api/collab/entries invalid shape: ${JSON.stringify(entriesJson)}`);
  }
  if (!Array.isArray(peersJson?.peers)) {
    throw new Error(`GET /api/network/peers invalid shape: ${JSON.stringify(peersJson)}`);
  }
  if (!Array.isArray(feedJson?.items) || feedJson.protocolVersion !== 'barterverse/0.1') {
    throw new Error(`GET /api/network/feed invalid shape: ${JSON.stringify(feedJson)}`);
  }
  console.log(
    `[smoke] PASS Open Lab & Network endpoints (entries=${entriesJson.entries.length}, peers=${peersJson.peers.length}, feed=${feedJson.items.length})`
  );

  // 8. PWA manifest & service worker check
  const [manifestRes, swRes] = await Promise.all([
    fetch(`${baseUrl}/manifest.webmanifest`),
    fetch(`${baseUrl}/sw.js`),
  ]);
  if (!manifestRes.ok) {
    throw new Error(`GET /manifest.webmanifest failed with HTTP ${manifestRes.status}`);
  }
  const manifestJson = await manifestRes.json();
  if (manifestJson?.display !== 'standalone' || !Array.isArray(manifestJson?.icons) || manifestJson.icons.length === 0) {
    throw new Error(`GET /manifest.webmanifest returned invalid manifest: ${JSON.stringify(manifestJson)}`);
  }
  if (!swRes.ok) {
    throw new Error(`GET /sw.js failed with HTTP ${swRes.status}`);
  }
  console.log(
    `[smoke] PASS PWA assets (/manifest.webmanifest display=${manifestJson.display}, icons=${manifestJson.icons.length}, /sw.js HTTP ${swRes.status})`
  );

  return {
    healthJson,
    nodeJson,
    summaryJson,
    entriesCount: entriesJson.entries.length,
    peersCount: peersJson.peers.length,
    feedCount: feedJson.items.length,
  };
}

async function run() {
  /** @type {unknown} */
  let lastError;
  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    try {
      const outcome = await runOnce();
      if (writeSummary && summaryTarget) {
        const md = formatSmokeSummaryMarkdown(outcome);
        appendFileSync(summaryTarget, `${md}\n`, 'utf8');
        console.log(`[smoke] Appended Open Lab summary to ${summaryTarget}`);
      }
      return;
    } catch (err) {
      lastError = err;
      const msg = err instanceof Error ? err.message : String(err);
      if (attempt < maxAttempts) {
        console.log(
          `[smoke] Attempt ${attempt}/${maxAttempts} failed (${msg}); retrying in ${retryDelayMs}ms...`
        );
        await new Promise((resolve) => setTimeout(resolve, retryDelayMs));
      }
    }
  }
  throw lastError;
}

run().catch((err) => {
  console.error('[smoke] FAIL:', err instanceof Error ? err.message : err);
  process.exit(1);
});
