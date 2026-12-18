import { useCallback, useEffect, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { NavShell, type AppTab } from './components/NavShell';
import { CollabFooter } from './components/CollabFooter';
import { InstallAppBanner } from './components/InstallAppBanner';
import { MobileBottomNav } from './components/MobileBottomNav';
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
import { ProfileModal, type ProfileSection } from './features/ProfileModal';
import { ProjectsView } from './features/ProjectsView';
import { TradesView } from './features/TradesView';
import { api, type ItemDTO } from './lib/api';
import { clearAiLastError } from './lib/ai-activity';
import { consumeOAuthCallback } from './lib/byo-ai/oauth';
import { getStoredByoConnection, saveByoConnection } from './lib/byo-ai/runtime';
import type { ByoAiConnection } from './lib/byo-ai/types';
import { getStoredExperimentsMode, saveExperimentsMode } from './lib/experiments';
import { syncAppBadge, usePushNotifications } from './lib/notifications';
import { usePwaInstall } from './lib/pwa';
import { getStoredQaMode, saveQaMode } from './lib/qa-mode';
import { applyTheme, getStoredTheme, type ThemePreference } from './lib/theme';

export function App() {
  const qc = useQueryClient();
  const [activeTab, setActiveTab] = useState<AppTab>('discover');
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
  const [profileSection, setProfileSection] = useState<ProfileSection>('profile');
  const [selectedItem, setSelectedItem] = useState<ItemDTO | null>(null);
  const [quickListRefineItem, setQuickListRefineItem] = useState<ItemDTO | null>(null);
  const [matchesItemId, setMatchesItemId] = useState<string | null>(null);
  const [targetTradeId, setTargetTradeId] = useState<string | null>(null);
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

  // Support deep-link /items/:id route and query params (?tab=trades&tradeId=...)
  const navigateToAppUrl = useCallback((rawUrl: string) => {
    try {
      const parsed = new URL(rawUrl, window.location.origin);
      const itemMatch = parsed.pathname.match(/^\/items\/([^/]+)$/);
      if (itemMatch?.[1]) {
        void api
          .getItem(decodeURIComponent(itemMatch[1]))
          .then((res) => setSelectedItem(res.item))
          .catch(() => {
            // Ignore invalid item link
          });
      }

      const tabParam = parsed.searchParams.get('tab');
      const modeParam = parsed.searchParams.get('mode');
      const tradeIdParam = parsed.searchParams.get('tradeId');
      const itemIdParam = parsed.searchParams.get('itemId');

      if (tradeIdParam) {
        setTargetTradeId(tradeIdParam);
      }
      if (itemIdParam) {
        setMatchesItemId(itemIdParam);
      }
      if (modeParam === 'single' || modeParam === 'quick') {
        setListMode(modeParam);
      }
      if (
        tabParam === 'discover' ||
        tabParam === 'list' ||
        tabParam === 'matches' ||
        tabParam === 'projects' ||
        tabParam === 'trades' ||
        tabParam === 'admin'
      ) {
        setActiveTab(tabParam);
      } else if (tradeIdParam) {
        setActiveTab('trades');
      }
    } catch {
      // Ignore malformed deep link
    }
  }, []);

  useEffect(() => {
    navigateToAppUrl(window.location.href);
  }, [navigateToAppUrl]);

  const pwa = usePwaInstall({
    onSwMessage: (msg) => {
      if (msg.type === 'PUSH_RECEIVED') {
        void qc.invalidateQueries({ queryKey: ['notifications'] });
        void qc.invalidateQueries({ queryKey: ['trades'] });
        if (typeof msg.unreadCount === 'number') {
          syncAppBadge(msg.unreadCount);
        }
      } else if (msg.type === 'NAVIGATE_NOTIFICATION') {
        if (msg.notificationId) {
          void api
            .markNotificationRead(msg.notificationId)
            .then(() => qc.invalidateQueries({ queryKey: ['notifications'] }))
            .catch(() => undefined);
        }
        if (msg.url) {
          navigateToAppUrl(msg.url);
        }
      }
    },
  });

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

  const notificationsQuery = useQuery({
    queryKey: ['notifications', user?.id],
    queryFn: () => api.listNotifications(),
    enabled: Boolean(user),
    refetchInterval: 30_000,
    retry: false,
  });

  const pushState = usePushNotifications({ user, onNotify: notify });

  const notifications = notificationsQuery.data?.notifications ?? [];
  const unreadNotificationsCount = notificationsQuery.data?.unreadCount ?? 0;

  useEffect(() => {
    if (!user) {
      syncAppBadge(0);
      return;
    }
    syncAppBadge(unreadNotificationsCount);
  }, [user, unreadNotificationsCount]);

  useEffect(() => {
    if (!user) return;
    const refreshNotifications = () => {
      if (document.visibilityState === 'visible') {
        void qc.invalidateQueries({ queryKey: ['notifications', user.id] });
      }
    };
    window.addEventListener('focus', refreshNotifications);
    document.addEventListener('visibilitychange', refreshNotifications);
    return () => {
      window.removeEventListener('focus', refreshNotifications);
      document.removeEventListener('visibilitychange', refreshNotifications);
    };
  }, [user, qc]);

  const pendingTradesCount =
    tradesQuery.data?.trades.filter((t) => t.status === 'pending' || t.status === 'accepted')
      .length ?? 0;
  const effectiveQaMode = experimentsMode && qaMode;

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
      qc.removeQueries({ queryKey: ['notifications'] });
      qc.removeQueries({ queryKey: ['push-subscriptions'] });
      syncAppBadge(0);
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
    if (!enabled) {
      setCollabOpen(false);
    }
    notify(
      'info',
      enabled ? 'Experiments UI enabled' : 'Switched to Regular UI',
      enabled
        ? 'Open Lab (Co-Design, Roles, Test Lab, Network), clearer Offers/Wants, My Listings hub, and Search-to-AI active.'
        : undefined
    );
  }

  function handleOpenCollab(tab: CollabTab) {
    if (!experimentsMode) return;
    setCollabTab(tab);
    setCollabOpen(true);
  }

  function openProfile(section: ProfileSection = 'profile') {
    setProfileSection(section);
    setProfileOpen(true);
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

  async function handleMarkNotificationRead(id: string) {
    try {
      const res = await api.markNotificationRead(id);
      syncAppBadge(res.unreadCount);
      await qc.invalidateQueries({ queryKey: ['notifications'] });
    } catch {
      // Ignore transient read mark failure
    }
  }

  async function handleMarkAllNotificationsRead() {
    try {
      await api.markAllNotificationsRead();
      syncAppBadge(0);
      await qc.invalidateQueries({ queryKey: ['notifications'] });
    } catch {
      // Ignore transient read mark failure
    }
  }

  return (
    <div className="min-h-dvh flex flex-col">
      <NavShell
        activeTab={activeTab}
        listMode={listMode}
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
        onOpenSingleList={() => openList('single')}
        onStartQuickList={(promptText) => openList('quick', promptText)}
        onStartQuickListWithImages={(files, promptText) => openQuickListWithImages(files, promptText)}
        onOpenConnectAi={() => setConnectAiOpen(true)}
        onOpenProfile={openProfile}
        pendingTradesCount={pendingTradesCount}
        notifications={notifications}
        unreadNotificationsCount={unreadNotificationsCount}
        notificationPermission={pushState.permission}
        isPushSubscribed={pushState.isDeviceSubscribed}
        isIosSafariNotInstalled={pushState.isIosSafariNotInstalled}
        pushBusy={pushState.busy}
        onMarkNotificationRead={(id) => void handleMarkNotificationRead(id)}
        onMarkAllNotificationsRead={() => void handleMarkAllNotificationsRead()}
        onNavigateNotification={(url) => navigateToAppUrl(url)}
        onEnablePush={() => void pushState.enablePush()}
        onOpenIosGuide={pwa.openIosGuide}
        canInstallApp={pwa.canPromptInstall || pwa.needsIosInstallGuide}
        onInstallApp={() => void pwa.promptInstall()}
      />

      <InstallAppBanner pwa={pwa} />

      <main id="main-content" tabIndex={-1} className="mx-auto w-full max-w-7xl flex-1 px-4 sm:px-6 py-6 pb-24 sm:pb-6 focus:outline-none">
        {activeTab === 'discover' ? (
          <DiscoverView
            user={user}
            experimentsMode={experimentsMode}
            onSelectItem={setSelectedItem}
            onFindMatches={(item) => {
              setMatchesItemId(item.id);
              setActiveTab('matches');
            }}
            onOpenCreateItem={() => openList('single')}
            onOpenProfile={openProfile}
            onStartQuickList={(promptText) => openList('quick', promptText)}
            onRefineInQuickList={(item) => {
              setQuickListRefineItem(item);
              setListMode('quick');
              setActiveTab('list');
            }}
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
            onOpenLocations={() => openProfile('locations')}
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
            qaMode={effectiveQaMode}
            onSuggestTestCase={(draft) => {
              if (!experimentsMode) return;
              setPrefillTestCase(draft);
              setCollabTab('test');
              setCollabOpen(true);
            }}
            onOpenConnectAi={() => setConnectAiOpen(true)}
            onOpenProfile={openProfile}
            onRequireAuth={() => setAuthOpen(true)}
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
            onRequireAuth={() => setAuthOpen(true)}
            onNotify={notify}
          />
        ) : null}

        {activeTab === 'trades' ? (
          <TradesView
            user={user}
            initialTradeId={targetTradeId}
            onConsumeInitialTradeId={() => setTargetTradeId(null)}
            onRequireAuth={() => setAuthOpen(true)}
            onNotify={notify}
          />
        ) : null}

        {activeTab === 'admin' ? <AdminView user={user} onNotify={notify} /> : null}
      </main>

      <CollabFooter
        qaMode={effectiveQaMode}
        experimentsMode={experimentsMode}
        onToggleExperiments={handleToggleExperiments}
        onOpenCollab={handleOpenCollab}
      />

      <MobileBottomNav
        activeTab={activeTab}
        pendingTradesCount={pendingTradesCount}
        onSelectTab={setActiveTab}
        onOpenList={() => openList('quick')}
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
        onClose={() => setSelectedItem(null)}
        user={user}
        experimentsMode={experimentsMode}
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
        initialSection={profileSection}
        onUserUpdated={refreshUserAndData}
        onNotify={notify}
        theme={theme}
        onSetTheme={handleSetTheme}
        byoConnection={byoConnection}
        platformAiProvider={healthQuery.data?.aiProvider ?? null}
        onOpenConnectAi={() => {
          setProfileOpen(false);
          setConnectAiOpen(true);
        }}
        pushState={pushState}
        pwaState={pwa}
      />

      <OpenCollabModal
        open={experimentsMode && collabOpen}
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
