import http from 'node:http';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { collectPipeStatus } from './pipe-status.mjs';

function resolvePort(port) {
  if (port === undefined || port === null || port === '') {
    const envPort = Number(process.env.PORT ?? 4321);
    return Number.isFinite(envPort) && envPort >= 0 ? envPort : 4321;
  }
  const parsed = Number(port);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : 4321;
}

function renderHtml() {
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>BarterVerse v2 — Control Tower</title>
  <style>
    :root {
      color-scheme: light dark;
      --bg: #f6f8fa;
      --surface: #ffffff;
      --surface-alt: #f0f3f7;
      --border: #d8dee6;
      --text: #18202a;
      --muted: #5a6675;
      --accent: #2563eb;
      --accent-soft: rgba(37, 99, 235, 0.12);
      --ok: #15803d;
      --ok-bg: rgba(21, 128, 61, 0.12);
      --warn: #b45309;
      --warn-bg: rgba(180, 83, 9, 0.13);
      --bad: #b91c1c;
      --bad-bg: rgba(185, 28, 28, 0.12);
      --neutral: #475569;
      --neutral-bg: rgba(71, 85, 105, 0.12);
      --shadow: 0 1px 2px rgba(15, 23, 42, 0.06);
      --mono: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, "Liberation Mono", "Courier New", monospace;
      --sans: system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
    }

    @media (prefers-color-scheme: dark) {
      :root {
        --bg: #0b1017;
        --surface: #121923;
        --surface-alt: #18212e;
        --border: #253142;
        --text: #e6edf5;
        --muted: #8fa0b5;
        --accent: #60a5fa;
        --accent-soft: rgba(96, 165, 250, 0.14);
        --ok: #4ade80;
        --ok-bg: rgba(74, 222, 128, 0.14);
        --warn: #fbbf24;
        --warn-bg: rgba(251, 191, 36, 0.14);
        --bad: #f87171;
        --bad-bg: rgba(248, 113, 113, 0.15);
        --neutral: #94a3b8;
        --neutral-bg: rgba(148, 163, 184, 0.14);
        --shadow: 0 1px 3px rgba(0, 0, 0, 0.35);
      }
    }

    * {
      box-sizing: border-box;
    }

    body {
      margin: 0;
      font-family: var(--sans);
      background: var(--bg);
      color: var(--text);
      line-height: 1.45;
    }

    a {
      color: var(--accent);
      text-decoration: none;
    }

    a:hover {
      text-decoration: underline;
    }

    .container {
      max-width: 1360px;
      margin: 0 auto;
      padding: 20px 20px 44px;
    }

    header.topbar {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 16px;
      padding: 16px 20px;
      background: var(--surface);
      border: 1px solid var(--border);
      border-radius: 12px;
      box-shadow: var(--shadow);
      margin-bottom: 18px;
    }

    .brand h1 {
      margin: 0;
      font-size: 1.25rem;
      letter-spacing: -0.01em;
      display: flex;
      align-items: center;
      gap: 10px;
      flex-wrap: wrap;
    }

    .brand .subtitle {
      margin: 4px 0 0;
      font-size: 0.85rem;
      color: var(--muted);
      display: flex;
      flex-wrap: wrap;
      gap: 12px;
      align-items: center;
    }

    .quick-links {
      display: flex;
      flex-wrap: wrap;
      gap: 10px;
      font-size: 0.82rem;
    }

    .controls {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 8px;
    }

    .meta-pill {
      font-size: 0.78rem;
      color: var(--muted);
      background: var(--surface-alt);
      border: 1px solid var(--border);
      padding: 5px 10px;
      border-radius: 999px;
      font-family: var(--mono);
    }

    button {
      font: inherit;
      font-size: 0.84rem;
      font-weight: 600;
      padding: 6px 12px;
      border-radius: 8px;
      border: 1px solid var(--border);
      background: var(--surface-alt);
      color: var(--text);
      cursor: pointer;
    }

    button:hover {
      border-color: var(--accent);
    }

    button.primary {
      background: var(--accent);
      border-color: var(--accent);
      color: #ffffff;
    }

    button:disabled {
      opacity: 0.6;
      cursor: wait;
    }

    .banner-error {
      margin-bottom: 16px;
      padding: 10px 14px;
      border-radius: 10px;
      border: 1px solid var(--bad);
      background: var(--bad-bg);
      color: var(--bad);
      font-size: 0.88rem;
      display: none;
    }

    .section-title {
      font-size: 0.82rem;
      text-transform: uppercase;
      letter-spacing: 0.06em;
      color: var(--muted);
      margin: 22px 0 10px;
      font-weight: 700;
    }

    .env-grid {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(300px, 1fr));
      gap: 14px;
    }

    .card {
      background: var(--surface);
      border: 1px solid var(--border);
      border-radius: 12px;
      padding: 16px;
      box-shadow: var(--shadow);
    }

    .card-header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
      margin-bottom: 10px;
    }

    .card-title {
      font-weight: 700;
      font-size: 1rem;
      text-transform: capitalize;
      display: flex;
      align-items: center;
      gap: 8px;
    }

    .badges {
      display: flex;
      align-items: center;
      gap: 6px;
      flex-wrap: wrap;
    }

    .badge {
      display: inline-flex;
      align-items: center;
      gap: 4px;
      padding: 2px 8px;
      border-radius: 999px;
      font-size: 0.72rem;
      font-weight: 700;
      letter-spacing: 0.03em;
      text-transform: uppercase;
      font-family: var(--mono);
    }

    .badge-ok {
      color: var(--ok);
      background: var(--ok-bg);
    }

    .badge-warn {
      color: var(--warn);
      background: var(--warn-bg);
    }

    .badge-bad {
      color: var(--bad);
      background: var(--bad-bg);
    }

    .badge-neutral {
      color: var(--neutral);
      background: var(--neutral-bg);
    }

    .badge-accent {
      color: var(--accent);
      background: var(--accent-soft);
    }

    .kv-grid {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 8px 12px;
      margin-top: 10px;
      font-size: 0.84rem;
    }

    .kv-label {
      color: var(--muted);
      font-size: 0.76rem;
      display: block;
    }

    .kv-val {
      font-family: var(--mono);
      font-size: 0.82rem;
      word-break: break-all;
    }

    .card-links {
      margin-top: 10px;
      padding-top: 10px;
      border-top: 1px solid var(--border);
      display: flex;
      flex-wrap: wrap;
      gap: 12px;
      font-size: 0.8rem;
    }

    .pipeline-strip {
      display: grid;
      grid-template-columns: repeat(5, minmax(170px, 1fr));
      gap: 12px;
      overflow-x: auto;
      padding-bottom: 4px;
    }

    .stage-card {
      position: relative;
      background: var(--surface);
      border: 1px solid var(--border);
      border-radius: 12px;
      padding: 13px 14px;
      box-shadow: var(--shadow);
      display: flex;
      flex-direction: column;
      justify-content: space-between;
      gap: 8px;
      min-height: 112px;
    }

    .stage-step {
      font-size: 0.72rem;
      font-family: var(--mono);
      color: var(--muted);
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 6px;
    }

    .stage-name {
      font-weight: 700;
      font-size: 0.9rem;
      line-height: 1.3;
    }

    .stage-detail {
      font-size: 0.78rem;
      color: var(--muted);
      font-family: var(--mono);
    }

    .two-col {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(460px, 1fr));
      gap: 14px;
      margin-top: 16px;
    }

    .toolbar {
      display: flex;
      flex-wrap: wrap;
      gap: 8px;
      align-items: center;
      margin-bottom: 10px;
    }

    .toolbar input[type="search"],
    .toolbar select {
      font: inherit;
      font-size: 0.85rem;
      padding: 6px 10px;
      border-radius: 8px;
      border: 1px solid var(--border);
      background: var(--surface-alt);
      color: var(--text);
    }

    .toolbar input[type="search"] {
      flex: 1 1 240px;
    }

    .table-wrap {
      overflow-x: auto;
    }

    table {
      width: 100%;
      border-collapse: collapse;
      font-size: 0.84rem;
    }

    th,
    td {
      text-align: left;
      padding: 8px 10px;
      border-bottom: 1px solid var(--border);
      vertical-align: top;
    }

    th {
      font-size: 0.74rem;
      text-transform: uppercase;
      letter-spacing: 0.05em;
      color: var(--muted);
      font-weight: 700;
    }

    tr:last-child td {
      border-bottom: none;
    }

    .mono {
      font-family: var(--mono);
      font-size: 0.8rem;
    }

    .empty-state {
      padding: 16px 8px;
      color: var(--muted);
      font-size: 0.86rem;
      text-align: center;
    }

    .sub-heading {
      font-size: 0.78rem;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.05em;
      color: var(--muted);
      margin: 14px 0 6px;
    }

    @media (max-width: 960px) {
      .two-col {
        grid-template-columns: 1fr;
      }
    }
  </style>
</head>
<body>
  <div class="container">
    <header class="topbar">
      <div class="brand">
        <h1>
          BarterVerse v2 Control Tower
          <span class="badge badge-accent" id="repo-badge">creat-o-r/barterverse2</span>
        </h1>
        <div class="subtitle">
          <span id="last-updated">Loading status...</span>
          <span class="quick-links" id="quick-links"></span>
        </div>
      </div>
      <div class="controls">
        <span class="meta-pill" id="refresh-state">Auto-refresh: 15s</span>
        <button type="button" id="toggle-refresh">Pause</button>
        <button type="button" class="primary" id="refresh-now">Refresh Now</button>
      </div>
    </header>

    <div class="banner-error" id="error-banner" role="alert"></div>

    <div class="section-title">Live Environments &amp; Local Workspace</div>
    <section class="env-grid" id="env-strip"></section>

    <div class="section-title">5-Stage Gated Pipeline</div>
    <section class="pipeline-strip" id="pipeline-strip"></section>

    <div class="two-col">
      <section class="card">
        <div class="card-header">
          <div class="card-title">Uncommitted Files (All Worktrees)</div>
          <span class="badge badge-neutral" id="files-count-badge">0</span>
        </div>
        <div class="toolbar">
          <input type="search" id="file-search" placeholder="Filter by worktree, path, or status..." aria-label="Filter uncommitted files" />
          <select id="file-status-filter" aria-label="Filter by git status">
            <option value="">All statuses</option>
            <option value="M">Modified (M)</option>
            <option value="??">Untracked (??)</option>
            <option value="A">Added (A)</option>
            <option value="D">Deleted (D)</option>
          </select>
        </div>
        <div class="table-wrap" id="uncommitted-table"></div>
      </section>

      <section class="card">
        <div class="card-header">
          <div class="card-title">Branches &amp; Worktrees</div>
          <span class="badge badge-neutral" id="branches-count-badge">0</span>
        </div>
        <div class="table-wrap" id="branches-table"></div>
        <div class="sub-heading">Worktrees</div>
        <div class="table-wrap" id="worktrees-table"></div>
      </section>
    </div>

    <div class="two-col">
      <section class="card">
        <div class="card-header">
          <div class="card-title">Pull Requests</div>
          <span class="badge badge-neutral" id="prs-count-badge">0</span>
        </div>
        <div class="table-wrap" id="prs-table"></div>
      </section>

      <section class="card">
        <div class="card-header">
          <div class="card-title">Recent CI/CD Runs</div>
          <span class="badge badge-neutral" id="runs-count-badge">0</span>
        </div>
        <div class="table-wrap" id="runs-table"></div>
      </section>
    </div>
  </div>

  <script>
    const REFRESH_INTERVAL_MS = 15000;
    let paused = false;
    let countdownSec = 15;
    let latestData = null;
    let inFlight = false;

    const el = {
      repoBadge: document.getElementById('repo-badge'),
      lastUpdated: document.getElementById('last-updated'),
      quickLinks: document.getElementById('quick-links'),
      refreshState: document.getElementById('refresh-state'),
      toggleRefresh: document.getElementById('toggle-refresh'),
      refreshNow: document.getElementById('refresh-now'),
      errorBanner: document.getElementById('error-banner'),
      envStrip: document.getElementById('env-strip'),
      pipelineStrip: document.getElementById('pipeline-strip'),
      filesCountBadge: document.getElementById('files-count-badge'),
      fileSearch: document.getElementById('file-search'),
      fileStatusFilter: document.getElementById('file-status-filter'),
      uncommittedTable: document.getElementById('uncommitted-table'),
      branchesCountBadge: document.getElementById('branches-count-badge'),
      branchesTable: document.getElementById('branches-table'),
      worktreesTable: document.getElementById('worktrees-table'),
      prsCountBadge: document.getElementById('prs-count-badge'),
      prsTable: document.getElementById('prs-table'),
      runsCountBadge: document.getElementById('runs-count-badge'),
      runsTable: document.getElementById('runs-table'),
    };

    function escapeHtml(value) {
      return String(value ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
    }

    function safeHttpUrl(value) {
      if (typeof value !== 'string') return null;
      return /^https?:\\/\\//i.test(value) ? value : null;
    }

    function shortSha(sha) {
      return sha ? String(sha).slice(0, 7) : '—';
    }

    function shasMatch(a, b) {
      if (!a || !b) return null;
      const sa = String(a).toLowerCase();
      const sb = String(b).toLowerCase();
      return sa.startsWith(sb) || sb.startsWith(sa);
    }

    function formatBool(val) {
      if (val === true) return 'on';
      if (val === false) return 'off';
      return '?';
    }

    function formatTimestamp(iso) {
      if (!iso) return '—';
      const d = new Date(iso);
      if (Number.isNaN(d.getTime())) return String(iso);
      return d.toLocaleString();
    }

    function renderQuickLinks(repo) {
      const base = 'https://github.com/' + encodeURI(repo || 'creat-o-r/barterverse2');
      const links = [
        ['Branches', base + '/branches'],
        ['Pull Requests', base + '/pulls'],
        ['Actions', base + '/actions'],
        ['Deployments', base + '/deployments'],
      ];
      el.quickLinks.innerHTML = links
        .map(([label, href]) => '<a href="' + escapeHtml(href) + '" target="_blank" rel="noreferrer">' + escapeHtml(label) + '</a>')
        .join('');
    }

    function renderEnvironments(data) {
      const originMainSha = data.git?.originMainSha ?? null;
      const envCards = (data.environments || []).map((env) => {
        const upBadge = env.ok
          ? '<span class="badge badge-ok">UP</span>'
          : '<span class="badge badge-bad">DOWN</span>';

        const synced = shasMatch(env.gitSha, originMainSha);
        let syncBadge = '<span class="badge badge-neutral">SHA ?</span>';
        if (synced === true) {
          syncBadge = '<span class="badge badge-ok">SYNCED</span>';
        } else if (synced === false) {
          syncBadge = '<span class="badge badge-warn">DRIFT</span>';
        }

        const lab = env.openLab || null;
        let labBadge = '<span class="badge badge-neutral">LAB ?</span>';
        if (lab?.gatePassed === true) {
          labBadge = '<span class="badge badge-ok">LAB PASS</span>';
        } else if (lab?.gatePassed === false) {
          labBadge = '<span class="badge badge-bad">LAB FAIL</span>';
        } else if (lab?.ok) {
          labBadge = '<span class="badge badge-neutral">LAB UP</span>';
        }

        const labGateText =
          lab?.gatePassed === true
            ? 'PASS (' + (lab.goldenFixtureCount ?? '?') + ' fixtures)'
            : lab?.gatePassed === false
              ? 'FAIL (' + (lab.goldenFixtureCount ?? '?') + ' fixtures)'
              : (lab?.goldenFixtureCount ?? '?') + ' fixtures';
        const labMetricsText = lab?.bestStrategy
          ? Number(lab.bestStrategy.ndcgAt10).toFixed(2) + ' / ' + Number(lab.bestStrategy.cyclePrecision).toFixed(2)
          : '—';
        const labEntriesText =
          lab && lab.totalEntries !== null
            ? lab.totalEntries + ' (' + (lab.testCaseCount ?? 0) + ' tests)'
            : '—';
        const labPeersText =
          lab && lab.activePeerCount !== null
            ? String(lab.activePeerCount) + ' active (' + (lab.nodeMode || 'standalone') + ')'
            : '—';

        const safeUrl = safeHttpUrl(env.url);
        const linkHtml = safeUrl
          ? '<a href="' + escapeHtml(safeUrl) + '" target="_blank" rel="noreferrer">Open App</a>' +
            '<a href="' + escapeHtml(safeUrl + '/api/health') + '" target="_blank" rel="noreferrer">/api/health</a>' +
            '<a href="' + escapeHtml(safeUrl + '/.well-known/barterverse-node.json') + '" target="_blank" rel="noreferrer">Node Manifest</a>' +
            '<a href="' + escapeHtml(safeUrl + '/api/collab/summary?runCheck=1') + '" target="_blank" rel="noreferrer">Open Lab API</a>'
          : '';

        const errHtml = (env.error || lab?.error)
          ? '<div class="mono" style="margin-top:8px;color:var(--bad);">' + escapeHtml(env.error || lab?.error) + '</div>'
          : '';

        return (
          '<article class="card">' +
            '<div class="card-header">' +
              '<div class="card-title">' + escapeHtml(env.name) + '</div>' +
              '<div class="badges">' + upBadge + syncBadge + labBadge + '</div>' +
            '</div>' +
            '<div class="kv-grid">' +
              '<div><span class="kv-label">Live gitSha</span><span class="kv-val" title="' + escapeHtml(env.gitSha || '') + '">' + escapeHtml(shortSha(env.gitSha)) + '</span></div>' +
              '<div><span class="kv-label">Latency</span><span class="kv-val">' + escapeHtml(env.latencyMs ?? '—') + ' ms</span></div>' +
              '<div><span class="kv-label">AI Provider</span><span class="kv-val">' + escapeHtml(env.aiProvider ?? '—') + '</span></div>' +
              '<div><span class="kv-label">Items</span><span class="kv-val">' + escapeHtml(env.itemsCount ?? '—') + '</span></div>' +
              '<div><span class="kv-label">Google OAuth</span><span class="kv-val">' + escapeHtml(formatBool(env.googleOAuthEnabled)) + '</span></div>' +
              '<div><span class="kv-label">Demo Login</span><span class="kv-val">' + escapeHtml(formatBool(env.demoLoginEnabled)) + '</span></div>' +
              '<div><span class="kv-label">Open Lab Gate</span><span class="kv-val">' + escapeHtml(labGateText) + '</span></div>' +
              '<div><span class="kv-label">Golden NDCG / Cycle</span><span class="kv-val">' + escapeHtml(labMetricsText) + '</span></div>' +
              '<div><span class="kv-label">RFCs / Test Cases</span><span class="kv-val">' + escapeHtml(labEntriesText) + '</span></div>' +
              '<div><span class="kv-label">Network Peers</span><span class="kv-val">' + escapeHtml(labPeersText) + '</span></div>' +
            '</div>' +
            errHtml +
            '<div class="card-links">' + linkHtml + '</div>' +
          '</article>'
        );
      });

      const git = data.git || {};
      const totalDirty = git.totalUncommittedCount ?? git.uncommittedCount ?? 0;
      const unpushedWt = git.unpushedWorktreesCount ?? 0;
      const wsBadge = !git.available
        ? '<span class="badge badge-bad">UNAVAILABLE</span>'
        : totalDirty > 0
          ? '<span class="badge badge-warn">' + escapeHtml(totalDirty) + ' DIRTY</span>'
          : unpushedWt > 0
            ? '<span class="badge badge-accent">' + escapeHtml(unpushedWt) + ' UNPUSHED</span>'
            : '<span class="badge badge-ok">CLEAN</span>';

      const localCard =
        '<article class="card">' +
          '<div class="card-header">' +
            '<div class="card-title">Local Workspace</div>' +
            '<div class="badges">' + wsBadge + '</div>' +
          '</div>' +
          '<div class="kv-grid">' +
            '<div><span class="kv-label">Current Branch</span><span class="kv-val">' + escapeHtml(git.currentBranch ?? '—') + '</span></div>' +
            '<div><span class="kv-label">Uncommitted (All WT)</span><span class="kv-val">' + escapeHtml(totalDirty) + ' files (' + escapeHtml(git.uncommittedCount ?? 0) + ' here)</span></div>' +
            '<div><span class="kv-label">Unpushed Worktrees</span><span class="kv-val">' + escapeHtml(unpushedWt) + '</span></div>' +
            '<div><span class="kv-label">origin/main SHA</span><span class="kv-val">' + escapeHtml(shortSha(git.originMainSha)) + '</span></div>' +
            '<div><span class="kv-label">local main SHA</span><span class="kv-val">' + escapeHtml(shortSha(git.localMainSha)) + '</span></div>' +
            '<div><span class="kv-label">Branches / Worktrees</span><span class="kv-val">' + escapeHtml((git.branches || []).length) + ' / ' + escapeHtml((git.worktrees || []).length) + '</span></div>' +
          '</div>' +
          (git.error ? '<div class="mono" style="margin-top:8px;color:var(--bad);">' + escapeHtml(git.error) + '</div>' : '') +
        '</article>';

      el.envStrip.innerHTML = envCards.join('') + localCard;
    }

    function badgeForRun(run) {
      if (!run) return { cls: 'badge-neutral', text: 'NO DATA' };
      const outcome = (run.conclusion || run.status || '').toLowerCase();
      if (outcome === 'success') return { cls: 'badge-ok', text: 'PASS' };
      if (outcome === 'failure' || outcome === 'timed_out' || outcome === 'cancelled') {
        return { cls: 'badge-bad', text: outcome.toUpperCase() };
      }
      if (outcome === 'in_progress' || outcome === 'queued' || outcome === 'waiting') {
        return { cls: 'badge-warn', text: outcome.replace('_', ' ').toUpperCase() };
      }
      return { cls: 'badge-neutral', text: outcome ? outcome.toUpperCase() : 'UNKNOWN' };
    }

    function renderPipeline(data) {
      const prs = data.github?.prs || [];
      const runs = data.github?.runs || [];
      const envs = data.environments || [];
      const originMainSha = data.git?.originMainSha ?? null;

      const openPrs = prs.filter((p) => String(p.state).toUpperCase() === 'OPEN');
      const latestRun = runs[0] || null;
      const latestMainRun = runs.find((r) => r.headBranch === 'main') || latestRun;
      const staging = envs.find((e) => e.name === 'staging');
      const production = envs.find((e) => e.name === 'production');

      const prBadge = openPrs.length > 0
        ? { cls: 'badge-accent', text: openPrs.length + ' OPEN' }
        : { cls: 'badge-ok', text: 'IDLE' };

      const runBadge = badgeForRun(latestRun);
      const mainBadge = badgeForRun(latestMainRun);

      const envStageBadge = (env) => {
        if (!env) return { cls: 'badge-neutral', text: 'UNKNOWN' };
        if (!env.ok) return { cls: 'badge-bad', text: 'DOWN' };
        const synced = shasMatch(env.gitSha, originMainSha);
        if (synced === true) return { cls: 'badge-ok', text: 'UP & SYNCED' };
        if (synced === false) return { cls: 'badge-warn', text: 'UP (DRIFT)' };
        return { cls: 'badge-ok', text: 'UP' };
      };

      const stages = [
        {
          step: 'STAGE 1',
          name: 'Feature PR',
          badge: prBadge,
          detail: openPrs.length > 0
            ? '#' + openPrs[0].number + ' ' + openPrs[0].headRefName
            : 'Branch ' + (data.git?.currentBranch || '—'),
        },
        {
          step: 'STAGE 2',
          name: 'Fast Gate + Open Lab',
          badge: runBadge,
          detail: 'typecheck + vitest + lab:check + vite build',
        },
        {
          step: 'STAGE 3',
          name: 'Postgres 17 + Playwright E2E + Docker & Wrangler',
          badge: mainBadge,
          detail: latestMainRun ? 'Run #' + latestMainRun.databaseId : 'Awaiting run',
        },
        {
          step: 'STAGE 4',
          name: 'Deploy Staging + Lab Smoke',
          badge: envStageBadge(staging),
          detail: staging
            ? 'sha ' + shortSha(staging.gitSha) + ' (' + staging.latencyMs + 'ms) · lab ' + (staging.openLab?.gatePassed === true ? 'PASS' : staging.openLab?.gatePassed === false ? 'FAIL' : '?')
            : '—',
        },
        {
          step: 'STAGE 5',
          name: 'Deploy Production + Lab Smoke',
          badge: envStageBadge(production),
          detail: production
            ? 'sha ' + shortSha(production.gitSha) + ' (' + production.latencyMs + 'ms) · lab ' + (production.openLab?.gatePassed === true ? 'PASS' : production.openLab?.gatePassed === false ? 'FAIL' : '?')
            : '—',
        },
      ];

      el.pipelineStrip.innerHTML = stages
        .map((s) => (
          '<article class="stage-card">' +
            '<div class="stage-step">' +
              '<span>' + escapeHtml(s.step) + '</span>' +
              '<span class="badge ' + s.badge.cls + '">' + escapeHtml(s.badge.text) + '</span>' +
            '</div>' +
            '<div class="stage-name">' + escapeHtml(s.name) + '</div>' +
            '<div class="stage-detail">' + escapeHtml(s.detail) + '</div>' +
          '</article>'
        ))
        .join('');
    }

    function statusBadgeClass(status) {
      if (!status) return 'badge-neutral';
      if (status.includes('D')) return 'badge-bad';
      if (status.includes('A')) return 'badge-ok';
      if (status.includes('?')) return 'badge-accent';
      return 'badge-warn';
    }

    function renderUncommittedFiles() {
      const files = latestData?.git?.allUncommittedFiles || latestData?.git?.uncommittedFiles || [];
      const query = el.fileSearch.value.trim().toLowerCase();
      const statusFilter = el.fileStatusFilter.value;

      const filtered = files.filter((file) => {
        if (statusFilter && !file.status.includes(statusFilter)) return false;
        if (!query) return true;
        return (
          (file.worktree || '').toLowerCase().includes(query) ||
          file.path.toLowerCase().includes(query) ||
          file.status.toLowerCase().includes(query)
        );
      });

      el.filesCountBadge.textContent =
        files.length === filtered.length
          ? String(files.length)
          : filtered.length + ' / ' + files.length;

      if (files.length === 0) {
        el.uncommittedTable.innerHTML = '<div class="empty-state">All worktrees are clean.</div>';
        return;
      }

      if (filtered.length === 0) {
        el.uncommittedTable.innerHTML = '<div class="empty-state">No files match the active filter.</div>';
        return;
      }

      el.uncommittedTable.innerHTML =
        '<table><thead><tr><th>Worktree</th><th style="width:88px;">Status</th><th>Path</th></tr></thead><tbody>' +
        filtered
          .map((f) => {
            const wtName = f.worktree || latestData?.git?.currentBranch || 'main';
            return (
              '<tr>' +
                '<td class="mono"><span class="badge badge-neutral">' + escapeHtml(wtName) + '</span></td>' +
                '<td><span class="badge ' + statusBadgeClass(f.status) + '">' + escapeHtml(f.status) + '</span></td>' +
                '<td class="mono">' + escapeHtml(f.path) + '</td>' +
              '</tr>'
            );
          })
          .join('') +
        '</tbody></table>';
    }

    function renderBranchesAndWorktrees(data) {
      const git = data.git || {};
      const branches = git.branches || [];
      const worktrees = git.worktrees || [];
      const repo = data.repo || 'creat-o-r/barterverse2';

      el.branchesCountBadge.textContent = branches.length + ' branches / ' + worktrees.length + ' wt';

      if (branches.length === 0) {
        el.branchesTable.innerHTML = '<div class="empty-state">No local branches found.</div>';
      } else {
        el.branchesTable.innerHTML =
          '<table><thead><tr><th>Branch</th><th>SHA</th><th>Details</th></tr></thead><tbody>' +
          branches
            .map((b) => {
              const marker = b.current ? '* ' : b.worktreeCheckedOut ? '+ ' : '';
              const ghUrl = 'https://github.com/' + encodeURI(repo) + '/tree/' + encodeURIComponent(b.name);
              return (
                '<tr>' +
                  '<td class="mono">' + escapeHtml(marker) + '<a href="' + escapeHtml(ghUrl) + '" target="_blank" rel="noreferrer">' + escapeHtml(b.name) + '</a></td>' +
                  '<td class="mono">' + escapeHtml(shortSha(b.sha)) + '</td>' +
                  '<td class="mono">' + escapeHtml(b.details || '—') + '</td>' +
                '</tr>'
              );
            })
            .join('') +
          '</tbody></table>';
      }

      if (worktrees.length === 0) {
        el.worktreesTable.innerHTML = '<div class="empty-state">No worktrees reported.</div>';
      } else {
        el.worktreesTable.innerHTML =
          '<table><thead><tr><th>Ref</th><th>HEAD</th><th>Working Tree</th><th>vs origin/main</th><th>Path</th></tr></thead><tbody>' +
          worktrees
            .map((wt) => {
              const ref = wt.branch || (wt.detached ? 'detached' : 'unknown');
              const wtDirtyCount = typeof wt.uncommittedCount === 'number' ? wt.uncommittedCount : 0;
              const treeBadge = wt.statusError
                ? '<span class="badge badge-bad" title="' + escapeHtml(wt.statusError) + '">ERROR</span>'
                : wtDirtyCount > 0
                  ? '<span class="badge badge-warn">' + escapeHtml(wtDirtyCount) + ' DIRTY</span>'
                  : '<span class="badge badge-ok">CLEAN</span>';

              let syncBadge = '<span class="badge badge-neutral">?</span>';
              if (typeof wt.aheadOfMain === 'number' && typeof wt.behindMain === 'number') {
                if (wt.aheadOfMain === 0 && wt.behindMain === 0) {
                  syncBadge = '<span class="badge badge-ok">synced</span>';
                } else {
                  const badges = [];
                  if (wt.aheadOfMain > 0) {
                    badges.push('<span class="badge badge-accent">+' + escapeHtml(wt.aheadOfMain) + ' ahead</span>');
                  }
                  if (wt.behindMain > 0) {
                    badges.push('<span class="badge badge-neutral">-' + escapeHtml(wt.behindMain) + ' behind</span>');
                  }
                  syncBadge = badges.join(' ');
                }
              }

              return (
                '<tr>' +
                  '<td class="mono">' + escapeHtml(ref) + '</td>' +
                  '<td class="mono">' + escapeHtml(shortSha(wt.head)) + '</td>' +
                  '<td>' + treeBadge + '</td>' +
                  '<td>' + syncBadge + '</td>' +
                  '<td class="mono">' + escapeHtml(wt.path) + '</td>' +
                '</tr>'
              );
            })
            .join('') +
          '</tbody></table>';
      }
    }

    function renderPullRequests(data) {
      const github = data.github || {};
      const prs = github.prs || [];
      el.prsCountBadge.textContent = String(prs.length);

      if (!github.available) {
        el.prsTable.innerHTML = '<div class="empty-state">' + escapeHtml(github.error || 'GitHub CLI unavailable') + '</div>';
        return;
      }

      if (prs.length === 0) {
        el.prsTable.innerHTML = '<div class="empty-state">' + escapeHtml(github.error || 'No pull requests found.') + '</div>';
        return;
      }

      el.prsTable.innerHTML =
        '<table><thead><tr><th>PR</th><th>State</th><th>Head</th><th>Title</th></tr></thead><tbody>' +
        prs
          .map((pr) => {
            const state = String(pr.state || '').toUpperCase();
            const stateCls =
              state === 'MERGED' ? 'badge-ok' : state === 'OPEN' ? 'badge-accent' : 'badge-neutral';
            const autoTag = pr.autoMergeRequest ? ' <span class="badge badge-warn">auto</span>' : '';
            const safeUrl = safeHttpUrl(pr.url);
            const prLink = safeUrl
              ? '<a href="' + escapeHtml(safeUrl) + '" target="_blank" rel="noreferrer">#' + escapeHtml(pr.number) + '</a>'
              : '#' + escapeHtml(pr.number);

            return (
              '<tr>' +
                '<td class="mono">' + prLink + '</td>' +
                '<td><span class="badge ' + stateCls + '">' + escapeHtml(state) + '</span>' + autoTag + '</td>' +
                '<td class="mono">' + escapeHtml(pr.headRefName || '—') + '</td>' +
                '<td>' + escapeHtml(pr.title || '') + '</td>' +
              '</tr>'
            );
          })
          .join('') +
        '</tbody></table>';
    }

    function renderRuns(data) {
      const github = data.github || {};
      const runs = github.runs || [];
      el.runsCountBadge.textContent = String(runs.length);

      if (!github.available) {
        el.runsTable.innerHTML = '<div class="empty-state">' + escapeHtml(github.error || 'GitHub CLI unavailable') + '</div>';
        return;
      }

      if (runs.length === 0) {
        el.runsTable.innerHTML = '<div class="empty-state">' + escapeHtml(github.error || 'No workflow runs found.') + '</div>';
        return;
      }

      el.runsTable.innerHTML =
        '<table><thead><tr><th>Run</th><th>Status</th><th>Trigger</th><th>Title</th><th>Created</th></tr></thead><tbody>' +
        runs
          .map((run) => {
            const badge = badgeForRun(run);
            const safeUrl = safeHttpUrl(run.url);
            const runLink = safeUrl
              ? '<a href="' + escapeHtml(safeUrl) + '" target="_blank" rel="noreferrer">' + escapeHtml(run.databaseId) + '</a>'
              : escapeHtml(run.databaseId);

            return (
              '<tr>' +
                '<td class="mono">' + runLink + '</td>' +
                '<td><span class="badge ' + badge.cls + '">' + escapeHtml(badge.text) + '</span></td>' +
                '<td class="mono">' + escapeHtml((run.event || '?') + '/' + (run.headBranch || '?')) + '</td>' +
                '<td>' + escapeHtml(run.displayTitle || '') + '</td>' +
                '<td class="mono">' + escapeHtml(formatTimestamp(run.createdAt)) + '</td>' +
              '</tr>'
            );
          })
          .join('') +
        '</tbody></table>';
    }

    function renderAll(data) {
      latestData = data;
      el.repoBadge.textContent = data.repo || 'creat-o-r/barterverse2';
      el.lastUpdated.textContent = 'Updated ' + formatTimestamp(data.generatedAt);
      renderQuickLinks(data.repo);
      renderEnvironments(data);
      renderPipeline(data);
      renderUncommittedFiles();
      renderBranchesAndWorktrees(data);
      renderPullRequests(data);
      renderRuns(data);
    }

    async function refreshStatus() {
      if (inFlight) return;
      inFlight = true;
      el.refreshNow.disabled = true;
      try {
        const res = await fetch('/api/status', { cache: 'no-store' });
        if (!res.ok) {
          throw new Error('HTTP ' + res.status);
        }
        const data = await res.json();
        el.errorBanner.style.display = 'none';
        el.errorBanner.textContent = '';
        renderAll(data);
        countdownSec = Math.floor(REFRESH_INTERVAL_MS / 1000);
      } catch (err) {
        el.errorBanner.style.display = 'block';
        el.errorBanner.textContent =
          'Failed to refresh status: ' + (err instanceof Error ? err.message : String(err));
      } finally {
        inFlight = false;
        el.refreshNow.disabled = false;
        updateRefreshLabel();
      }
    }

    function updateRefreshLabel() {
      if (paused) {
        el.refreshState.textContent = 'Auto-refresh: Paused';
        el.toggleRefresh.textContent = 'Resume';
      } else {
        el.refreshState.textContent = 'Auto-refresh: ' + countdownSec + 's';
        el.toggleRefresh.textContent = 'Pause';
      }
    }

    el.toggleRefresh.addEventListener('click', () => {
      paused = !paused;
      if (!paused) {
        countdownSec = Math.floor(REFRESH_INTERVAL_MS / 1000);
      }
      updateRefreshLabel();
    });

    el.refreshNow.addEventListener('click', () => {
      refreshStatus();
    });

    el.fileSearch.addEventListener('input', renderUncommittedFiles);
    el.fileStatusFilter.addEventListener('change', renderUncommittedFiles);

    setInterval(() => {
      if (paused || inFlight) return;
      countdownSec -= 1;
      if (countdownSec <= 0) {
        refreshStatus();
      } else {
        updateRefreshLabel();
      }
    }, 1000);

    refreshStatus();
  </script>
</body>
</html>`;
}

export function startPipeDashboardServer(port = Number(process.env.PORT ?? 4321)) {
  const targetPort = resolvePort(port);

  const server = http.createServer(async (req, res) => {
    const requestUrl = new URL(req.url || '/', 'http://127.0.0.1');

    if (req.method !== 'GET') {
      res.writeHead(405, {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'no-store',
        Allow: 'GET',
      });
      res.end(JSON.stringify({ error: 'Method Not Allowed' }));
      return;
    }

    if (requestUrl.pathname === '/api/status') {
      try {
        const status = await collectPipeStatus();
        res.writeHead(200, {
          'Content-Type': 'application/json; charset=utf-8',
          'Cache-Control': 'no-store',
        });
        res.end(JSON.stringify(status));
      } catch (err) {
        res.writeHead(500, {
          'Content-Type': 'application/json; charset=utf-8',
          'Cache-Control': 'no-store',
        });
        res.end(
          JSON.stringify({
            error: err instanceof Error ? err.message : String(err),
          })
        );
      }
      return;
    }

    if (requestUrl.pathname === '/') {
      res.writeHead(200, {
        'Content-Type': 'text/html; charset=utf-8',
        'Cache-Control': 'no-store',
      });
      res.end(renderHtml());
      return;
    }

    res.writeHead(404, {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
    });
    res.end(JSON.stringify({ error: 'Not Found' }));
  });

  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(targetPort, '127.0.0.1', () => {
      server.removeListener('error', reject);
      resolve(server);
    });
  });
}

function isMainModule() {
  if (!process.argv[1]) return false;
  return pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url;
}

if (isMainModule()) {
  startPipeDashboardServer()
    .then((server) => {
      const address = server.address();
      const port = typeof address === 'object' && address ? address.port : resolvePort();
      console.log(`BarterVerse v2 Control Tower listening at http://127.0.0.1:${port}`);

      const shutdown = () => {
        server.close(() => process.exit(0));
      };
      process.on('SIGINT', shutdown);
      process.on('SIGTERM', shutdown);
    })
    .catch((err) => {
      console.error('[pipe:ui] Failed to start server:', err instanceof Error ? err.message : err);
      process.exit(1);
    });
}
