import { useEffect, useId, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Copy,
  Download,
  ExternalLink,
  FileCode2,
  FlaskConical,
  GitBranch,
  Globe,
  MessageSquare,
  Network,
  Plus,
  RefreshCw,
  Rocket,
  ShieldCheck,
  ThumbsUp,
  Trash2,
  Upload,
  Users,
  XCircle,
} from 'lucide-react';
import {
  COLLAB_ENTRY_STATUSES,
  GROWTH_ROLE_CATALOG,
  OPEN_SOURCE_REPO_URL,
  PRODUCTION_DEPLOY_URL,
  PROTOCOL_FEED_TEMPLATE,
  PROTOCOL_MANIFEST_TEMPLATE,
  PROTOCOL_WORKER_SNIPPET,
  STAGING_DEPLOY_URL,
  TEST_CASE_OUTCOMES,
  buildOneClickDeployLinks,
  type CollabEntryStatus,
  type GrowthRoleClaimStatus,
  type GrowthRoleKey,
  type NodeProfile,
  type PeerStatus,
  type ProtocolConformanceReport,
  type TestCaseOutcome,
} from '../../core/network/protocol';
import { ModalDialog } from '../components/ModalDialog';
import {
  OFFER_LABEL_EXPERIMENTS,
  type OfferLabelExperiment,
} from '../lib/experiments';
import {
  api,
  type CollabEntryDTO,
  type GrowthRoleClaimDTO,
  type UserProfileDTO,
} from '../lib/api';

export type CollabTab = 'design' | 'growth' | 'test' | 'network';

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
  experimentsMode?: boolean;
  offerLabelVariant?: OfferLabelExperiment;
  onChangeOfferLabelVariant?: (variant: OfferLabelExperiment) => void;
  qaMode: boolean;
  onToggleQaMode: (enabled: boolean) => void;
  prefillTestCase?: TestCaseDraft | null;
  onClearPrefill?: () => void;
  onRequireAuth: () => void;
  onDiscussEntry?: (entry: CollabEntryDTO) => void;
  onNotify: (tone: 'success' | 'error' | 'info', title: string, detail?: string) => void;
}

const TABS: Array<{ id: CollabTab; label: string; Icon: typeof GitBranch }> = [
  { id: 'design', label: 'Design & Dev', Icon: GitBranch },
  { id: 'growth', label: 'Community Roles', Icon: Users },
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
  experimentsMode = false,
  offerLabelVariant = 'offer_proposal',
  onChangeOfferLabelVariant,
  qaMode,
  onToggleQaMode,
  prefillTestCase,
  onClearPrefill,
  onRequireAuth,
  onDiscussEntry,
  onNotify,
}: OpenCollabModalProps) {
  const qc = useQueryClient();
  const baseId = useId();
  const tabRefs = useRef<Record<CollabTab, HTMLButtonElement | null>>({
    design: null,
    growth: null,
    test: null,
    network: null,
  });
  const panelRefs = useRef<Record<CollabTab, HTMLDivElement | null>>({
    design: null,
    growth: null,
    test: null,
    network: null,
  });

  // Design & Dev state
  const [kindFilter, setKindFilter] = useState<'all' | 'design' | 'growth' | 'dev' | 'network'>('all');
  const [showProposeForm, setShowProposeForm] = useState(false);
  const [ideaKind, setIdeaKind] = useState<'design' | 'growth' | 'dev' | 'network'>('design');
  const [ideaTitle, setIdeaTitle] = useState('');
  const [ideaSummary, setIdeaSummary] = useState('');
  const [ideaUrl, setIdeaUrl] = useState('');
  const [submittingIdea, setSubmittingIdea] = useState(false);

  // Growth & Roles state
  const [roleFilter, setRoleFilter] = useState<'all' | 'open' | 'mine'>('all');
  const [editingRoleKey, setEditingRoleKey] = useState<GrowthRoleKey | null>(null);
  const [claimFocusArea, setClaimFocusArea] = useState('');
  const [claimProjectId, setClaimProjectId] = useState('');
  const [claimNote, setClaimNote] = useState('');
  const [savingClaim, setSavingClaim] = useState(false);
  const [copiedRoleKey, setCopiedRoleKey] = useState<GrowthRoleKey | null>(null);
  const [showGrowthCampaignForm, setShowGrowthCampaignForm] = useState(false);
  const [campaignTitle, setCampaignTitle] = useState('');
  const [campaignSummary, setCampaignSummary] = useState('');
  const [campaignUrl, setCampaignUrl] = useState('');
  const [submittingCampaign, setSubmittingCampaign] = useState(false);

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
  const [launchProfile, setLaunchProfile] = useState<NodeProfile>('full');
  const [linkBootstrapPeer, setLinkBootstrapPeer] = useState(true);
  const [copiedSnippetKey, setCopiedSnippetKey] = useState<string | null>(null);
  const [verifyOrigin, setVerifyOrigin] = useState('');
  const [verifyingPeer, setVerifyingPeer] = useState(false);
  const [verifyReport, setVerifyReport] = useState<ProtocolConformanceReport | null>(null);
  const [syncingPeers, setSyncingPeers] = useState(false);
  const [importingData, setImportingData] = useState(false);
  const importFileInputRef = useRef<HTMLInputElement | null>(null);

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

  // Keep the selected tab visible inside the horizontal tablist
  useEffect(() => {
    if (!open) return;
    const activeEl = tabRefs.current[activeTab];
    if (!activeEl) return;
    try {
      activeEl.scrollIntoView({
        block: 'nearest',
        inline: 'nearest',
        container: 'nearest',
      } as ScrollIntoViewOptions);
    } catch {
      activeEl.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    }
  }, [open, activeTab]);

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

  const rolesQuery = useQuery({
    queryKey: ['collab-roles'],
    queryFn: () => api.listCollabRoles(),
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
    await qc.invalidateQueries({ queryKey: ['collab-roles'] });
  }

  function openRoleClaimForm(roleKey: GrowthRoleKey, existing?: GrowthRoleClaimDTO) {
    if (!user) {
      onRequireAuth();
      return;
    }
    if (editingRoleKey === roleKey) {
      setEditingRoleKey(null);
      return;
    }
    setEditingRoleKey(roleKey);
    setClaimFocusArea(existing?.focusArea ?? '');
    setClaimProjectId(existing?.projectId ?? '');
    setClaimNote(existing?.commitmentNote ?? '');
  }

  async function handleSaveRoleClaim(e: React.FormEvent, roleKey: GrowthRoleKey) {
    e.preventDefault();
    if (!user) {
      onRequireAuth();
      return;
    }
    const focus = claimFocusArea.trim();
    if (focus.length < 3) {
      onNotify('error', 'Focus area required', 'Enter at least 3 characters for your niche or community.');
      return;
    }
    setSavingClaim(true);
    try {
      await api.claimCollabRole({
        roleKey,
        focusArea: focus,
        commitmentNote: claimNote.trim(),
        projectId: claimProjectId ? claimProjectId : null,
        status: 'active',
      });
      setEditingRoleKey(null);
      setClaimFocusArea('');
      setClaimProjectId('');
      setClaimNote('');
      await refreshCollab();
      onNotify('success', 'Role claimed', focus);
    } catch (err) {
      onNotify('error', 'Could not save role claim', err instanceof Error ? err.message : undefined);
    } finally {
      setSavingClaim(false);
    }
  }

  async function handleToggleClaimStatus(claim: GrowthRoleClaimDTO) {
    if (!user) {
      onRequireAuth();
      return;
    }
    const nextStatus: GrowthRoleClaimStatus = claim.status === 'completed' ? 'active' : 'completed';
    try {
      await api.updateCollabRoleClaim(claim.id, { status: nextStatus });
      await refreshCollab();
      onNotify(
        'success',
        nextStatus === 'completed' ? 'Marked as done' : 'Reopened as active'
      );
    } catch (err) {
      onNotify('error', 'Could not update role status', err instanceof Error ? err.message : undefined);
    }
  }

  async function handleReleaseRoleClaim(claimId: string) {
    if (!user) {
      onRequireAuth();
      return;
    }
    try {
      await api.releaseCollabRoleClaim(claimId);
      if (editingRoleKey) setEditingRoleKey(null);
      await refreshCollab();
      onNotify('info', 'Role claim released');
    } catch (err) {
      onNotify('error', 'Could not release role', err instanceof Error ? err.message : undefined);
    }
  }

  async function handleCopyShareTemplate(roleKey: GrowthRoleKey, text: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedRoleKey(roleKey);
      setTimeout(() => setCopiedRoleKey((cur) => (cur === roleKey ? null : cur)), 1800);
      onNotify('success', 'Invite text copied');
    } catch {
      onNotify('info', 'Copy unavailable in this browser context');
    }
  }

  async function handleSubmitGrowthCampaign(e: React.FormEvent) {
    e.preventDefault();
    if (!user) {
      onRequireAuth();
      return;
    }
    setSubmittingCampaign(true);
    try {
      await api.createCollabEntry({
        kind: 'growth',
        title: campaignTitle.trim(),
        summary: campaignSummary.trim(),
        externalUrl: campaignUrl.trim() || null,
      });
      setCampaignTitle('');
      setCampaignSummary('');
      setCampaignUrl('');
      setShowGrowthCampaignForm(false);
      await refreshCollab();
      onNotify('success', 'Outreach idea shared');
    } catch (err) {
      onNotify('error', 'Could not share idea', err instanceof Error ? err.message : undefined);
    } finally {
      setSubmittingCampaign(false);
    }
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
      await qc.invalidateQueries({ queryKey: ['remote-items'] });
    } catch (err) {
      onNotify('error', 'Peer delete failed', err instanceof Error ? err.message : undefined);
    }
  }

  async function copySnippet(key: string, text: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedSnippetKey(key);
      setTimeout(() => setCopiedSnippetKey((curr) => (curr === key ? null : curr)), 1800);
    } catch {
      onNotify('info', 'Copy unavailable in this browser context');
    }
  }

  async function handleVerifyProtocol(e: React.FormEvent) {
    e.preventDefault();
    const target = verifyOrigin.trim();
    if (!target) return;
    setVerifyingPeer(true);
    try {
      const report = await api.verifyProtocolPeer(target);
      setVerifyReport(report);
      onNotify(
        report.passed ? 'success' : 'info',
        report.passed ? 'Protocol conformance passed' : 'Conformance checks found issues'
      );
    } catch (err) {
      onNotify('error', 'Protocol verify failed', err instanceof Error ? err.message : undefined);
    } finally {
      setVerifyingPeer(false);
    }
  }

  async function handleRegisterVerifiedPeer(report: ProtocolConformanceReport) {
    if (!user) {
      onRequireAuth();
      return;
    }
    setSubmittingPeer(true);
    try {
      await api.proposeNetworkPeer({
        origin: report.origin,
        name: report.manifest?.name,
      });
      await qc.invalidateQueries({ queryKey: ['network-peers'] });
      await qc.invalidateQueries({ queryKey: ['node-manifest'] });
      onNotify('success', 'Verified peer registered', report.manifest?.name ?? report.origin);
    } catch (err) {
      onNotify('error', 'Could not register peer', err instanceof Error ? err.message : undefined);
    } finally {
      setSubmittingPeer(false);
    }
  }

  async function handleSyncPeers() {
    setSyncingPeers(true);
    try {
      const res = await api.syncNetworkPeers();
      await qc.invalidateQueries({ queryKey: ['network-peers'] });
      await qc.invalidateQueries({ queryKey: ['node-manifest'] });
      await qc.invalidateQueries({ queryKey: ['remote-items'] });
      onNotify(
        'success',
        `Synced ${res.syncedPeers} active peer(s)`,
        `${res.upsertedItems} remote item(s) indexed`
      );
    } catch (err) {
      onNotify('error', 'Feed sync failed', err instanceof Error ? err.message : undefined);
    } finally {
      setSyncingPeers(false);
    }
  }

  async function handleImportFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!user) {
      onRequireAuth();
      return;
    }
    setImportingData(true);
    try {
      const rawText = await file.text();
      const parsed = JSON.parse(rawText) as unknown;
      const res = await api.importMyData(parsed);
      await qc.invalidateQueries({ queryKey: ['items'] });
      await qc.invalidateQueries({ queryKey: ['projects'] });
      await qc.invalidateQueries({ queryKey: ['me'] });
      onNotify(
        'success',
        `Imported ${res.importedItems} listing(s)`,
        `${res.importedLocations} location(s), ${res.importedProjects} project(s)${
          res.skippedItems > 0 ? `, ${res.skippedItems} skipped` : ''
        }`
      );
    } catch (err) {
      onNotify('error', 'Import failed', err instanceof Error ? err.message : 'Invalid export JSON');
    } finally {
      setImportingData(false);
    }
  }

  const allEntries = entriesQuery.data?.entries ?? [];
  const designDevEntries = allEntries.filter(
    (e) =>
      e.kind !== 'test' && (kindFilter === 'all' ? true : e.kind === kindFilter)
  );
  const growthEntries = allEntries.filter((e) => e.kind === 'growth');
  const testEntries = allEntries.filter((e) => e.kind === 'test');
  const roleCatalog = rolesQuery.data?.catalog ?? GROWTH_ROLE_CATALOG;
  const roleClaims = rolesQuery.data?.claims ?? [];
  const sharedPools = rolesQuery.data?.sharedPools ?? [];
  const visibleRoles = roleCatalog.filter((role) => {
    const claimsForRole = roleClaims.filter((c) => c.roleKey === role.key);
    if (roleFilter === 'open') {
      return claimsForRole.filter((c) => c.status === 'active').length === 0;
    }
    if (roleFilter === 'mine') {
      return Boolean(user && claimsForRole.some((c) => c.userId === user.id));
    }
    return true;
  });
  const summary = summaryQuery.data;
  const growthPulse = summary?.growthPulse;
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
                {(['all', 'design', 'growth', 'dev', 'network'] as const).map((k) => (
                  <button
                    key={k}
                    type="button"
                    onClick={() => setKindFilter(k)}
                    className={`bv-btn text-[11px] px-2.5 py-1 ${
                      kindFilter === k ? 'bv-btn-primary' : 'bv-btn-secondary'
                    }`}
                  >
                    {k === 'all'
                      ? 'All'
                      : k === 'growth'
                        ? 'Community'
                        : k.charAt(0).toUpperCase() + k.slice(1)}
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
                      onChange={(e) =>
                        setIdeaKind(e.target.value as 'design' | 'growth' | 'dev' | 'network')
                      }
                      className="bv-select text-xs"
                    >
                      <option value="design">System Design</option>
                      <option value="growth">Community &amp; Outreach</option>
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
                            {entry.kind === 'growth' ? 'community' : entry.kind}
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
                        {experimentsMode && onDiscussEntry ? (
                          <button
                            type="button"
                            data-testid="collab-discuss-button"
                            onClick={() => onDiscussEntry(entry)}
                            className="bv-btn bv-btn-secondary text-[11px] px-2.5 py-1"
                          >
                            <MessageSquare className="h-3 w-3" />
                            <span>Discuss</span>
                          </button>
                        ) : null}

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

        {/* Panel 2: Growth & Roles */}
        <div
          ref={(el) => {
            panelRefs.current.growth = el;
          }}
          role="tabpanel"
          aria-labelledby={`${baseId}-tab-growth`}
          hidden={activeTab === 'growth' ? undefined : ('until-found' as unknown as boolean)}
          tabIndex={activeTab === 'growth' ? 0 : undefined}
        >
          <div className="pt-4 space-y-4">
            {/* Live Viral Flywheel Pulse */}
            <div
              data-testid="growth-pulse-strip"
              className="grid grid-cols-2 sm:grid-cols-4 gap-2"
            >
              <div className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-subtle)]/40 p-2.5">
                <p className="text-[10px] font-semibold uppercase tracking-wide text-[var(--text-muted)]">
                  Listings &amp; Gifts
                </p>
                <p className="text-base font-extrabold text-[var(--text-primary)] mt-0.5">
                  {growthPulse?.availableItems ?? '—'}
                  <span className="text-[11px] font-medium text-[var(--text-muted)] ml-1">
                    ({growthPulse?.giftItems ?? 0} gifts)
                  </span>
                </p>
              </div>
              <div className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-subtle)]/40 p-2.5">
                <p className="text-[10px] font-semibold uppercase tracking-wide text-[var(--text-muted)]">
                  Shared Pools
                </p>
                <p className="text-base font-extrabold text-[var(--text-primary)] mt-0.5">
                  {growthPulse?.sharedPools ?? sharedPools.length}
                  <span className="text-[11px] font-medium text-[var(--text-muted)] ml-1">
                    ({growthPulse?.linkedWants ?? 0} wants)
                  </span>
                </p>
              </div>
              <div className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-subtle)]/40 p-2.5">
                <p className="text-[10px] font-semibold uppercase tracking-wide text-[var(--text-muted)]">
                  Active &amp; Done Swaps
                </p>
                <p className="text-base font-extrabold text-[var(--text-primary)] mt-0.5">
                  {growthPulse?.activeOrCompletedTrades ?? '—'}
                </p>
              </div>
              <div className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-subtle)]/40 p-2.5">
                <p className="text-[10px] font-semibold uppercase tracking-wide text-[var(--text-muted)]">
                  Claimed Roles
                </p>
                <p className="text-base font-extrabold text-[var(--text-primary)] mt-0.5">
                  {growthPulse?.activeRoleClaims ?? roleClaims.filter((c) => c.status === 'active').length}
                  <span className="text-[11px] font-medium text-[var(--text-muted)] ml-1">
                    ({growthPulse?.openRoleTypes ?? 0} open)
                  </span>
                </p>
              </div>
            </div>

            {/* Filter & Outreach Idea Propose Bar */}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setRoleFilter('all')}
                  className={`bv-btn text-[11px] px-2.5 py-1 ${
                    roleFilter === 'all' ? 'bv-btn-primary' : 'bv-btn-secondary'
                  }`}
                >
                  All Roles ({roleCatalog.length})
                </button>
                <button
                  type="button"
                  onClick={() => setRoleFilter('open')}
                  className={`bv-btn text-[11px] px-2.5 py-1 ${
                    roleFilter === 'open' ? 'bv-btn-primary' : 'bv-btn-secondary'
                  }`}
                >
                  Open Roles
                </button>
                <button
                  type="button"
                  onClick={() => setRoleFilter('mine')}
                  className={`bv-btn text-[11px] px-2.5 py-1 ${
                    roleFilter === 'mine' ? 'bv-btn-primary' : 'bv-btn-secondary'
                  }`}
                >
                  My Roles
                </button>
              </div>

              <button
                type="button"
                aria-expanded={showGrowthCampaignForm}
                onClick={() => setShowGrowthCampaignForm((v) => !v)}
                className="bv-btn bv-btn-secondary text-xs py-1.5"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>{showGrowthCampaignForm ? 'Hide Form' : 'Suggest Outreach Idea'}</span>
              </button>
            </div>

            {showGrowthCampaignForm ? (
              <form
                onSubmit={(e) => void handleSubmitGrowthCampaign(e)}
                aria-label="Suggest outreach or event idea"
                className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-subtle)]/50 p-3.5 space-y-3"
              >
                <div className="space-y-1">
                  <label
                    htmlFor={`${baseId}-campaign-title`}
                    className="block text-xs font-semibold text-[var(--text-secondary)]"
                  >
                    Title *
                  </label>
                  <input
                    id={`${baseId}-campaign-title`}
                    name="campaignTitle"
                    required
                    minLength={3}
                    maxLength={140}
                    value={campaignTitle}
                    onChange={(e) => setCampaignTitle(e.target.value)}
                    placeholder="e.g., Weekend guitar pedal swap thread"
                    className="bv-input text-xs"
                  />
                </div>

                <div className="space-y-1">
                  <label
                    htmlFor={`${baseId}-campaign-summary`}
                    className="block text-xs font-semibold text-[var(--text-secondary)]"
                  >
                    Details &amp; group *
                  </label>
                  <textarea
                    id={`${baseId}-campaign-summary`}
                    name="campaignSummary"
                    required
                    minLength={8}
                    maxLength={1200}
                    rows={2}
                    value={campaignSummary}
                    onChange={(e) => setCampaignSummary(e.target.value)}
                    placeholder="Which group or pool is this for, and how can people join in?"
                    className="bv-textarea text-xs"
                  />
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex-1 min-w-[12rem] space-y-1">
                    <label
                      htmlFor={`${baseId}-campaign-url`}
                      className="block text-[11px] font-semibold text-[var(--text-muted)]"
                    >
                      Optional link
                    </label>
                    <input
                      id={`${baseId}-campaign-url`}
                      name="campaignUrl"
                      type="url"
                      value={campaignUrl}
                      onChange={(e) => setCampaignUrl(e.target.value)}
                      placeholder="https://..."
                      className="bv-input text-xs"
                    />
                  </div>
                  <div className="flex items-center gap-2 pt-4">
                    <button
                      type="button"
                      onClick={() => setShowGrowthCampaignForm(false)}
                      className="bv-btn bv-btn-ghost text-xs py-1.5"
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      disabled={submittingCampaign}
                      className="bv-btn bv-btn-primary text-xs py-1.5"
                    >
                      {submittingCampaign ? 'Sharing…' : 'Share Idea'}
                    </button>
                  </div>
                </div>
              </form>
            ) : null}

            {/* 6 Claimable Community Roles */}
            <div className="space-y-3">
              {visibleRoles.length === 0 ? (
                <p className="text-xs text-[var(--text-muted)] py-4 text-center">
                  {roleFilter === 'mine'
                    ? 'You have not claimed a role yet. Switch to All Roles to pick one.'
                    : 'Every role currently has at least one volunteer. You can still claim a role for another group or neighborhood.'}
                </p>
              ) : (
                visibleRoles.map((role) => {
                  const claimsForRole = roleClaims.filter((c) => c.roleKey === role.key);
                  const activeClaimsCount = claimsForRole.filter((c) => c.status === 'active').length;
                  const myClaim = user
                    ? claimsForRole.find((c) => c.userId === user.id) ?? null
                    : null;
                  const isEditing = editingRoleKey === role.key;

                  return (
                    <article
                      key={role.key}
                      data-testid={`growth-role-card-${role.key}`}
                      className="rounded-xl border border-[var(--border-default)] p-3.5 space-y-3"
                    >
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div className="space-y-1 min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="rounded-full bg-[var(--brand-soft)] px-2 py-0.5 text-[10px] font-bold text-[var(--brand-soft-fg)]">
                              {role.loopLabel}
                            </span>
                            <span
                              className="rounded-full px-2 py-0.5 text-[10px] font-bold"
                              style={
                                activeClaimsCount > 0
                                  ? {
                                      backgroundColor: 'var(--accent-emerald-soft)',
                                      color: 'var(--accent-emerald)',
                                    }
                                  : {
                                      backgroundColor: 'var(--accent-amber-soft, var(--bg-subtle))',
                                      color: 'var(--accent-amber, var(--text-secondary))',
                                    }
                              }
                            >
                              {activeClaimsCount > 0
                                ? `${activeClaimsCount} active`
                                : 'Open'}
                            </span>
                            <span className="text-[10px] font-mono text-[var(--text-muted)]">
                              Goal: {role.targetMetric}
                            </span>
                          </div>
                          <h2 className="text-sm font-bold text-[var(--text-primary)]">
                            {role.title}
                          </h2>
                          <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
                            {role.summary}
                          </p>
                          <p className="text-[11px] text-[var(--text-muted)]">
                            <strong className="text-[var(--text-secondary)]">How to start:</strong>{' '}
                            {role.suggestedAction}
                          </p>
                        </div>

                        <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={() => void handleCopyShareTemplate(role.key, role.shareTemplate)}
                            className="bv-btn bv-btn-ghost text-[11px] py-1 px-2"
                          >
                            {copiedRoleKey === role.key ? (
                              <Check className="h-3 w-3 text-[var(--accent-emerald)]" />
                            ) : (
                              <Copy className="h-3 w-3" />
                            )}
                            <span>
                              {copiedRoleKey === role.key ? 'Copied' : 'Copy Invite Text'}
                            </span>
                          </button>

                          <button
                            type="button"
                            aria-expanded={isEditing}
                            onClick={() => openRoleClaimForm(role.key, myClaim ?? undefined)}
                            className={`bv-btn text-xs py-1 px-2.5 ${
                              myClaim ? 'bv-btn-secondary' : 'bv-btn-primary'
                            }`}
                          >
                            <span>{isEditing ? 'Close' : myClaim ? 'Edit' : 'Claim Role'}</span>
                          </button>
                        </div>
                      </div>

                      {/* Claimants List */}
                      {claimsForRole.length > 0 ? (
                        <div className="space-y-1.5 border-t border-[var(--border-default)] pt-2.5">
                          <p className="text-[10px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
                            Claimed by ({claimsForRole.length})
                          </p>
                          <ul className="space-y-1.5">
                            {claimsForRole.map((claim) => {
                              const isMine = Boolean(user && claim.userId === user.id);
                              const canModerate = Boolean(user && (isMine || user.role === 'admin'));
                              return (
                                <li
                                  key={claim.id}
                                  className="rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)]/35 px-2.5 py-2 flex flex-wrap items-start justify-between gap-2 text-xs"
                                >
                                  <div className="min-w-0 space-y-0.5 flex-1">
                                    <div className="flex flex-wrap items-center gap-1.5">
                                      <span className="font-bold text-[var(--text-primary)]">
                                        {claim.userName}
                                      </span>
                                      <span className="rounded-full bg-[var(--bg-surface)] border border-[var(--border-default)] px-2 py-0.5 text-[10px] font-semibold text-[var(--text-secondary)]">
                                        {claim.focusArea}
                                      </span>
                                      {claim.projectName ? (
                                        <span className="rounded-full bg-[var(--accent-indigo-soft)] px-2 py-0.5 text-[10px] font-semibold text-[var(--accent-indigo)]">
                                          Pool: {claim.projectName}
                                        </span>
                                      ) : null}
                                      <span
                                        className="rounded-full px-2 py-0.5 text-[10px] font-bold"
                                        style={
                                          claim.status === 'completed'
                                            ? {
                                                backgroundColor: 'var(--accent-emerald-soft)',
                                                color: 'var(--accent-emerald)',
                                              }
                                            : {
                                                backgroundColor: 'var(--bg-subtle)',
                                                color: 'var(--text-secondary)',
                                              }
                                        }
                                      >
                                        {claim.status}
                                      </span>
                                    </div>
                                    {claim.commitmentNote ? (
                                      <p className="text-[11px] text-[var(--text-secondary)]">
                                        {claim.commitmentNote}
                                      </p>
                                    ) : null}
                                  </div>

                                  {canModerate ? (
                                    <div className="flex items-center gap-1.5 shrink-0">
                                      <button
                                        type="button"
                                        onClick={() => void handleToggleClaimStatus(claim)}
                                        className="bv-btn bv-btn-secondary text-[10px] py-0.5 px-2"
                                      >
                                        {claim.status === 'completed' ? 'Reopen' : 'Mark Done'}
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => void handleReleaseRoleClaim(claim.id)}
                                        className="bv-btn bv-btn-ghost text-[10px] py-0.5 px-2 text-[var(--accent-rose)]"
                                      >
                                        {isMine ? 'Leave Role' : 'Remove'}
                                      </button>
                                    </div>
                                  ) : null}
                                </li>
                              );
                            })}
                          </ul>
                        </div>
                      ) : null}

                      {/* Inline Claim / Update Form */}
                      {isEditing ? (
                        <form
                          onSubmit={(e) => void handleSaveRoleClaim(e, role.key)}
                          aria-label={`Claim or update ${role.title}`}
                          className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-subtle)]/50 p-3 space-y-2.5"
                        >
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                            <div className="space-y-1">
                              <label
                                htmlFor={`${baseId}-role-focus-${role.key}`}
                                className="block text-xs font-semibold text-[var(--text-secondary)]"
                              >
                                Group, topic, or neighborhood *
                              </label>
                              <input
                                id={`${baseId}-role-focus-${role.key}`}
                                name="focusArea"
                                required
                                minLength={3}
                                maxLength={120}
                                value={claimFocusArea}
                                onChange={(e) => setClaimFocusArea(e.target.value)}
                                placeholder="e.g. Bay Area Cameras or Web Dev Skills"
                                className="bv-input text-xs"
                              />
                            </div>

                            <div className="space-y-1">
                              <label
                                htmlFor={`${baseId}-role-pool-${role.key}`}
                                className="block text-xs font-semibold text-[var(--text-secondary)]"
                              >
                                Shared project pool (optional)
                              </label>
                              <select
                                id={`${baseId}-role-pool-${role.key}`}
                                name="projectId"
                                value={claimProjectId}
                                onChange={(e) => setClaimProjectId(e.target.value)}
                                className="bv-select text-xs"
                              >
                                <option value="">None (general community)</option>
                                {sharedPools.map((pool) => (
                                  <option key={pool.id} value={pool.id}>
                                    {pool.name}
                                  </option>
                                ))}
                              </select>
                            </div>
                          </div>

                          <div className="space-y-1">
                            <label
                              htmlFor={`${baseId}-role-note-${role.key}`}
                              className="block text-xs font-semibold text-[var(--text-secondary)]"
                            >
                              Note (optional)
                            </label>
                            <input
                              id={`${baseId}-role-note-${role.key}`}
                              name="commitmentNote"
                              maxLength={280}
                              value={claimNote}
                              onChange={(e) => setClaimNote(e.target.value)}
                              placeholder="What you plan to organize or help with"
                              className="bv-input text-xs"
                            />
                          </div>

                          <div className="flex items-center justify-end gap-2">
                            <button
                              type="button"
                              onClick={() => setEditingRoleKey(null)}
                              className="bv-btn bv-btn-ghost text-xs py-1"
                            >
                              Cancel
                            </button>
                            <button
                              type="submit"
                              disabled={savingClaim}
                              className="bv-btn bv-btn-primary text-xs py-1"
                            >
                              {savingClaim
                                ? 'Saving…'
                                : myClaim
                                  ? 'Save Changes'
                                  : 'Confirm Claim'}
                            </button>
                          </div>
                        </form>
                      ) : null}
                    </article>
                  );
                })
              )}
            </div>

            {/* Community & Outreach Ideas */}
            <div className="space-y-2 pt-1">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-xs font-bold uppercase tracking-wider text-[var(--text-muted)]">
                  Community &amp; Outreach Ideas ({growthEntries.length})
                </h2>
                <a
                  href={`${OPEN_SOURCE_REPO_URL}/blob/main/docs/VIRAL_GROWTH_STRATEGY.md`}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 text-[11px] font-semibold text-[var(--brand-primary)] hover:underline"
                >
                  <span>Community Guide</span>
                  <ExternalLink className="h-3 w-3" />
                </a>
              </div>

              {growthEntries.length === 0 ? (
                <p className="text-xs text-[var(--text-muted)] py-3 text-center">
                  No outreach ideas yet — suggest one above.
                </p>
              ) : (
                growthEntries.map((entry) => {
                  const badge = STATUS_BADGE_STYLES[entry.status];
                  return (
                    <article
                      key={entry.id}
                      className="rounded-xl border border-[var(--border-default)] p-3 flex items-start justify-between gap-3"
                    >
                      <div className="min-w-0 space-y-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="rounded-full bg-[var(--brand-soft)] px-2 py-0.5 text-[10px] font-bold uppercase text-[var(--brand-soft-fg)]">
                            community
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
                        <h3 className="text-sm font-bold text-[var(--text-primary)]">{entry.title}</h3>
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
                            <span>Campaign link</span>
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

            {/* Card Badge & Offer CTA Experiment */}
            {onChangeOfferLabelVariant ? (
              <div
                data-testid="test-lab-offer-label-switcher"
                className="rounded-xl border border-[var(--border-default)] p-3.5 space-y-2.5"
              >
                <div>
                  <p className="text-xs font-bold text-[var(--text-primary)]">
                    Card Badge &amp; Offer CTA Experiment
                  </p>
                  <p className="text-[11px] text-[var(--text-muted)]">
                    Compare wording options for Browse listing badges and primary action buttons.
                  </p>
                </div>
                <div
                  role="group"
                  aria-label="Card badge and proposal button variant"
                  className="grid grid-cols-1 sm:grid-cols-2 gap-2"
                >
                  {OFFER_LABEL_EXPERIMENTS.map((opt) => {
                    const active = offerLabelVariant === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        aria-pressed={active}
                        onClick={() => onChangeOfferLabelVariant(opt.id)}
                        className={`rounded-xl border p-2.5 text-left transition-colors cursor-pointer ${
                          active
                            ? 'border-[var(--brand-primary)] bg-[var(--brand-soft)]/50'
                            : 'border-[var(--border-default)] bg-[var(--bg-surface)] hover:border-[var(--border-strong)]'
                        }`}
                      >
                        <span className="block text-xs font-bold text-[var(--text-primary)]">
                          {opt.label}
                        </span>
                        <span className="block text-[11px] text-[var(--text-secondary)] mt-0.5 leading-snug">
                          {opt.description}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            ) : null}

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
                    <span className="rounded-full bg-[var(--bg-subtle)] px-2 py-0.5 text-[10px] font-mono text-[var(--text-secondary)]">
                      {manifest?.profile ?? 'full'}
                    </span>
                    {manifest?.keyAlgorithm ? (
                      <span className="inline-flex items-center gap-1 rounded-full bg-[var(--accent-emerald-soft)] px-2 py-0.5 text-[10px] font-semibold text-[var(--accent-emerald)]">
                        <ShieldCheck className="h-3 w-3" />
                        {manifest.keyAlgorithm} Signed
                      </span>
                    ) : null}
                  </h2>
                  <p className="text-[11px] text-[var(--text-muted)] font-mono">
                    {manifest?.nodeId ?? 'bv-node'} · {manifest?.protocolVersion ?? 'barterverse/0.1'} ·{' '}
                    {manifest?.mode ?? 'standalone'}
                    {typeof manifest?.stats?.remoteItems === 'number'
                      ? ` · ${manifest.stats.remoteItems} shared from peers`
                      : ''}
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

            {/* Launch a Node (Full Node 1-Click vs Protocol-Only) */}
            {(() => {
              const currentOrigin =
                manifest?.origin || (typeof window !== 'undefined' ? window.location.origin : '');
              const deployLinks = buildOneClickDeployLinks(currentOrigin, {
                profile: launchProfile,
                linkBootstrapPeer,
              });
              return (
                <div
                  data-testid="open-lab-launch-node"
                  className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-subtle)]/35 p-3.5 space-y-3"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h3 className="text-xs font-bold text-[var(--text-primary)] inline-flex items-center gap-1.5">
                        <Rocket className="h-3.5 w-3.5 text-[var(--brand-primary)]" />
                        <span>Launch Your Own Node</span>
                      </h3>
                      <p className="text-[11px] text-[var(--text-muted)]">
                        Spin up an independent node on free hosting or wire any server via the open protocol.
                      </p>
                    </div>
                    <div
                      role="group"
                      aria-label="Node launch profile"
                      className="inline-flex rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] p-0.5 text-[11px]"
                    >
                      <button
                        type="button"
                        onClick={() => setLaunchProfile('full')}
                        className={`rounded-md px-2.5 py-1 font-semibold transition cursor-pointer ${
                          launchProfile === 'full'
                            ? 'bg-[var(--brand-primary)] text-[var(--brand-primary-fg)]'
                            : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                        }`}
                      >
                        Full Node (1-Click)
                      </button>
                      <button
                        type="button"
                        onClick={() => setLaunchProfile('protocol_only')}
                        className={`rounded-md px-2.5 py-1 font-semibold transition cursor-pointer ${
                          launchProfile === 'protocol_only'
                            ? 'bg-[var(--brand-primary)] text-[var(--brand-primary-fg)]'
                            : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                        }`}
                      >
                        Protocol-Only (barterverse/0.1)
                      </button>
                    </div>
                  </div>

                  <label className="flex items-center gap-2 text-[11px] text-[var(--text-secondary)] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={linkBootstrapPeer}
                      onChange={(e) => setLinkBootstrapPeer(e.target.checked)}
                    />
                    <span>
                      Auto-connect back to this node (<code>BOOTSTRAP_PEERS</code>)
                    </span>
                  </label>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                    <a
                      href={deployLinks.vercelUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="bv-btn bv-btn-primary text-xs py-2 justify-center"
                    >
                      <ExternalLink className="h-3.5 w-3.5" />
                      <span>Deploy on Vercel + Neon</span>
                    </a>
                    <a
                      href={deployLinks.cloudflareUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="bv-btn bv-btn-secondary text-xs py-2 justify-center"
                    >
                      <ExternalLink className="h-3.5 w-3.5" />
                      <span>Deploy on Cloudflare</span>
                    </a>
                    <a
                      href={deployLinks.renderUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="bv-btn bv-btn-secondary text-xs py-2 justify-center"
                    >
                      <ExternalLink className="h-3.5 w-3.5" />
                      <span>Deploy on Render</span>
                    </a>
                  </div>

                  {launchProfile === 'full' ? (
                    <div className="space-y-2 text-[11px]">
                      <div className="rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] p-2.5 flex items-center justify-between gap-2">
                        <code className="truncate font-mono text-[10px] text-[var(--text-secondary)]">
                          {deployLinks.localCommand}
                        </code>
                        <button
                          type="button"
                          onClick={() => void copySnippet('local-cmd', deployLinks.localCommand)}
                          className="bv-btn bv-btn-ghost text-[10px] py-1 px-2 shrink-0"
                        >
                          {copiedSnippetKey === 'local-cmd' ? (
                            <Check className="h-3 w-3 text-[var(--accent-emerald)]" />
                          ) : (
                            <Copy className="h-3 w-3" />
                          )}
                          <span>{copiedSnippetKey === 'local-cmd' ? 'Copied' : 'Copy Local'}</span>
                        </button>
                      </div>
                      <div className="rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] p-2.5 flex items-center justify-between gap-2">
                        <code className="truncate font-mono text-[10px] text-[var(--text-secondary)]">
                          {deployLinks.dockerCommand}
                        </code>
                        <button
                          type="button"
                          onClick={() => void copySnippet('docker-cmd', deployLinks.dockerCommand)}
                          className="bv-btn bv-btn-ghost text-[10px] py-1 px-2 shrink-0"
                        >
                          {copiedSnippetKey === 'docker-cmd' ? (
                            <Check className="h-3 w-3 text-[var(--accent-emerald)]" />
                          ) : (
                            <Copy className="h-3 w-3" />
                          )}
                          <span>{copiedSnippetKey === 'docker-cmd' ? 'Copied' : 'Copy Docker'}</span>
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className="space-y-3 text-xs">
                      <p className="text-[11px] text-[var(--text-secondary)]">
                        Set <code>NODE_PROFILE=protocol_only</code> on Vercel/Cloudflare to run this
                        repo as a headless protocol node, or serve the 2-endpoint spec below from any
                        static host or existing marketplace backend:
                      </p>
                      <div className="flex flex-wrap gap-2">
                        <button
                          type="button"
                          onClick={() =>
                            void copySnippet('tpl-manifest', PROTOCOL_MANIFEST_TEMPLATE)
                          }
                          className="bv-btn bv-btn-secondary text-[11px] py-1 px-2.5"
                        >
                          <FileCode2 className="h-3 w-3" />
                          <span>
                            {copiedSnippetKey === 'tpl-manifest'
                              ? 'Copied Manifest JSON'
                              : 'Copy Manifest JSON'}
                          </span>
                        </button>
                        <button
                          type="button"
                          onClick={() => void copySnippet('tpl-feed', PROTOCOL_FEED_TEMPLATE)}
                          className="bv-btn bv-btn-secondary text-[11px] py-1 px-2.5"
                        >
                          <FileCode2 className="h-3 w-3" />
                          <span>
                            {copiedSnippetKey === 'tpl-feed'
                              ? 'Copied Feed JSON'
                              : 'Copy Feed JSON'}
                          </span>
                        </button>
                        <button
                          type="button"
                          onClick={() => void copySnippet('tpl-worker', PROTOCOL_WORKER_SNIPPET)}
                          className="bv-btn bv-btn-secondary text-[11px] py-1 px-2.5"
                        >
                          <FileCode2 className="h-3 w-3" />
                          <span>
                            {copiedSnippetKey === 'tpl-worker'
                              ? 'Copied Hono Snippet'
                              : 'Copy Hono Snippet'}
                          </span>
                        </button>
                      </div>

                      {/* Protocol Conformance Verifier */}
                      <form
                        onSubmit={(e) => void handleVerifyProtocol(e)}
                        className="rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] p-2.5 space-y-2"
                      >
                        <p className="text-[11px] font-bold text-[var(--text-primary)]">
                          Protocol Conformance Tester
                        </p>
                        <div className="flex flex-col sm:flex-row gap-2">
                          <input
                            type="url"
                            required
                            value={verifyOrigin}
                            onChange={(e) => setVerifyOrigin(e.target.value)}
                            placeholder="https://my-community-node.vercel.app"
                            className="bv-input text-xs flex-1"
                          />
                          <button
                            type="submit"
                            disabled={verifyingPeer}
                            className="bv-btn bv-btn-primary text-xs py-1 px-3 shrink-0"
                          >
                            {verifyingPeer ? 'Checking…' : 'Verify Protocol'}
                          </button>
                        </div>

                        {verifyReport ? (
                          <div className="space-y-1.5 pt-1">
                            {verifyReport.checks.map((chk) => (
                              <div
                                key={chk.id}
                                className="flex items-start gap-2 text-[11px] text-[var(--text-secondary)]"
                              >
                                {chk.status === 'pass' ? (
                                  <CheckCircle2 className="h-3.5 w-3.5 text-[var(--accent-emerald)] shrink-0 mt-0.5" />
                                ) : chk.status === 'warn' ? (
                                  <AlertTriangle className="h-3.5 w-3.5 text-[var(--accent-amber)] shrink-0 mt-0.5" />
                                ) : (
                                  <XCircle className="h-3.5 w-3.5 text-[var(--accent-rose)] shrink-0 mt-0.5" />
                                )}
                                <div>
                                  <strong className="text-[var(--text-primary)]">
                                    {chk.label}:
                                  </strong>{' '}
                                  <span>{chk.detail}</span>
                                </div>
                              </div>
                            ))}
                            {verifyReport.passed ? (
                              <div className="pt-1">
                                <button
                                  type="button"
                                  disabled={submittingPeer}
                                  onClick={() => void handleRegisterVerifiedPeer(verifyReport)}
                                  className="bv-btn bv-btn-secondary text-[11px] py-1 px-2.5"
                                >
                                  <Plus className="h-3 w-3" />
                                  <span>Register Verified Peer</span>
                                </button>
                              </div>
                            ) : null}
                          </div>
                        ) : null}
                      </form>
                    </div>
                  )}
                </div>
              );
            })()}

            {/* Propose Peer Node */}
            <form
              onSubmit={(e) => void handleProposePeer(e)}
              className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-subtle)]/50 p-3.5 space-y-2.5"
            >
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-xs font-bold text-[var(--text-primary)]">
                  Peer Directory ({peers.length})
                </h3>
                {user?.role === 'admin' && peers.some((p) => p.status === 'active') ? (
                  <button
                    type="button"
                    disabled={syncingPeers}
                    onClick={() => void handleSyncPeers()}
                    className="bv-btn bv-btn-secondary text-[11px] py-1 px-2.5"
                  >
                    <RefreshCw className={`h-3 w-3 ${syncingPeers ? 'animate-spin' : ''}`} />
                    <span>{syncingPeers ? 'Syncing…' : 'Sync Feeds'}</span>
                  </button>
                ) : null}
              </div>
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
                  placeholder="Optional node"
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
                Running standalone. Connect another BarterVerse community hub above to share listings
                across communities.
              </p>
            ) : (
              <div className="space-y-2">
                {peers.map((peer) => (
                  <div
                    key={peer.id}
                    className="rounded-xl border border-[var(--border-default)] p-3 flex flex-wrap items-center justify-between gap-2 text-xs"
                  >
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <strong className="text-[var(--text-primary)] truncate">{peer.name}</strong>
                        <span className="rounded-full bg-[var(--bg-subtle)] px-2 py-0.5 text-[10px] font-bold uppercase text-[var(--text-secondary)]">
                          {peer.status}
                        </span>
                        <span className="rounded-full bg-[var(--bg-subtle)] px-2 py-0.5 text-[10px] font-mono text-[var(--text-secondary)]">
                          {peer.profile ?? 'full'}
                        </span>
                        {peer.publicKey ? (
                          <span className="rounded-full bg-[var(--accent-emerald-soft)] px-2 py-0.5 text-[10px] font-semibold text-[var(--accent-emerald)]">
                            Ed25519
                          </span>
                        ) : null}
                      </div>
                      <p className="text-[11px] font-mono text-[var(--text-muted)] truncate">
                        {peer.origin} · {peer.protocolVersion}
                        {typeof peer.syncedItemsCount === 'number'
                          ? ` · ${peer.syncedItemsCount} item(s) synced`
                          : ''}
                      </p>
                      {peer.lastSyncError ? (
                        <p className="text-[10px] text-[var(--accent-rose)] truncate">
                          Sync note: {peer.lastSyncError}
                        </p>
                      ) : null}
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

            {/* Portable User Export & Import */}
            <div className="rounded-xl border border-[var(--border-default)] p-3.5 flex flex-wrap items-center justify-between gap-2 text-xs">
              <div>
                <p className="font-bold text-[var(--text-primary)]">Data Portability</p>
                <p className="text-[11px] text-[var(--text-muted)]">
                  Download your profile, listings, saved locations &amp; projects as portable JSON, or
                  import a bundle from another node.
                </p>
              </div>
              {user ? (
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    ref={importFileInputRef}
                    type="file"
                    accept="application/json,.json"
                    onChange={(e) => void handleImportFile(e)}
                    className="hidden"
                  />
                  <button
                    type="button"
                    disabled={importingData}
                    onClick={() => importFileInputRef.current?.click()}
                    className="bv-btn bv-btn-secondary text-xs py-1.5"
                  >
                    <Upload className="h-3.5 w-3.5" />
                    <span>{importingData ? 'Importing…' : 'Import My Data (JSON)'}</span>
                  </button>
                  <a
                    href={api.getExportMeUrl()}
                    download="barterverse-portable-export.json"
                    className="bv-btn bv-btn-secondary text-xs py-1.5"
                  >
                    <Download className="h-3.5 w-3.5" />
                    <span>Export My Data (JSON)</span>
                  </a>
                </div>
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
