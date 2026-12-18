import { useCallback, useEffect, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { NavShell, type AppTab } from './components/NavShell';
import { CollabFooter } from './components/CollabFooter';
import { ToastContainer, type ToastMessage } from './components/ToastContainer';
import { AdminView } from './features/AdminView';
import { AuthModal } from './features/AuthModal';
import { ConnectAIModal } from './features/ConnectAIModal';
import { DiscoverView } from './features/DiscoverView';
import { ItemDetailModal } from './features/ItemDetailModal';
import {
  ListView,
  type ListMode,
  type QuickListImagesRequest,
  type QuickListPromptRequest,
} from './features/ListView';
import { MatchesView } from './features/MatchesView';
import {
  OpenCollabModal,
  type CollabTab,
  type TestCaseDraft,
} from './features/OpenCollabModal';
import { ProfileModal } from './features/ProfileModal';
import { ProjectsView } from './features/ProjectsView';
import { TradesView } from './features/TradesView';
import { api, type ItemDTO, type TraderFilterRef } from './lib/api';
import { clearAiLastError } from './lib/ai-activity';
import { consumeOAuthCallback } from './lib/byo-ai/oauth';
import { getStoredByoConnection, saveByoConnection } from './lib/byo-ai/runtime';
import type { ByoAiConnection } from './lib/byo-ai/types';
import { getStoredExperimentsMode, saveExperimentsMode } from './lib/experiments';
import { getStoredQaMode, saveQaMode } from './lib/qa-mode';
import { applyTheme, getStoredTheme, type ThemePreference } from './lib/theme';

export function App() {
  const qc = useQueryClient();
  const [initialProjectId, setInitialProjectId] = useState<string | null>(() => {
    const id = new URLSearchParams(window.location.search).get('project')?.trim();
    return id || null;
  });
  const [activeTab, setActiveTab] = useState<AppTab>(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get('project')?.trim() && !params.get('trader')?.trim()) {
      return 'projects';
    }
    return 'discover';
  });
  const [listMode, setListMode] = useState<ListMode>('quick');
  const quickPromptSeqRef = useRef(0);
  const [quickPromptReq, setQuickPromptReq] = useState<QuickListPromptRequest | null>(null);
  const quickImagesSeqRef = useRef(0);
  const [quickImagesReq, setQuickImagesReq] = useState<QuickListImagesRequest | null>(null);
  const [theme, setTheme] = useState<ThemePreference>(() => getStoredTheme());
  const [byoConnection, setByoConnection] = useState<ByoAiConnection | null>(() =>
    getStoredByoConnection()
  );

  const [authOpen, setAuthOpen] = useState(false);
  const [connectAiOpen, setConnectAiOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const [selectedItem, setSelectedItem] = useState<ItemDTO | null>(null);
  const [selectedItemEditMode, setSelectedItemEditMode] = useState(false);
  const [selectedTrader, setSelectedTrader] = useState<TraderFilterRef | null>(() => {
    const id = new URLSearchParams(window.location.search).get('trader')?.trim();
    return id ? { id } : null;
  });
  const [quickListRefineItem, setQuickListRefineItem] = useState<ItemDTO | null>(null);
  const [matchesItemId, setMatchesItemId] = useState<string | null>(null);
  const [collabOpen, setCollabOpen] = useState(false);
  const [collabTab, setCollabTab] = useState<CollabTab>('design');
  const [qaMode, setQaMode] = useState<boolean>(() => getStoredQaMode());
  const [experimentsMode, setExperimentsMode] = useState<boolean>(() => getStoredExperimentsMode());
  const [prefillTestCase, setPrefillTestCase] = useState<TestCaseDraft | null>(null);
  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  const notify = useCallback(
    (tone: 'success' | 'error' | 'info', title: string, detail?: string) => {
      const id = crypto.randomUUID();
      setToasts((prev) => [...prev.slice(-3), { id, tone, title, detail }]);
      setTimeout(() => {
        setToasts((prev) => prev.filter((t) => t.id !== id));
      }, 4500);
    },
    []
  );

  // Apply persisted theme on mount
  useEffect(() => {
    applyTheme(theme);
  }, [theme]);

  // Consume BYO-AI OAuth PKCE callback (?code=...) on mount
  useEffect(() => {
    void consumeOAuthCallback().then((res) => {
      if (!res) return;
      if (res.error) {
        notify('error', 'BYO-AI OAuth failed', res.error);
        return;
      }
      if (res.connection) {
        saveByoConnection(res.connection);
        setByoConnection(res.connection);
        notify('success', `Connected ${res.connection.label}`, `Model: ${res.connection.model}`);
      }
    });
  }, [notify]);

  // Support deep-link /items/:id route
  useEffect(() => {
    const match = window.location.pathname.match(/^\/items\/([^/]+)$/);
    if (match?.[1]) {
      void api
        .getItem(decodeURIComponent(match[1]))
        .then((res) => setSelectedItem(res.item))
        .catch(() => {
          // Ignore invalid item link
        });
    }
  }, []);

  const meQuery = useQuery({
    queryKey: ['me'],
    queryFn: () => api.getMe(),
    retry: false,
  });

  const healthQuery = useQuery({
    queryKey: ['health'],
    queryFn: () => api.getHealth(),
    staleTime: 30_000,
    refetchInterval: 60_000,
    retry: false,
  });

  const user = meQuery.data ?? null;

  const tradesQuery = useQuery({
    queryKey: ['trades', user?.id],
    queryFn: () => api.listTrades(),
    enabled: Boolean(user),
  });

  const pendingTradesCount =
    tradesQuery.data?.trades.filter((t) => t.status === 'pending' || t.status === 'accepted')
      .length ?? 0;

  function handleCycleTheme() {
    const order: ThemePreference[] = ['system', 'light', 'dark'];
    const next = order[(order.indexOf(theme) + 1) % order.length] ?? 'system';
    setTheme(next);
    applyTheme(next);
  }

  function handleSetTheme(next: ThemePreference) {
    setTheme(next);
    applyTheme(next);
  }

  function handleSaveByo(conn: ByoAiConnection | null) {
    saveByoConnection(conn);
    setByoConnection(conn);
    clearAiLastError();
  }

  function syncTraderUrl(traderId: string | null) {
    const url = new URL(window.location.href);
    if (traderId) {
      url.searchParams.set('trader', traderId);
      url.searchParams.delete('project');
      if (url.pathname.startsWith('/items/')) {
        url.pathname = '/';
      }
    } else {
      url.searchParams.delete('trader');
    }
    window.history.replaceState({}, '', `${url.pathname}${url.search}${url.hash}`);
  }

  function syncProjectUrl(projectId: string | null) {
    setInitialProjectId(projectId);
    const url = new URL(window.location.href);
    if (projectId) {
      url.searchParams.set('project', projectId);
      if (url.pathname.startsWith('/items/')) {
        url.pathname = '/';
      }
    } else {
      url.searchParams.delete('project');
    }
    window.history.replaceState({}, '', `${url.pathname}${url.search}${url.hash}`);
  }

  function handleSelectTab(tab: AppTab) {
    setActiveTab(tab);
    if (tab !== 'projects' && new URLSearchParams(window.location.search).has('project')) {
      syncProjectUrl(null);
    }
  }

  function handleSelectTrader(trader: TraderFilterRef) {
    setSelectedTrader(trader);
    setSelectedItem(null);
    setSelectedItemEditMode(false);
    setActiveTab('discover');
    syncTraderUrl(trader.id);
  }

  function handleClearTrader() {
    setSelectedTrader(null);
    syncTraderUrl(null);
  }

  async function handleSignOut() {
    try {
      await api.signOut();
      if (selectedTrader && user && selectedTrader.id === user.id) {
        handleClearTrader();
      }
      setActiveTab('discover');
      qc.setQueryData(['me'], null);
      qc.removeQueries({ queryKey: ['trades'] });
      void qc.invalidateQueries();
      notify('info', 'Signed out');
    } catch (err) {
      notify('error', 'Sign out failed', err instanceof Error ? err.message : undefined);
    }
  }

  function handleToggleQaMode(enabled: boolean) {
    saveQaMode(enabled);
    setQaMode(enabled);
    notify('info', enabled ? 'Optional QA Mode enabled' : 'QA Mode disabled');
  }

  function handleToggleExperiments(enabled: boolean) {
    saveExperimentsMode(enabled);
    setExperimentsMode(enabled);
    notify(
      'info',
      enabled ? 'Experiments UI enabled' : 'Switched to Regular UI',
      enabled
        ? 'Clearer Offers/Wants, My Listings hub, and Search-to-AI active.'
        : undefined
    );
  }

  function handleOpenCollab(tab: CollabTab) {
    setCollabTab(tab);
    setCollabOpen(true);
  }

  async function refreshUserAndData() {
    await qc.invalidateQueries({ queryKey: ['me'] });
    await qc.invalidateQueries({ queryKey: ['items'] });
    await qc.invalidateQueries({ queryKey: ['trades'] });
    await qc.invalidateQueries({ queryKey: ['projects'] });
  }

  function openList(mode: ListMode = 'quick', initialText?: string) {
    if (!user) {
      setAuthOpen(true);
      return;
    }
    setListMode(mode);
    const trimmed = initialText?.trim();
    if (mode === 'quick' && trimmed) {
      quickPromptSeqRef.current += 1;
      setQuickPromptReq({ id: quickPromptSeqRef.current, text: trimmed });
    }
    setActiveTab('list');
  }

  function openQuickListWithImages(files: File[], initialText?: string) {
    if (!user) {
      setAuthOpen(true);
      return;
    }
    if (files.length === 0) return;
    setListMode('quick');
    quickImagesSeqRef.current += 1;
    setQuickImagesReq({
      id: quickImagesSeqRef.current,
      files,
      text: initialText?.trim() || '',
    });
    setActiveTab('list');
  }

  return (
    <div className="min-h-dvh flex flex-col">
      <NavShell
        activeTab={activeTab}
        listMode={listMode}
        onSelectTab={handleSelectTab}
        user={user}
        byoConnection={byoConnection}
        platformAiProvider={healthQuery.data?.aiProvider ?? null}
        healthStatus={healthQuery.isError ? 'error' : healthQuery.isLoading ? 'loading' : 'ok'}
        isCheckingHealth={healthQuery.isFetching}
        onRefreshHealth={() => void healthQuery.refetch()}
        theme={theme}
        onCycleTheme={handleCycleTheme}
        onSetTheme={handleSetTheme}
        onOpenAuth={() => setAuthOpen(true)}
        onSignOut={() => void handleSignOut()}
        onOpenSingleList={() => openList('single')}
        onStartQuickList={(promptText) => openList('quick', promptText)}
        onStartQuickListWithImages={(files, promptText) => openQuickListWithImages(files, promptText)}
        onOpenConnectAi={() => setConnectAiOpen(true)}
        onOpenProfile={() => setProfileOpen(true)}
        pendingTradesCount={pendingTradesCount}
      />

      <main id="main-content" tabIndex={-1} className="mx-auto w-full max-w-7xl flex-1 px-4 sm:px-6 py-6 focus:outline-none">
        {activeTab === 'discover' ? (
          <DiscoverView
            user={user}
            experimentsMode={experimentsMode}
            selectedTrader={selectedTrader}
            onSelectTrader={handleSelectTrader}
            onClearTrader={handleClearTrader}
            onSelectItem={(item) => {
              setSelectedItemEditMode(false);
              setSelectedItem(item);
            }}
            onEditItem={(item) => {
              setSelectedItemEditMode(true);
              setSelectedItem(item);
            }}
            onFindMatches={(item) => {
              setMatchesItemId(item.id);
              setActiveTab('matches');
            }}
            onOpenCreateItem={() => openList('single')}
            onStartQuickList={(promptText) => openList('quick', promptText)}
            onRefineInQuickList={(item) => {
              setQuickListRefineItem(item);
              setListMode('quick');
              setActiveTab('list');
            }}
            onUserUpdated={refreshUserAndData}
            onNotify={notify}
          />
        ) : null}

        {activeTab === 'list' ? (
          <ListView
            mode={listMode}
            onChangeMode={setListMode}
            user={user}
            byoConnection={byoConnection}
            experimentsMode={experimentsMode}
            initialQuickPrompt={quickPromptReq}
            onConsumeInitialQuickPrompt={() => setQuickPromptReq(null)}
            initialQuickImages={quickImagesReq}
            onConsumeInitialQuickImages={() => setQuickImagesReq(null)}
            initialRefineItem={quickListRefineItem}
            onConsumeInitialRefineItem={() => setQuickListRefineItem(null)}
            onRequireAuth={() => setAuthOpen(true)}
            onUserUpdated={refreshUserAndData}
            onDone={() => {
              void qc.invalidateQueries({ queryKey: ['items'] });
              void qc.invalidateQueries({ queryKey: ['my-items-for-matches'] });
              void qc.invalidateQueries({ queryKey: ['projects'] });
              setActiveTab('discover');
            }}
            onNotify={notify}
          />
        ) : null}

        {activeTab === 'matches' ? (
          <MatchesView
            user={user}
            initialItemId={matchesItemId}
            byoConnection={byoConnection}
            qaMode={qaMode}
            onSelectTrader={handleSelectTrader}
            onSuggestTestCase={(draft) => {
              setPrefillTestCase(draft);
              setCollabTab('test');
              setCollabOpen(true);
            }}
            onOpenConnectAi={() => setConnectAiOpen(true)}
            onRequireAuth={() => setAuthOpen(true)}
            onUserUpdated={refreshUserAndData}
            onOpenCreateItem={() => openList('single')}
            onOpenQuickList={() => openList('quick')}
            onTradeCreated={() => {
              void qc.invalidateQueries({ queryKey: ['trades'] });
              setActiveTab('trades');
            }}
            onNotify={notify}
          />
        ) : null}

        {activeTab === 'projects' ? (
          <ProjectsView
            user={user}
            initialProjectId={initialProjectId}
            onSelectProject={syncProjectUrl}
            onSelectTrader={handleSelectTrader}
            onSelectItem={(item) => {
              setSelectedItemEditMode(false);
              setSelectedItem(item);
            }}
            onFindMatches={(item) => {
              setMatchesItemId(item.id);
              setActiveTab('matches');
            }}
            onOpenCreateItem={() => openList('single')}
            onOpenQuickList={() => openList('quick')}
            onRequireAuth={() => setAuthOpen(true)}
            onNotify={notify}
          />
        ) : null}

        {activeTab === 'trades' ? (
          <TradesView
            user={user}
            onSelectTrader={handleSelectTrader}
            onRequireAuth={() => setAuthOpen(true)}
            onNotify={notify}
          />
        ) : null}

        {activeTab === 'admin' ? <AdminView user={user} onNotify={notify} /> : null}
      </main>

      <CollabFooter
        qaMode={qaMode}
        experimentsMode={experimentsMode}
        onToggleExperiments={handleToggleExperiments}
        onOpenCollab={handleOpenCollab}
      />

      {/* Modals using native <dialog> */}
      <AuthModal
        open={authOpen}
        onClose={() => setAuthOpen(false)}
        onAuthenticated={refreshUserAndData}
        onNotify={notify}
      />

      <ConnectAIModal
        open={connectAiOpen}
        onClose={() => setConnectAiOpen(false)}
        connection={byoConnection}
        onSaveConnection={handleSaveByo}
        onNotify={notify}
      />

      <ItemDetailModal
        item={selectedItem}
        initialEdit={selectedItemEditMode}
        onClose={() => {
          setSelectedItem(null);
          setSelectedItemEditMode(false);
        }}
        user={user}
        experimentsMode={experimentsMode}
        onUserUpdated={refreshUserAndData}
        onFilterByTrader={handleSelectTrader}
        onOwnerBlocked={(ownerId) => {
          if (selectedTrader?.id === ownerId) {
            handleClearTrader();
          }
        }}
        onFindMatches={(item) => {
          setMatchesItemId(item.id);
          setActiveTab('matches');
        }}
        onRefineInQuickList={(item) => {
          setQuickListRefineItem(item);
          setListMode('quick');
          setActiveTab('list');
        }}
        onProposeTradeSuccess={() => {
          void qc.invalidateQueries({ queryKey: ['trades'] });
          setActiveTab('trades');
        }}
        onItemUpdated={(updated) => {
          setSelectedItem(updated);
          void qc.invalidateQueries({ queryKey: ['items'] });
          void qc.invalidateQueries({ queryKey: ['my-items-for-matches'] });
          void qc.invalidateQueries({ queryKey: ['trades'] });
          void qc.invalidateQueries({ queryKey: ['projects'] });
          void qc.invalidateQueries({ queryKey: ['project'] });
        }}
        onItemDeleted={() => {
          void qc.invalidateQueries({ queryKey: ['items'] });
          void qc.invalidateQueries({ queryKey: ['projects'] });
          void qc.invalidateQueries({ queryKey: ['project'] });
        }}
        onNotify={notify}
      />

      <ProfileModal
        open={profileOpen}
        onClose={() => setProfileOpen(false)}
        user={user}
        onUserUpdated={refreshUserAndData}
        onNotify={notify}
      />

      <OpenCollabModal
        open={collabOpen}
        activeTab={collabTab}
        onSelectTab={setCollabTab}
        onClose={() => setCollabOpen(false)}
        user={user}
        qaMode={qaMode}
        onToggleQaMode={handleToggleQaMode}
        prefillTestCase={prefillTestCase}
        onClearPrefill={() => setPrefillTestCase(null)}
        onRequireAuth={() => setAuthOpen(true)}
        onNotify={notify}
      />

      <ToastContainer
        toasts={toasts}
        onDismiss={(id) => setToasts((p) => p.filter((t) => t.id !== id))}
      />
    </div>
  );
}
