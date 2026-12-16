import { useCallback, useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { NavShell, type AppTab } from './components/NavShell';
import { CollabFooter } from './components/CollabFooter';
import { ToastContainer, type ToastMessage } from './components/ToastContainer';
import { AdminView } from './features/AdminView';
import { AuthModal } from './features/AuthModal';
import { ConnectAIModal } from './features/ConnectAIModal';
import { CreateItemModal } from './features/CreateItemModal';
import { DiscoverView } from './features/DiscoverView';
import { ItemDetailModal } from './features/ItemDetailModal';
import { MatchesView } from './features/MatchesView';
import {
  OpenCollabModal,
  type CollabTab,
  type TestCaseDraft,
} from './features/OpenCollabModal';
import { ProfileModal } from './features/ProfileModal';
import { ProjectsView } from './features/ProjectsView';
import { QuickListView } from './features/QuickListView';
import { TradesView } from './features/TradesView';
import { api, type ItemDTO } from './lib/api';
import { clearAiLastError } from './lib/ai-activity';
import { consumeOAuthCallback } from './lib/byo-ai/oauth';
import { getStoredByoConnection, saveByoConnection } from './lib/byo-ai/runtime';
import type { ByoAiConnection } from './lib/byo-ai/types';
import { getStoredQaMode, saveQaMode } from './lib/qa-mode';
import { applyTheme, getStoredTheme, type ThemePreference } from './lib/theme';

export function App() {
  const qc = useQueryClient();
  const [activeTab, setActiveTab] = useState<AppTab>('discover');
  const [theme, setTheme] = useState<ThemePreference>(() => getStoredTheme());
  const [byoConnection, setByoConnection] = useState<ByoAiConnection | null>(() =>
    getStoredByoConnection()
  );

  const [authOpen, setAuthOpen] = useState(false);
  const [connectAiOpen, setConnectAiOpen] = useState(false);
  const [createItemOpen, setCreateItemOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const [selectedItem, setSelectedItem] = useState<ItemDTO | null>(null);
  const [matchesItemId, setMatchesItemId] = useState<string | null>(null);
  const [collabOpen, setCollabOpen] = useState(false);
  const [collabTab, setCollabTab] = useState<CollabTab>('design');
  const [qaMode, setQaMode] = useState<boolean>(() => getStoredQaMode());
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

  async function handleSignOut() {
    try {
      await api.signOut();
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

  return (
    <div className="min-h-dvh flex flex-col">
      <NavShell
        activeTab={activeTab}
        onSelectTab={setActiveTab}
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
        onOpenCreateItem={() => (user ? setCreateItemOpen(true) : setAuthOpen(true))}
        onOpenConnectAi={() => setConnectAiOpen(true)}
        onOpenProfile={() => setProfileOpen(true)}
        pendingTradesCount={pendingTradesCount}
      />

      <main id="main-content" tabIndex={-1} className="mx-auto w-full max-w-7xl flex-1 px-4 sm:px-6 py-6 focus:outline-none">
        {activeTab === 'discover' ? (
          <DiscoverView
            user={user}
            onSelectItem={setSelectedItem}
            onFindMatches={(item) => {
              setMatchesItemId(item.id);
              setActiveTab('matches');
            }}
            onOpenCreateItem={() => (user ? setCreateItemOpen(true) : setAuthOpen(true))}
          />
        ) : null}

        {activeTab === 'quick-list' ? (
          <QuickListView
            user={user}
            byoConnection={byoConnection}
            onRequireAuth={() => setAuthOpen(true)}
            onOpenCreateItem={() => (user ? setCreateItemOpen(true) : setAuthOpen(true))}
            onCommitted={() => {
              void qc.invalidateQueries({ queryKey: ['items'] });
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
            onSuggestTestCase={(draft) => {
              setPrefillTestCase(draft);
              setCollabTab('test');
              setCollabOpen(true);
            }}
            onOpenConnectAi={() => setConnectAiOpen(true)}
            onRequireAuth={() => setAuthOpen(true)}
            onOpenCreateItem={() => (user ? setCreateItemOpen(true) : setAuthOpen(true))}
            onOpenQuickList={() => setActiveTab('quick-list')}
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
            onRequireAuth={() => setAuthOpen(true)}
            onNotify={notify}
          />
        ) : null}

        {activeTab === 'trades' ? (
          <TradesView
            user={user}
            onRequireAuth={() => setAuthOpen(true)}
            onNotify={notify}
          />
        ) : null}

        {activeTab === 'admin' ? <AdminView user={user} onNotify={notify} /> : null}
      </main>

      <CollabFooter
        qaMode={qaMode}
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

      <CreateItemModal
        open={createItemOpen}
        onClose={() => setCreateItemOpen(false)}
        user={user}
        onCreated={() => {
          void qc.invalidateQueries({ queryKey: ['items'] });
          void qc.invalidateQueries({ queryKey: ['my-items-for-matches'] });
        }}
        onSwitchToQuickList={() => {
          setCreateItemOpen(false);
          setActiveTab('quick-list');
        }}
        onNotify={notify}
      />

      <ItemDetailModal
        item={selectedItem}
        onClose={() => setSelectedItem(null)}
        user={user}
        onFindMatches={(item) => {
          setMatchesItemId(item.id);
          setActiveTab('matches');
        }}
        onProposeTradeSuccess={() => {
          void qc.invalidateQueries({ queryKey: ['trades'] });
          setActiveTab('trades');
        }}
        onItemDeleted={() => {
          void qc.invalidateQueries({ queryKey: ['items'] });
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
