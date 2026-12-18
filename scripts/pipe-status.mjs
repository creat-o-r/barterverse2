import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

const REPO = 'creat-o-r/barterverse2';
const FETCH_TIMEOUT_MS = 8000;
const ENVIRONMENTS = [
  { name: 'production', url: 'https://barterverse2.tlayenplatform.workers.dev' },
  { name: 'staging', url: 'https://barterverse2-staging.tlayenplatform.workers.dev' },
];

const jsonMode = process.argv.includes('--json');

async function fetchJsonWithLatency(url, timeoutMs = FETCH_TIMEOUT_MS) {
  const startedAt = Date.now();
  try {
    const res = await fetch(url, {
      signal: AbortSignal.timeout(timeoutMs),
      headers: { Accept: 'application/json' },
    });
    const latencyMs = Date.now() - startedAt;
    if (!res.ok) {
      return { ok: false, status: res.status, latencyMs, data: null, error: `HTTP ${res.status}` };
    }
    const data = await res.json();
    return { ok: true, status: res.status, latencyMs, data, error: null };
  } catch (err) {
    const latencyMs = Date.now() - startedAt;
    const message = err instanceof Error ? err.message : String(err);
    return { ok: false, status: null, latencyMs, data: null, error: message };
  }
}

async function fetchEnvironmentStatus(envConfig) {
  const [healthRes, itemsRes, nodeRes, collabRes] = await Promise.all([
    fetchJsonWithLatency(`${envConfig.url}/api/health`),
    fetchJsonWithLatency(`${envConfig.url}/api/items`),
    fetchJsonWithLatency(`${envConfig.url}/.well-known/barterverse-node.json`),
    fetchJsonWithLatency(`${envConfig.url}/api/collab/summary?runCheck=1`),
  ]);

  const health = healthRes.data && typeof healthRes.data === 'object' ? healthRes.data : null;
  const itemsList =
    itemsRes.data && typeof itemsRes.data === 'object' && Array.isArray(itemsRes.data.items)
      ? itemsRes.data.items
      : null;
  const node = nodeRes.data && typeof nodeRes.data === 'object' ? nodeRes.data : null;
  const collab = collabRes.data && typeof collabRes.data === 'object' ? collabRes.data : null;
  const strategies = Array.isArray(collab?.latestGoldenReport?.strategies)
    ? collab.latestGoldenReport.strategies
    : [];
  const bestStrategyRaw =
    strategies.find((s) => s?.strategyId === 'det_hybrid_rrf@v1') ?? strategies[0] ?? null;
  const gatePassed =
    typeof collab?.gateEvaluation?.passed === 'boolean' ? collab.gateEvaluation.passed : null;
  const byKind = collab?.byKind && typeof collab.byKind === 'object' ? collab.byKind : {};
  const byStatus = collab?.byStatus && typeof collab.byStatus === 'object' ? collab.byStatus : {};

  return {
    name: envConfig.name,
    url: envConfig.url,
    ok: Boolean(healthRes.ok && health?.ok === true),
    status: healthRes.status,
    latencyMs: healthRes.latencyMs,
    gitSha: typeof health?.gitSha === 'string' && health.gitSha.length > 0 ? health.gitSha : null,
    environment: typeof health?.environment === 'string' ? health.environment : envConfig.name,
    aiProvider: typeof health?.aiProvider === 'string' ? health.aiProvider : null,
    googleOAuthEnabled:
      typeof health?.googleOAuthEnabled === 'boolean' ? health.googleOAuthEnabled : null,
    demoLoginEnabled:
      typeof health?.demoLoginEnabled === 'boolean' ? health.demoLoginEnabled : null,
    itemsCount: itemsList ? itemsList.length : null,
    openLab: {
      ok: Boolean(nodeRes.ok && collabRes.ok && gatePassed !== false),
      protocolVersion: typeof node?.protocolVersion === 'string' ? node.protocolVersion : null,
      nodeId: typeof node?.nodeId === 'string' ? node.nodeId : null,
      nodeMode: typeof node?.mode === 'string' ? node.mode : null,
      goldenFixtureCount:
        typeof collab?.goldenFixtureCount === 'number' ? collab.goldenFixtureCount : null,
      gatePassed,
      bestStrategy: bestStrategyRaw
        ? {
            strategyId: bestStrategyRaw.strategyId,
            passedFixtures: bestStrategyRaw.passedFixtures,
            totalFixtures: bestStrategyRaw.totalFixtures,
            ndcgAt10: bestStrategyRaw.ndcgAt10,
            cyclePrecision: bestStrategyRaw.cyclePrecision,
            dealbreakerFalsePositiveRate: bestStrategyRaw.dealbreakerFalsePositiveRate,
          }
        : null,
      totalEntries: typeof collab?.totalEntries === 'number' ? collab.totalEntries : null,
      openEntries: typeof byStatus?.open === 'number' ? byStatus.open : null,
      testCaseCount: typeof byKind?.test === 'number' ? byKind.test : null,
      activePeerCount:
        typeof collab?.activePeerCount === 'number' ? collab.activePeerCount : null,
      error: nodeRes.error ?? collabRes.error ?? null,
    },
    error: healthRes.error ?? itemsRes.error ?? null,
  };
}

async function runCmd(cmd, args, timeoutMs = 10000) {
  const { stdout } = await execFileAsync(cmd, args, {
    timeout: timeoutMs,
    maxBuffer: 1024 * 1024,
    windowsHide: true,
  });
  return stdout;
}

async function resolveGhExecutable() {
  const candidates = ['gh'];
  if (process.platform === 'win32' && process.env.LOCALAPPDATA) {
    const winDefault = path.join(process.env.LOCALAPPDATA, 'Programs', 'gh', 'bin', 'gh.exe');
    if (existsSync(winDefault)) {
      candidates.push(winDefault);
    }
  }

  for (const candidate of candidates) {
    try {
      await runCmd(candidate, ['--version'], 4000);
      return candidate;
    } catch {
      // Try next candidate
    }
  }
  return null;
}

function parseBranches(raw) {
  return raw
    .split(/\r?\n/)
    .map((line) => line.trimEnd())
    .filter(Boolean)
    .map((line) => {
      const current = line.startsWith('*');
      const worktreeCheckedOut = line.startsWith('+');
      const rest = line.slice(2).trim();
      const match = rest.match(/^(\S+)\s+([0-9a-f]+|->\s+\S+)\s*(.*)$/);
      if (!match) {
        return { current, worktreeCheckedOut, name: rest, sha: null, details: '' };
      }
      return {
        current,
        worktreeCheckedOut,
        name: match[1],
        sha: match[2],
        details: match[3].trim(),
      };
    });
}

function parseWorktrees(raw) {
  const blocks = raw.trim().split(/\r?\n\r?\n/);
  const worktrees = [];
  for (const block of blocks) {
    if (!block.trim()) continue;
    const entry = { path: '', head: null, branch: null, detached: false, bare: false };
    for (const line of block.split(/\r?\n/)) {
      if (line.startsWith('worktree ')) {
        entry.path = line.slice('worktree '.length).trim();
      } else if (line.startsWith('HEAD ')) {
        entry.head = line.slice('HEAD '.length).trim();
      } else if (line.startsWith('branch ')) {
        entry.branch = line.slice('branch '.length).replace(/^refs\/heads\//, '').trim();
      } else if (line === 'detached') {
        entry.detached = true;
      } else if (line === 'bare') {
        entry.bare = true;
      }
    }
    if (entry.path) worktrees.push(entry);
  }
  return worktrees;
}

function parseUncommittedFiles(raw) {
  return raw
    .split(/\r?\n/)
    .filter((line) => line.trim().length > 0)
    .map((line) => {
      const status = line.slice(0, 2).trim() || '?';
      const filePath = line.slice(3).trim();
      return { status, path: filePath };
    });
}

async function tryGitShortSha(ref) {
  try {
    const out = await runCmd('git', ['rev-parse', '--short', ref]);
    const sha = out.trim();
    return sha.length > 0 ? sha : null;
  } catch {
    return null;
  }
}

async function enrichWorktree(wt, currentCwdResolved) {
  const wtResolved = path.resolve(wt.path);
  const isCurrent =
    process.platform === 'win32'
      ? wtResolved.toLowerCase() === currentCwdResolved.toLowerCase()
      : wtResolved === currentCwdResolved;

  if (wt.bare || !existsSync(wt.path)) {
    return {
      ...wt,
      isCurrent,
      uncommittedCount: 0,
      uncommittedFiles: [],
      aheadOfMain: null,
      behindMain: null,
      statusError: wt.bare ? null : 'Path not found',
    };
  }

  const [statusRes, revRes] = await Promise.all([
    runCmd('git', ['-C', wt.path, 'status', '--porcelain'])
      .then((out) => ({ ok: true, files: parseUncommittedFiles(out), error: null }))
      .catch((err) => ({
        ok: false,
        files: [],
        error: err instanceof Error ? err.message : String(err),
      })),
    runCmd('git', ['-C', wt.path, 'rev-list', '--left-right', '--count', 'origin/main...HEAD'])
      .then((out) => {
        const parts = out.trim().split(/\s+/);
        const behind = Number(parts[0]);
        const ahead = Number(parts[1]);
        return Number.isFinite(behind) && Number.isFinite(ahead) ? { behind, ahead } : null;
      })
      .catch(() => null),
  ]);

  return {
    ...wt,
    isCurrent,
    uncommittedCount: statusRes.files.length,
    uncommittedFiles: statusRes.files,
    aheadOfMain: revRes?.ahead ?? null,
    behindMain: revRes?.behind ?? null,
    statusError: statusRes.error,
  };
}

async function fetchLocalGitInfo() {
  try {
    const [headBranchRaw, statusRaw, branchesRaw, worktreesRaw, originMainSha, localMainSha] =
      await Promise.all([
        runCmd('git', ['rev-parse', '--abbrev-ref', 'HEAD']),
        runCmd('git', ['status', '--porcelain']),
        runCmd('git', ['branch', '-vv']),
        runCmd('git', ['worktree', 'list', '--porcelain']),
        tryGitShortSha('origin/main'),
        tryGitShortSha('main'),
      ]);

    let currentBranch = headBranchRaw.trim();
    if (currentBranch === 'HEAD') {
      currentBranch = `(detached ${(await runCmd('git', ['rev-parse', '--short', 'HEAD'])).trim()})`;
    }

    const cwdResolved = path.resolve(process.cwd());
    const uncommittedFiles = parseUncommittedFiles(statusRaw);
    const parsedWorktrees = parseWorktrees(worktreesRaw);
    const worktrees = await Promise.all(
      parsedWorktrees.map((wt) => enrichWorktree(wt, cwdResolved))
    );

    const allUncommittedFiles =
      worktrees.length > 0
        ? worktrees.flatMap((wt) => {
            const label = wt.branch ?? (wt.detached ? 'detached' : 'unknown');
            return wt.uncommittedFiles.map((f) => ({
              worktree: label,
              worktreePath: wt.path,
              status: f.status,
              path: f.path,
            }));
          })
        : uncommittedFiles.map((f) => ({
            worktree: currentBranch,
            worktreePath: cwdResolved,
            status: f.status,
            path: f.path,
          }));

    const totalUncommittedCount =
      worktrees.length > 0
        ? worktrees.reduce((sum, wt) => sum + wt.uncommittedCount, 0)
        : uncommittedFiles.length;

    const unpushedWorktreesCount = worktrees.filter(
      (wt) => typeof wt.aheadOfMain === 'number' && wt.aheadOfMain > 0
    ).length;

    return {
      available: true,
      currentBranch,
      uncommittedCount: uncommittedFiles.length,
      uncommittedFiles,
      totalUncommittedCount,
      allUncommittedFiles,
      unpushedWorktreesCount,
      originMainSha,
      localMainSha,
      branches: parseBranches(branchesRaw),
      worktrees,
      error: null,
    };
  } catch (err) {
    return {
      available: false,
      currentBranch: null,
      uncommittedCount: null,
      uncommittedFiles: [],
      totalUncommittedCount: 0,
      allUncommittedFiles: [],
      unpushedWorktreesCount: 0,
      originMainSha: null,
      localMainSha: null,
      branches: [],
      worktrees: [],
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

async function fetchGitHubInfo() {
  const ghPath = await resolveGhExecutable();
  if (!ghPath) {
    return {
      available: false,
      ghPath: null,
      prs: [],
      runs: [],
      error: 'gh CLI not found on PATH or in %LOCALAPPDATA%\\Programs\\gh\\bin\\gh.exe',
    };
  }

  const [prsResult, runsResult] = await Promise.allSettled([
    runCmd(
      ghPath,
      [
        'pr',
        'list',
        '--repo',
        REPO,
        '--state',
        'all',
        '--limit',
        '6',
        '--json',
        'number,title,headRefName,state,url,autoMergeRequest',
      ],
      12000
    ),
    runCmd(
      ghPath,
      [
        'run',
        'list',
        '--repo',
        REPO,
        '--limit',
        '6',
        '--json',
        'databaseId,displayTitle,headBranch,event,status,conclusion,url,createdAt',
      ],
      12000
    ),
  ]);

  const prs =
    prsResult.status === 'fulfilled' ? JSON.parse(prsResult.value || '[]') : [];
  const runs =
    runsResult.status === 'fulfilled' ? JSON.parse(runsResult.value || '[]') : [];

  const errors = [];
  if (prsResult.status === 'rejected') {
    errors.push(`PRs: ${prsResult.reason instanceof Error ? prsResult.reason.message : String(prsResult.reason)}`);
  }
  if (runsResult.status === 'rejected') {
    errors.push(`Runs: ${runsResult.reason instanceof Error ? runsResult.reason.message : String(runsResult.reason)}`);
  }

  return {
    available: true,
    ghPath,
    prs,
    runs,
    error: errors.length > 0 ? errors.join('; ') : null,
  };
}

function shortSha(sha) {
  return sha ? sha.slice(0, 7) : 'null';
}

function formatBool(val) {
  if (val === true) return 'yes';
  if (val === false) return 'no';
  return '?';
}

function truncate(str, maxLen) {
  if (!str) return '';
  return str.length > maxLen ? `${str.slice(0, maxLen - 1)}…` : str;
}

function renderDashboard(report) {
  const lines = [];
  lines.push(`BarterVerse v2 Pipeline Status (${report.generatedAt})`);
  lines.push('='.repeat(78));

  lines.push('');
  lines.push('LIVE ENVIRONMENTS');
  for (const env of report.environments) {
    const statusLabel = env.ok ? 'UP' : `DOWN (${env.error ?? `HTTP ${env.status ?? '?'}`})`;
    const itemsLabel = env.itemsCount === null ? '?' : String(env.itemsCount);
    lines.push(
      `  [${env.name.padEnd(10)}] ${statusLabel} | sha=${shortSha(env.gitSha)} | ${env.latencyMs}ms | ${env.url}`
    );
    lines.push(
      `               ai=${env.aiProvider ?? '?'} | oauth=${formatBool(env.googleOAuthEnabled)} | demo=${formatBool(env.demoLoginEnabled)} | items=${itemsLabel}`
    );
    const lab = env.openLab;
    if (lab) {
      const gateStr = lab.gatePassed === true ? 'PASS' : lab.gatePassed === false ? 'FAIL' : '?';
      const ndcgStr =
        typeof lab.bestStrategy?.ndcgAt10 === 'number' ? lab.bestStrategy.ndcgAt10.toFixed(2) : '?';
      lines.push(
        `               lab=${gateStr} | fixtures=${lab.goldenFixtureCount ?? '?'} | ndcg=${ndcgStr} | entries=${lab.totalEntries ?? '?'}(tests=${lab.testCaseCount ?? '?'}) | peers=${lab.activePeerCount ?? '?'} | proto=${lab.protocolVersion ?? '?'}`
      );
    }
  }

  lines.push('');
  lines.push('LOCAL BRANCHES & WORKTREES');
  if (!report.git.available) {
    lines.push(`  git unavailable: ${report.git.error}`);
  } else {
    lines.push(
      `  Current: ${report.git.currentBranch} (here: ${report.git.uncommittedCount} uncommitted | all worktrees: ${report.git.totalUncommittedCount} uncommitted, ${report.git.unpushedWorktreesCount} ahead of origin/main)`
    );
    for (const b of report.git.branches) {
      const marker = b.current ? '*' : b.worktreeCheckedOut ? '+' : ' ';
      lines.push(`  ${marker} ${b.name} (${b.sha ?? '-'}) ${truncate(b.details, 64)}`);
    }
    if (report.git.worktrees.length > 0) {
      lines.push('  Worktrees:');
      for (const wt of report.git.worktrees) {
        const refLabel = wt.branch ?? (wt.detached ? 'detached' : 'unknown');
        const dirtyLabel = wt.statusError
          ? `err: ${wt.statusError}`
          : wt.uncommittedCount > 0
            ? `${wt.uncommittedCount} dirty`
            : 'clean';
        let syncLabel = 'origin/main ?';
        if (typeof wt.aheadOfMain === 'number' && typeof wt.behindMain === 'number') {
          if (wt.aheadOfMain === 0 && wt.behindMain === 0) {
            syncLabel = 'synced';
          } else {
            const parts = [];
            if (wt.aheadOfMain > 0) parts.push(`+${wt.aheadOfMain} ahead`);
            if (wt.behindMain > 0) parts.push(`-${wt.behindMain} behind`);
            syncLabel = parts.join('/');
          }
        }
        lines.push(`    - [${refLabel}] ${shortSha(wt.head)} | ${dirtyLabel} | ${syncLabel} | ${wt.path}`);
      }
    }
    if (report.git.allUncommittedFiles.length > 0) {
      lines.push('  Uncommitted files (all worktrees):');
      for (const f of report.git.allUncommittedFiles.slice(0, 30)) {
        lines.push(`    [${f.worktree}] ${f.status.padEnd(2)} ${f.path}`);
      }
      if (report.git.allUncommittedFiles.length > 30) {
        lines.push(`    ... and ${report.git.allUncommittedFiles.length - 30} more`);
      }
    }
  }

  lines.push('');
  lines.push(`PULL REQUESTS (${REPO})`);
  if (!report.github.available) {
    lines.push(`  ${report.github.error}`);
  } else if (report.github.prs.length === 0) {
    lines.push(report.github.error ? `  Unavailable: ${report.github.error}` : '  No pull requests found.');
  } else {
    for (const pr of report.github.prs) {
      const autoLabel = pr.autoMergeRequest ? ' [auto-merge]' : '';
      lines.push(
        `  #${String(pr.number).padEnd(4)} ${String(pr.state).padEnd(6)} ${pr.headRefName} -> ${truncate(pr.title, 44)}${autoLabel}`
      );
    }
  }

  lines.push('');
  lines.push(`RECENT CI/CD RUNS (${REPO})`);
  if (!report.github.available) {
    lines.push(`  ${report.github.error}`);
  } else if (report.github.runs.length === 0) {
    lines.push(report.github.error ? `  Unavailable: ${report.github.error}` : '  No workflow runs found.');
  } else {
    for (const run of report.github.runs) {
      const outcome = run.conclusion || run.status || 'unknown';
      const ts = typeof run.createdAt === 'string' ? run.createdAt.slice(0, 19).replace('T', ' ') : '';
      lines.push(
        `  ${String(run.databaseId).padEnd(11)} ${outcome.padEnd(11)} [${run.event}/${run.headBranch}] ${truncate(run.displayTitle, 38)} (${ts})`
      );
    }
  }

  lines.push('');
  return lines.join('\n');
}

export async function collectPipeStatus() {
  const [environments, git, github] = await Promise.all([
    Promise.all(ENVIRONMENTS.map(fetchEnvironmentStatus)),
    fetchLocalGitInfo(),
    fetchGitHubInfo(),
  ]);

  return {
    generatedAt: new Date().toISOString(),
    repo: REPO,
    environments,
    git,
    github,
  };
}

function isMainModule() {
  if (!process.argv[1]) return false;
  return pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url;
}

async function main() {
  const report = await collectPipeStatus();

  if (jsonMode) {
    console.log(JSON.stringify(report, null, 2));
    return;
  }

  console.log(renderDashboard(report));
}

if (isMainModule()) {
  main().catch((err) => {
    console.error('[pipe:status] Error:', err instanceof Error ? err.message : err);
    process.exit(1);
  });
}
