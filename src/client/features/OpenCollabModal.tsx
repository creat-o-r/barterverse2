import { useEffect, useId, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Check,
  Copy,
  Download,
  ExternalLink,
  FlaskConical,
  GitBranch,
  Globe,
  Network,
  Plus,
  RefreshCw,
  ThumbsUp,
  Trash2,
} from 'lucide-react';
import {
  COLLAB_ENTRY_STATUSES,
  OPEN_SOURCE_REPO_URL,
  PRODUCTION_DEPLOY_URL,
  STAGING_DEPLOY_URL,
  TEST_CASE_OUTCOMES,
  type CollabEntryStatus,
  type PeerStatus,
  type TestCaseOutcome,
} from '../../core/network/protocol';
import { ModalDialog } from '../components/ModalDialog';
import { api, type CollabEntryDTO, type UserProfileDTO } from '../lib/api';

export type CollabTab = 'design' | 'test' | 'network';

export interface TestCaseDraft {
  queryTitle: string;
  candidateTitle: string;
  expectedOutcome?: TestCaseOutcome;
  strategyId?: string;
  observedScore?: number;
  notes?: string;
}

interface OpenCollabModalProps {
  open: boolean;
  activeTab: CollabTab;
  onSelectTab: (tab: CollabTab) => void;
  onClose: () => void;
  user: UserProfileDTO | null;
  qaMode: boolean;
  onToggleQaMode: (enabled: boolean) => void;
  prefillTestCase?: TestCaseDraft | null;
  onClearPrefill?: () => void;
  onRequireAuth: () => void;
  onNotify: (tone: 'success' | 'error' | 'info', title: string, detail?: string) => void;
}

const TABS: Array<{ id: CollabTab; label: string; Icon: typeof GitBranch }> = [
  { id: 'design', label: 'Design & Dev', Icon: GitBranch },
  { id: 'test', label: 'Test Lab', Icon: FlaskConical },
  { id: 'network', label: 'Network', Icon: Network },
];

const STATUS_BADGE_STYLES: Record<CollabEntryStatus, { bg: string; fg: string }> = {
  open: { bg: 'var(--bg-subtle)', fg: 'var(--text-secondary)' },
  exploring: { bg: 'var(--accent-indigo-soft)', fg: 'var(--accent-indigo)' },
  shipped: { bg: 'var(--accent-emerald-soft)', fg: 'var(--accent-emerald)' },
};

export function OpenCollabModal({
  open,
  activeTab,
  onSelectTab,
  onClose,
  user,
  qaMode,
  onToggleQaMode,
  prefillTestCase,
  onClearPrefill,
  onRequireAuth,
  onNotify,
}: OpenCollabModalProps) {
  const qc = useQueryClient();
  const baseId = useId();
  const tabRefs = useRef<Record<CollabTab, HTMLButtonElement | null>>({
    design: null,
    test: null,
    network: null,
  });
  const panelRefs = useRef<Record<CollabTab, HTMLDivElement | null>>({
    design: null,
    test: null,
    network: null,
  });

  // Design & Dev state
  const [kindFilter, setKindFilter] = useState<'all' | 'design' | 'dev' | 'network'>('all');
  const [showProposeForm, setShowProposeForm] = useState(false);
  const [ideaKind, setIdeaKind] = useState<'design' | 'dev' | 'network'>('design');
  const [ideaTitle, setIdeaTitle] = useState('');
  const [ideaSummary, setIdeaSummary] = useState('');
  const [ideaUrl, setIdeaUrl] = useState('');
  const [submittingIdea, setSubmittingIdea] = useState(false);

  // Test Lab state
  const [testQueryTitle, setTestQueryTitle] = useState('');
  const [testCandidateTitle, setTestCandidateTitle] = useState('');
  const [testOutcome, setTestOutcome] = useState<TestCaseOutcome>('should_match');
  const [testNotes, setTestNotes] = useState('');
  const [submittingTest, setSubmittingTest] = useState(false);
  const [copiedTestJson, setCopiedTestJson] = useState(false);
  const [runningBenchmark, setRunningBenchmark] = useState(false);

  // Network state
  const [peerOrigin, setPeerOrigin] = useState('');
  const [peerName, setPeerName] = useState('');
  const [peerRegion, setPeerRegion] = useState('');
  const [submittingPeer, setSubmittingPeer] = useState(false);

  useEffect(() => {
    if (!prefillTestCase) return;
    setTestQueryTitle(prefillTestCase.queryTitle);
    setTestCandidateTitle(prefillTestCase.candidateTitle);
    setTestOutcome(prefillTestCase.expectedOutcome ?? 'should_match');
    setTestNotes(prefillTestCase.notes ?? '');
    onClearPrefill?.();
  }, [prefillTestCase, onClearPrefill]);

  // Sync tab selection when find-in-page reveals a hidden=until-found panel
  useEffect(() => {
    const cleanups: Array<() => void> = [];
    for (const tab of TABS) {
      const el = panelRefs.current[tab.id];
      if (!el) continue;
      const handleBeforeMatch = () => onSelectTab(tab.id);
      el.addEventListener('beforematch', handleBeforeMatch);
      cleanups.push(() => el.removeEventListener('beforematch', handleBeforeMatch));
    }
    return () => {
      for (const fn of cleanups) fn();
    };
  }, [open, onSelectTab]);

  const summaryQuery = useQuery({
    queryKey: ['collab-summary'],
    queryFn: () => api.getCollabSummary(false),
    enabled: open,
  });

  const entriesQuery = useQuery({
    queryKey: ['collab-entries'],
    queryFn: () => api.listCollabEntries(),
    enabled: open,
  });

  const manifestQuery = useQuery({
    queryKey: ['node-manifest'],
    queryFn: () => api.getNodeManifest(),
    enabled: open && activeTab === 'network',
  });

  const peersQuery = useQuery({
    queryKey: ['network-peers'],
    queryFn: () => api.listNetworkPeers(),
    enabled: open && activeTab === 'network',
  });

  function handleTabKeyDown(e: React.KeyboardEvent, idx: number) {
    let nextIdx: number | null = null;
    if (e.key === 'ArrowRight') nextIdx = (idx + 1) % TABS.length;
    else if (e.key === 'ArrowLeft') nextIdx = (idx - 1 + TABS.length) % TABS.length;
    else if (e.key === 'Home') nextIdx = 0;
    else if (e.key === 'End') nextIdx = TABS.length - 1;

    if (nextIdx === null) return;
    e.preventDefault();
    const targetTab = TABS[nextIdx]!;
    onSelectTab(targetTab.id);
    tabRefs.current[targetTab.id]?.focus();
  }

  async function refreshCollab() {
    await qc.invalidateQueries({ queryKey: ['collab-entries'] });
    await qc.invalidateQueries({ queryKey: ['collab-summary'] });
  }

  async function handleSubmitIdea(e: React.FormEvent) {
    e.preventDefault();
    if (!user) {
      onRequireAuth();
      return;
    }
    setSubmittingIdea(true);
    try {
      await api.createCollabEntry({
        kind: ideaKind,
        title: ideaTitle.trim(),
        summary: ideaSummary.trim(),
        externalUrl: ideaUrl.trim() || null,
      });
      setIdeaTitle('');
      setIdeaSummary('');
      setIdeaUrl('');
      setShowProposeForm(false);
      await refreshCollab();
      onNotify('success', 'Proposal shared');
    } catch (err) {
      onNotify('error', 'Could not share proposal', err instanceof Error ? err.message : undefined);
    } finally {
      setSubmittingIdea(false);
    }
  }

  async function handleSubmitTestCase(e: React.FormEvent) {
    e.preventDefault();
    if (!user) {
      onRequireAuth();
      return;
    }
    setSubmittingTest(true);
    try {
      const title = `${testQueryTitle.trim()} ↔ ${testCandidateTitle.trim()}`.slice(0, 140);
      const summary =
        testNotes.trim() ||
        `Expected ${testOutcome.replace('_', ' ')} between "${testQueryTitle.trim()}" and "${testCandidateTitle.trim()}".`;
      await api.createCollabEntry({
        kind: 'test',
        title,
        summary,
        payloadJson: {
          queryTitle: testQueryTitle.trim(),
          candidateTitle: testCandidateTitle.trim(),
          expectedOutcome: testOutcome,
        },
      });
      setTestQueryTitle('');
      setTestCandidateTitle('');
      setTestNotes('');
      await refreshCollab();
      onNotify('success', 'Test case suggested');
    } catch (err) {
      onNotify('error', 'Could not add test case', err instanceof Error ? err.message : undefined);
    } finally {
      setSubmittingTest(false);
    }
  }

  async function handleCopyTestJson() {
    const fixtureStub = {
      name: `${testQueryTitle.trim() || 'Query'} vs ${testCandidateTitle.trim() || 'Candidate'}`,
      category: 'community_suggested',
      expectedOutcome: testOutcome,
      queryTitle: testQueryTitle.trim(),
      candidateTitle: testCandidateTitle.trim(),
      notes: testNotes.trim(),
    };
    try {
      await navigator.clipboard.writeText(JSON.stringify(fixtureStub, null, 2));
      setCopiedTestJson(true);
      setTimeout(() => setCopiedTestJson(false), 1800);
    } catch {
      onNotify('info', 'Copy unavailable in this browser context');
    }
  }

  async function handleRunQuickCheck() {
    setRunningBenchmark(true);
    try {
      const summary = await api.getCollabSummary(true);
      qc.setQueryData(['collab-summary'], summary);
      onNotify('success', 'Golden Benchmark check complete');
    } catch (err) {
      onNotify('error', 'Benchmark check failed', err instanceof Error ? err.message : undefined);
    } finally {
      setRunningBenchmark(false);
    }
  }

  async function handleVote(entry: CollabEntryDTO) {
    if (!user) {
      onRequireAuth();
      return;
    }
    try {
      await api.toggleCollabVote(entry.id);
      await refreshCollab();
    } catch (err) {
      onNotify('error', 'Vote failed', err instanceof Error ? err.message : undefined);
    }
  }

  async function handleStatusChange(entryId: string, status: CollabEntryStatus) {
    try {
      await api.updateCollabEntry(entryId, { status });
      await refreshCollab();
      onNotify('success', `Marked ${status}`);
    } catch (err) {
      onNotify('error', 'Status update failed', err instanceof Error ? err.message : undefined);
    }
  }

  async function handleProposePeer(e: React.FormEvent) {
    e.preventDefault();
    if (!user) {
      onRequireAuth();
      return;
    }
    setSubmittingPeer(true);
    try {
      const res = await api.proposeNetworkPeer({
        origin: peerOrigin.trim(),
        name: peerName.trim() || undefined,
        region: peerRegion.trim() || undefined,
      });
      setPeerOrigin('');
      setPeerName('');
      setPeerRegion('');
      await qc.invalidateQueries({ queryKey: ['network-peers'] });
      await qc.invalidateQueries({ queryKey: ['node-manifest'] });
      onNotify(
        'success',
        'Peer node recorded',
        res.reachable ? 'Manifest reachable' : 'Saved as proposed (manifest unreachable)'
      );
    } catch (err) {
      onNotify('error', 'Peer proposal rejected', err instanceof Error ? err.message : undefined);
    } finally {
      setSubmittingPeer(false);
    }
  }

  async function handlePeerStatus(peerId: string, status: PeerStatus) {
    try {
      await api.updateNetworkPeer(peerId, { status });
      await qc.invalidateQueries({ queryKey: ['network-peers'] });
      await qc.invalidateQueries({ queryKey: ['node-manifest'] });
    } catch (err) {
      onNotify('error', 'Peer update failed', err instanceof Error ? err.message : undefined);
    }
  }

  async function handleDeletePeer(peerId: string) {
    try {
      await api.deleteNetworkPeer(peerId);
      await qc.invalidateQueries({ queryKey: ['network-peers'] });
      await qc.invalidateQueries({ queryKey: ['node-manifest'] });
    } catch (err) {
      onNotify('error', 'Peer delete failed', err instanceof Error ? err.message : undefined);
    }
  }

  const allEntries = entriesQuery.data?.entries ?? [];
  const designDevEntries = allEntries.filter(
    (e) =>
      e.kind !== 'test' && (kindFilter === 'all' ? true : e.kind === kindFilter)
  );
  const testEntries = allEntries.filter((e) => e.kind === 'test');
  const summary = summaryQuery.data;
  const bestStrategy =
    summary?.latestGoldenReport?.strategies?.find((s) => s.strategyId === 'det_hybrid_rrf@v1') ??
    summary?.latestGoldenReport?.strategies?.[0];
  const gate = summary?.gateEvaluation ?? null;
  const cicd = summary?.cicd;
  const workflowUrl = cicd?.workflowUrl ?? `${OPEN_SOURCE_REPO_URL}/actions/workflows/ci.yml`;
  const pullsUrl = cicd?.pullsUrl ?? `${OPEN_SOURCE_REPO_URL}/pulls`;
  const stagingUrl = cicd?.stagingUrl ?? STAGING_DEPLOY_URL;
  const productionUrl = cicd?.productionUrl ?? PRODUCTION_DEPLOY_URL;
  const isOnStaging = cicd?.environment === 'staging';
  const shortReleaseSha = cicd?.gitSha ? cicd.gitSha.slice(0, 7) : 'local';
  const cicdStages = cicd?.stages ?? [
    { id: 'fast-gate', label: 'Fast Gate + Lab' },
    { id: 'postgres-e2e', label: 'Postgres E2E' },
    { id: 'verify-deploy-targets', label: 'Docker + CF' },
    { id: 'deploy-staging', label: 'Staging Smoke' },
    { id: 'deploy-production', label: 'Prod Smoke' },
  ];
  const manifest = manifestQuery.data;
  const peers = peersQuery.data?.peers ?? [];

  const githubDraftUrl = `${OPEN_SOURCE_REPO_URL}/issues/new?title=${encodeURIComponent(
    ideaTitle.trim() || '[RFC] '
  )}&body=${encodeURIComponent(ideaSummary.trim() || 'Concise summary & motivation:')}`;

  const testCaseStubJson = JSON.stringify(
    {
      name: `${testQueryTitle.trim() || 'Query'} vs ${testCandidateTitle.trim() || 'Candidate'}`,
      category: 'community_suggested',
      expectedOutcome: testOutcome,
      queryTitle: testQueryTitle.trim(),
      candidateTitle: testCandidateTitle.trim(),
      notes: testNotes.trim(),
    },
    null,
    2
  );
  const testIssueDraftUrl = `${OPEN_SOURCE_REPO_URL}/issues/new?title=${encodeURIComponent(
    `[Golden Test] ${testQueryTitle.trim() || 'Query'} ↔ ${testCandidateTitle.trim() || 'Candidate'}`
  )}&body=${encodeURIComponent(
    `Suggested Golden Benchmark fixture for CI (\`tests/golden/fixtures.ts\`):\n\n\`\`\`json\n${testCaseStubJson}\n\`\`\`\n`
  )}`;

  return (
    <ModalDialog
      open={open}
      onClose={onClose}
      size="lg"
      title="Open Lab & Network"
      subtitle="Optional collaborative design, testing, dev & decentralized node tools"
    >
      <div>
        <div
          role="tablist"
          aria-label="Open collaboration sections"
          className="bv-collab-tablist"
        >
          {TABS.map((tab, idx) => {
            const selected = activeTab === tab.id;
            const Icon = tab.Icon;
            return (
              <button
                key={tab.id}
                ref={(el) => {
                  tabRefs.current[tab.id] = el;
                }}
                id={`${baseId}-tab-${tab.id}`}
                type="button"
                role="tab"
                aria-selected={selected}
                tabIndex={selected ? 0 : -1}
                onClick={() => onSelectTab(tab.id)}
                onKeyDown={(e) => handleTabKeyDown(e, idx)}
                className="bv-collab-tab"
              >
                <Icon className="h-3.5 w-3.5" />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>

        {/* Live Staging Sandbox & CI/CD Release Banner */}
        <div
          data-testid="open-lab-cicd-strip"
          className="mt-3 rounded-xl border border-[var(--brand-primary)]/35 bg-[var(--brand-soft)]/25 overflow-hidden text-[11px]"
        >
          <div className="px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2.5">
            <div className="flex items-start gap-2.5 min-w-0">
              <FlaskConical
                className="h-4 w-4 text-[var(--brand-primary)] shrink-0 mt-0.5"
                aria-hidden="true"
              />
              <div className="min-w-0 space-y-0.5">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-xs font-bold text-[var(--text-primary)]">
                    Staging Sandbox
                  </span>
                  {isOnStaging ? (
                    <span
                      className="rounded-full px-1.5 py-0.5 text-[10px] font-bold"
                      style={{
                        background: 'var(--accent-emerald-soft)',
                        color: 'var(--accent-emerald)',
                      }}
                    >
                      Current
                    </span>
                  ) : null}
                </div>
                <p className="text-[11px] text-[var(--text-secondary)]">
                  Test pre-release builds &amp; demo trader accounts on live staging.
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <a
                href={stagingUrl}
                target="_blank"
                rel="noreferrer"
                data-testid="open-lab-staging-link"
                className="bv-btn bv-btn-primary text-xs py-1.5 px-3 shrink-0"
              >
                <span>Open Staging</span>
                <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
              </a>
              {isOnStaging ? (
                <a
                  href={productionUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="bv-btn bv-btn-secondary text-xs py-1.5 px-2.5 shrink-0"
                >
                  <span>Open Production</span>
                  <ExternalLink className="h-3 w-3" aria-hidden="true" />
                </a>
              ) : null}
            </div>
          </div>

          <div className="border-t border-[var(--border-default)]/70 bg-[var(--bg-subtle)]/60 px-3.5 py-1.5 flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5 min-w-0">
              <span className="rounded-full bg-[var(--bg-surface)] border border-[var(--border-default)] px-2 py-0.5 font-mono font-semibold text-[10px] text-[var(--text-secondary)]">
                {cicd?.environment ?? 'local'}
              </span>
              {cicd?.commitUrl ? (
                <a
                  href={cicd.commitUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="font-mono text-[10px] text-[var(--brand-primary)] hover:underline"
                  title={cicd.gitSha ?? undefined}
                >
                  sha {shortReleaseSha}
                </a>
              ) : (
                <span className="font-mono text-[10px] text-[var(--text-muted)]">
                  sha {shortReleaseSha}
                </span>
              )}
              <span
                data-testid="open-lab-gate-status"
                className="rounded-full px-2 py-0.5 text-[10px] font-bold"
                style={
                  gate
                    ? gate.passed
                      ? { background: 'var(--accent-emerald-soft)', color: 'var(--accent-emerald)' }
                      : { background: 'rgba(225, 29, 72, 0.12)', color: 'var(--accent-rose)' }
                    : { background: 'var(--bg-surface)', color: 'var(--text-secondary)' }
                }
              >
                {gate ? `CI Gate: ${gate.passed ? 'PASS' : 'FAIL'}` : 'CI Gate: Ready'}
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <a
                href={workflowUrl}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 font-semibold text-[var(--brand-primary)] hover:underline"
              >
                <span>CI Workflow</span>
                <ExternalLink className="h-3 w-3" />
              </a>
              <a
                href={pullsUrl}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:underline"
              >
                <span>PRs</span>
              </a>
            </div>
          </div>
        </div>

        {/* Panel 1: Design & Dev */}
        <div
          ref={(el) => {
            panelRefs.current.design = el;
          }}
          role="tabpanel"
          aria-labelledby={`${baseId}-tab-design`}
          hidden={activeTab === 'design' ? undefined : ('until-found' as unknown as boolean)}
          tabIndex={activeTab === 'design' ? 0 : undefined}
        >
          <div className="pt-4 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1.5">
                {(['all', 'design', 'dev', 'network'] as const).map((k) => (
                  <button
                    key={k}
                    type="button"
                    onClick={() => setKindFilter(k)}
                    className={`bv-btn text-[11px] px-2.5 py-1 ${
                      kindFilter === k ? 'bv-btn-primary' : 'bv-btn-secondary'
                    }`}
                  >
                    {k === 'all' ? 'All' : k.charAt(0).toUpperCase() + k.slice(1)}
                  </button>
                ))}
              </div>

              <button
                type="button"
                onClick={() => setShowProposeForm((v) => !v)}
                className="bv-btn bv-btn-secondary text-xs py-1.5"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>{showProposeForm ? 'Hide Form' : 'Propose Idea / RFC'}</span>
              </button>
            </div>

            {showProposeForm ? (
              <form
                onSubmit={(e) => void handleSubmitIdea(e)}
                className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-subtle)]/50 p-3.5 space-y-3"
              >
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  <label className="text-xs space-y-1">
                    <span className="font-semibold text-[var(--text-secondary)] block">Area</span>
                    <select
                      value={ideaKind}
                      onChange={(e) => setIdeaKind(e.target.value as 'design' | 'dev' | 'network')}
                      className="bv-select text-xs"
                    >
                      <option value="design">System Design</option>
                      <option value="dev">Development</option>
                      <option value="network">Decentralized Network</option>
                    </select>
                  </label>
                  <label className="text-xs space-y-1 sm:col-span-2">
                    <span className="font-semibold text-[var(--text-secondary)] block">Title</span>
                    <input
                      required
                      minLength={3}
                      maxLength={140}
                      value={ideaTitle}
                      onChange={(e) => setIdeaTitle(e.target.value)}
                      placeholder="Short, specific proposal title"
                      className="bv-input text-xs"
                    />
                  </label>
                </div>

                <label className="text-xs space-y-1 block">
                  <span className="font-semibold text-[var(--text-secondary)] block">
                    Concise Summary
                  </span>
                  <textarea
                    required
                    minLength={8}
                    maxLength={1200}
                    rows={2}
                    value={ideaSummary}
                    onChange={(e) => setIdeaSummary(e.target.value)}
                    placeholder="What problem does it solve and how does it stay simple?"
                    className="bv-textarea text-xs"
                  />
                </label>

                <div className="flex flex-wrap items-center justify-between gap-2">
                  <input
                    type="url"
                    value={ideaUrl}
                    onChange={(e) => setIdeaUrl(e.target.value)}
                    placeholder="Optional PR / issue URL (https://...)"
                    className="bv-input text-xs max-w-xs"
                  />
                  <div className="flex items-center gap-2">
                    <a
                      href={githubDraftUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="bv-btn bv-btn-ghost text-xs py-1.5"
                    >
                      <ExternalLink className="h-3.5 w-3.5" />
                      <span>Draft on GitHub</span>
                    </a>
                    <button
                      type="submit"
                      disabled={submittingIdea}
                      className="bv-btn bv-btn-primary text-xs py-1.5"
                    >
                      {submittingIdea ? 'Sharing…' : 'Share Proposal'}
                    </button>
                  </div>
                </div>
              </form>
            ) : null}

            <div className="space-y-2">
              {designDevEntries.length === 0 ? (
                <p className="text-xs text-[var(--text-muted)] py-4 text-center">
                  No proposals in this filter yet.
                </p>
              ) : (
                designDevEntries.map((entry) => {
                  const badge = STATUS_BADGE_STYLES[entry.status];
                  return (
                    <article
                      key={entry.id}
                      className="rounded-xl border border-[var(--border-default)] p-3 flex items-start justify-between gap-3"
                    >
                      <div className="min-w-0 space-y-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="rounded-full bg-[var(--bg-subtle)] px-2 py-0.5 text-[10px] font-bold uppercase text-[var(--text-secondary)]">
                            {entry.kind}
                          </span>
                          <span
                            className="rounded-full px-2 py-0.5 text-[10px] font-bold"
                            style={{ backgroundColor: badge.bg, color: badge.fg }}
                          >
                            {entry.status}
                          </span>
                          <span className="text-[11px] text-[var(--text-muted)]">
                            by {entry.authorName}
                          </span>
                        </div>
                        <h2 className="text-sm font-bold text-[var(--text-primary)]">{entry.title}</h2>
                        <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
                          {entry.summary}
                        </p>
                        {entry.externalUrl ? (
                          <a
                            href={entry.externalUrl}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1 text-[11px] text-[var(--brand-primary)] hover:underline"
                          >
                            <ExternalLink className="h-3 w-3" />
                            <span>Reference link</span>
                          </a>
                        ) : null}
                      </div>

                      <div className="flex flex-col items-end gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => void handleVote(entry)}
                          className={`bv-btn text-xs px-2.5 py-1 ${
                            entry.votedByMe ? 'bv-btn-primary' : 'bv-btn-secondary'
                          }`}
                          aria-label={`Upvote ${entry.title}`}
                        >
                          <ThumbsUp className="h-3 w-3" />
                          <span>{entry.votesCount}</span>
                        </button>

                        {user?.role === 'admin' ? (
                          <select
                            aria-label={`Status for ${entry.title}`}
                            value={entry.status}
                            onChange={(e) =>
                              void handleStatusChange(entry.id, e.target.value as CollabEntryStatus)
                            }
                            className="bv-select text-[10px] py-0.5 px-1.5 w-24"
                          >
                            {COLLAB_ENTRY_STATUSES.map((s) => (
                              <option key={s} value={s}>
                                {s}
                              </option>
                            ))}
                          </select>
                        ) : null}
                      </div>
                    </article>
                  );
                })
              )}
            </div>

            <div className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-subtle)]/40 p-3 space-y-2.5 text-xs">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div className="space-y-0.5">
                  <p className="font-bold text-[var(--text-primary)]">
                    Open Dev &amp; CI/CD Quickstart (0-Docker)
                  </p>
                  <p className="font-mono text-[11px] text-[var(--text-secondary)]">
                    npm run lab:check · npm run verify · npm run pipe:status
                  </p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <a
                    href={`${OPEN_SOURCE_REPO_URL}/blob/main/SPEC.md`}
                    target="_blank"
                    rel="noreferrer"
                    className="bv-btn bv-btn-secondary text-[11px] py-1 px-2.5"
                  >
                    SPEC.md
                  </a>
                  <a
                    href={`${OPEN_SOURCE_REPO_URL}/blob/main/CONTRIBUTING.md`}
                    target="_blank"
                    rel="noreferrer"
                    className="bv-btn bv-btn-secondary text-[11px] py-1 px-2.5"
                  >
                    CONTRIBUTING
                  </a>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-1.5 text-[10px]">
                {cicdStages.map((stage, i) => (
                  <span key={stage.id} className="inline-flex items-center gap-1.5">
                    <a
                      href={stage.url ?? workflowUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="rounded-full border border-[var(--border-default)] bg-[var(--bg-surface)] px-2 py-0.5 font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                    >
                      {stage.label}
                    </a>
                    {i < cicdStages.length - 1 ? (
                      <span aria-hidden="true" className="text-[var(--text-muted)]">
                        →
                      </span>
                    ) : null}
                  </span>
                ))}
              </div>
            </div>
          </div>
        </div>

        {/* Panel 2: Test Lab */}
        <div
          ref={(el) => {
            panelRefs.current.test = el;
          }}
          role="tabpanel"
          aria-labelledby={`${baseId}-tab-test`}
          hidden={activeTab === 'test' ? undefined : ('until-found' as unknown as boolean)}
          tabIndex={activeTab === 'test' ? 0 : undefined}
        >
          <div className="pt-4 space-y-4">
            {/* Benchmark Snapshot + Optional QA Mode */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <div className="rounded-xl border border-[var(--border-default)] p-3.5 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-1.5">
                      <p className="text-xs font-bold text-[var(--text-primary)]">
                        Golden Benchmark Suite
                      </p>
                      {gate ? (
                        <span
                          className="rounded-full px-1.5 py-0.5 text-[10px] font-bold"
                          style={
                            gate.passed
                              ? {
                                  background: 'var(--accent-emerald-soft)',
                                  color: 'var(--accent-emerald)',
                                }
                              : {
                                  background: 'rgba(225, 29, 72, 0.12)',
                                  color: 'var(--accent-rose)',
                                }
                          }
                        >
                          {gate.passed ? 'PASS' : 'FAIL'}
                        </span>
                      ) : null}
                    </div>
                    <p className="text-[11px] text-[var(--text-muted)]">
                      {summary?.goldenFixtureCount ?? '—'} fixtures
                      {bestStrategy
                        ? ` · ${bestStrategy.passedFixtures}/${bestStrategy.totalFixtures} passed · NDCG ${bestStrategy.ndcgAt10.toFixed(2)}`
                        : ' · deterministic check'}
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={runningBenchmark}
                    onClick={() => void handleRunQuickCheck()}
                    className="bv-btn bv-btn-secondary text-xs py-1 px-2.5"
                  >
                    <RefreshCw className={`h-3.5 w-3.5 ${runningBenchmark ? 'animate-spin' : ''}`} />
                    <span>{runningBenchmark ? 'Running…' : 'Run Check'}</span>
                  </button>
                </div>

                <p className="text-[10px] text-[var(--text-muted)]">
                  Gated in CI via <code className="font-mono">npm run lab:check</code> &amp;
                  verified live on Staging → Production.
                </p>

                {summary?.latestGoldenReport?.strategies?.length ? (
                  <div className="overflow-x-auto rounded-lg border border-[var(--border-default)]">
                    <table className="w-full text-[10px] text-left">
                      <thead className="bg-[var(--bg-subtle)] text-[var(--text-muted)]">
                        <tr>
                          <th className="px-2 py-1 font-semibold">Strategy</th>
                          <th className="px-2 py-1 font-semibold">Passed</th>
                          <th className="px-2 py-1 font-semibold">NDCG@10</th>
                          <th className="px-2 py-1 font-semibold">Cycle</th>
                          <th className="px-2 py-1 font-semibold">FPR</th>
                        </tr>
                      </thead>
                      <tbody>
                        {summary.latestGoldenReport.strategies.map((s) => (
                          <tr key={s.strategyId} className="border-t border-[var(--border-default)]">
                            <td className="px-2 py-1 font-mono text-[var(--text-primary)]">
                              {s.strategyId}
                            </td>
                            <td className="px-2 py-1 font-mono">
                              {s.passedFixtures}/{s.totalFixtures}
                            </td>
                            <td className="px-2 py-1 font-mono">{s.ndcgAt10.toFixed(2)}</td>
                            <td className="px-2 py-1 font-mono">{s.cyclePrecision.toFixed(2)}</td>
                            <td className="px-2 py-1 font-mono">
                              {s.dealbreakerFalsePositiveRate.toFixed(2)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : null}
              </div>

              <div className="rounded-xl border border-[var(--border-default)] p-3.5 flex items-center justify-between gap-3">
                <div>
                  <p className="text-xs font-bold text-[var(--text-primary)]">Optional QA Mode</p>
                  <p className="text-[11px] text-[var(--text-muted)]">
                    Adds subtle strategy tags &amp; &ldquo;Suggest test&rdquo; buttons in Matches.
                  </p>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={qaMode}
                  onClick={() => onToggleQaMode(!qaMode)}
                  className={`bv-btn text-xs px-3 py-1.5 shrink-0 ${
                    qaMode ? 'bv-btn-primary' : 'bv-btn-secondary'
                  }`}
                >
                  {qaMode ? 'QA On' : 'QA Off'}
                </button>
              </div>
            </div>

            {/* Suggest Test Case */}
            <form
              onSubmit={(e) => void handleSubmitTestCase(e)}
              className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-subtle)]/50 p-3.5 space-y-2.5"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-xs font-bold text-[var(--text-primary)]">
                  Suggest Collaborative Test Case
                </h2>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => void handleCopyTestJson()}
                    className="bv-btn bv-btn-ghost text-[11px] py-1 px-2"
                  >
                    {copiedTestJson ? (
                      <Check className="h-3 w-3 text-[var(--accent-emerald)]" />
                    ) : (
                      <Copy className="h-3 w-3" />
                    )}
                    <span>{copiedTestJson ? 'Copied JSON' : 'Copy Golden JSON'}</span>
                  </button>
                  <a
                    href={testIssueDraftUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="bv-btn bv-btn-ghost text-[11px] py-1 px-2"
                  >
                    <ExternalLink className="h-3 w-3" />
                    <span>Draft GitHub Issue</span>
                  </a>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <input
                  required
                  minLength={2}
                  value={testQueryTitle}
                  onChange={(e) => setTestQueryTitle(e.target.value)}
                  placeholder="Query item (e.g. Sony A7 IV)"
                  className="bv-input text-xs"
                />
                <input
                  required
                  minLength={2}
                  value={testCandidateTitle}
                  onChange={(e) => setTestCandidateTitle(e.target.value)}
                  placeholder="Candidate item (e.g. EF 50mm lens)"
                  className="bv-input text-xs"
                />
                <select
                  aria-label="Expected outcome"
                  value={testOutcome}
                  onChange={(e) => setTestOutcome(e.target.value as TestCaseOutcome)}
                  className="bv-select text-xs"
                >
                  {TEST_CASE_OUTCOMES.map((o) => (
                    <option key={o} value={o}>
                      {o.replace('_', ' ')}
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex flex-col sm:flex-row gap-2">
                <input
                  value={testNotes}
                  onChange={(e) => setTestNotes(e.target.value)}
                  placeholder="Why should this pass or fail? (e.g. mount mismatch / fair tier parity)"
                  className="bv-input text-xs flex-1"
                />
                <button
                  type="submit"
                  disabled={submittingTest}
                  className="bv-btn bv-btn-primary text-xs py-1.5 shrink-0"
                >
                  {submittingTest ? 'Saving…' : 'Submit Test Case'}
                </button>
              </div>
            </form>

            {/* Community Test Cases */}
            <div className="space-y-2">
              {testEntries.map((entry) => (
                <article
                  key={entry.id}
                  className="rounded-xl border border-[var(--border-default)] p-3 flex items-start justify-between gap-3"
                >
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="rounded-full bg-[var(--accent-indigo-soft)] px-2 py-0.5 text-[10px] font-bold text-[var(--accent-indigo)]">
                        test
                      </span>
                      {typeof entry.payloadJson?.expectedOutcome === 'string' ? (
                        <span className="rounded-full bg-[var(--bg-subtle)] px-2 py-0.5 text-[10px] font-mono text-[var(--text-secondary)]">
                          {entry.payloadJson.expectedOutcome}
                        </span>
                      ) : null}
                      <span className="text-[11px] text-[var(--text-muted)]">
                        by {entry.authorName}
                      </span>
                    </div>
                    <h3 className="text-xs font-bold text-[var(--text-primary)]">{entry.title}</h3>
                    <p className="text-xs text-[var(--text-secondary)]">{entry.summary}</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleVote(entry)}
                    className={`bv-btn text-xs px-2.5 py-1 shrink-0 ${
                      entry.votedByMe ? 'bv-btn-primary' : 'bv-btn-secondary'
                    }`}
                  >
                    <ThumbsUp className="h-3 w-3" />
                    <span>{entry.votesCount}</span>
                  </button>
                </article>
              ))}
            </div>
          </div>
        </div>

        {/* Panel 3: Decentralized Network */}
        <div
          ref={(el) => {
            panelRefs.current.network = el;
          }}
          role="tabpanel"
          aria-labelledby={`${baseId}-tab-network`}
          hidden={activeTab === 'network' ? undefined : ('until-found' as unknown as boolean)}
          tabIndex={activeTab === 'network' ? 0 : undefined}
        >
          <div className="pt-4 space-y-4">
            {/* Node Manifest Card */}
            <div className="rounded-xl border border-[var(--border-default)] p-3.5 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-sm font-bold text-[var(--text-primary)] inline-flex items-center gap-1.5">
                    <Globe className="h-4 w-4 text-[var(--brand-primary)]" />
                    <span>{manifest?.name ?? 'BarterVerse Node'}</span>
                  </h2>
                  <p className="text-[11px] text-[var(--text-muted)] font-mono">
                    {manifest?.nodeId ?? 'bv-node'} · {manifest?.protocolVersion ?? 'barterverse/0.1'} ·{' '}
                    {manifest?.mode ?? 'standalone'}
                    {manifest?.gitSha ? ` · sha ${manifest.gitSha.slice(0, 7)}` : ''}
                  </p>
                </div>

                <div className="flex items-center gap-2">
                  <a
                    href="/.well-known/barterverse-node.json"
                    target="_blank"
                    rel="noreferrer"
                    className="bv-btn bv-btn-secondary text-[11px] py-1 px-2.5"
                  >
                    Node Manifest
                  </a>
                  <a
                    href="/api/network/feed"
                    target="_blank"
                    rel="noreferrer"
                    className="bv-btn bv-btn-secondary text-[11px] py-1 px-2.5"
                  >
                    Public Feed
                  </a>
                </div>
              </div>

              {manifest?.capabilities?.length ? (
                <div className="flex flex-wrap gap-1.5">
                  {manifest.capabilities.map((cap) => (
                    <span
                      key={cap}
                      className="rounded-full bg-[var(--bg-subtle)] px-2 py-0.5 text-[10px] font-mono text-[var(--text-secondary)]"
                    >
                      {cap}
                    </span>
                  ))}
                </div>
              ) : null}
            </div>

            {/* Propose Peer Node */}
            <form
              onSubmit={(e) => void handleProposePeer(e)}
              className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-subtle)]/50 p-3.5 space-y-2.5"
            >
              <h3 className="text-xs font-bold text-[var(--text-primary)]">
                Peer Directory ({peers.length})
              </h3>
              <div className="grid grid-cols-1 sm:grid-cols-4 gap-2">
                <input
                  required
                  type="url"
                  value={peerOrigin}
                  onChange={(e) => setPeerOrigin(e.target.value)}
                  placeholder="https://peer-node.example.org"
                  className="bv-input text-xs sm:col-span-2"
                />
                <input
                  value={peerName}
                  onChange={(e) => setPeerName(e.target.value)}
                  placeholder="Optional node name"
                  className="bv-input text-xs"
                />
                <button
                  type="submit"
                  disabled={submittingPeer}
                  className="bv-btn bv-btn-primary text-xs py-1.5"
                >
                  {submittingPeer ? 'Probing…' : 'Propose Peer'}
                </button>
              </div>
            </form>

            {peers.length === 0 ? (
              <p className="text-xs text-[var(--text-muted)] text-center py-2">
                Running standalone. Propose an HTTPS BarterVerse peer above to join the federated
                directory.
              </p>
            ) : (
              <div className="space-y-2">
                {peers.map((peer) => (
                  <div
                    key={peer.id}
                    className="rounded-xl border border-[var(--border-default)] p-3 flex flex-wrap items-center justify-between gap-2 text-xs"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <strong className="text-[var(--text-primary)] truncate">{peer.name}</strong>
                        <span className="rounded-full bg-[var(--bg-subtle)] px-2 py-0.5 text-[10px] font-bold uppercase text-[var(--text-secondary)]">
                          {peer.status}
                        </span>
                      </div>
                      <p className="text-[11px] font-mono text-[var(--text-muted)] truncate">
                        {peer.origin} · {peer.protocolVersion}
                      </p>
                    </div>

                    {user?.role === 'admin' ? (
                      <div className="flex items-center gap-1.5">
                        <select
                          aria-label={`Peer status for ${peer.name}`}
                          value={peer.status}
                          onChange={(e) =>
                            void handlePeerStatus(peer.id, e.target.value as PeerStatus)
                          }
                          className="bv-select text-[10px] py-1 px-2 w-24"
                        >
                          <option value="proposed">proposed</option>
                          <option value="active">active</option>
                          <option value="offline">offline</option>
                        </select>
                        <button
                          type="button"
                          onClick={() => void handleDeletePeer(peer.id)}
                          aria-label={`Remove ${peer.name}`}
                          className="bv-btn bv-btn-ghost p-1.5 text-[var(--accent-rose)]"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    ) : null}
                  </div>
                ))}
              </div>
            )}

            {/* Portable User Export */}
            <div className="rounded-xl border border-[var(--border-default)] p-3.5 flex flex-wrap items-center justify-between gap-2 text-xs">
              <div>
                <p className="font-bold text-[var(--text-primary)]">Data Portability</p>
                <p className="text-[11px] text-[var(--text-muted)]">
                  Download your profile, listings, saved locations &amp; projects as portable JSON.
                </p>
              </div>
              {user ? (
                <a
                  href={api.getExportMeUrl()}
                  download="barterverse-portable-export.json"
                  className="bv-btn bv-btn-secondary text-xs py-1.5"
                >
                  <Download className="h-3.5 w-3.5" />
                  <span>Export My Data (JSON)</span>
                </a>
              ) : (
                <button
                  type="button"
                  onClick={onRequireAuth}
                  className="bv-btn bv-btn-secondary text-xs py-1.5"
                >
                  Sign in to export
                </button>
              )}
            </div>
          </div>
        </div>
      </div>
    </ModalDialog>
  );
}
