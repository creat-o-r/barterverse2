import { useCallback, useEffect, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { parseRoomKey, type CommsRoomScope } from '../core/comms/types';
import type { ItemIntent, RealtimeEvent } from '../core/domain/types';
import { AddWantPromptBanner } from './components/AddWantPromptBanner';
import { CommsDrawer, type ActiveCommsRoom } from './components/CommsDrawer';
import { NavShell, type AppTab } from './components/NavShell';
import { CollabFooter } from './components/CollabFooter';
import { InstallAppBanner } from './components/InstallAppBanner';
import { MobileBottomNav } from './components/MobileBottomNav';
import { ToastContainer, type ToastMessage } from './components/ToastContainer';
import { AdminView } from './features/AdminView';
import { AuthModal } from './features/AuthModal';
import { ConnectAIModal } from './features/ConnectAIModal';
import { DiscoverView } from './features/DiscoverView';
import { HelpInfoModal } from './features/HelpInfoModal';
import { ItemDetailModal } from './features/ItemDetailModal';
import {
  ListView,
  type ListMode,
  type QuickListImagesRequest,
  type QuickListPromptRequest,
  type QuickListSessionState,
} from './features/ListView';
import { MatchesView } from './features/MatchesView';
import { MakeOfferModal } from './features/MakeOfferModal';
import {
  OpenCollabModal,
  type CollabTab,
  type TestCaseDraft,
} from './features/OpenCollabModal';
import { ProfileModal, type ProfileSection } from './features/ProfileModal';
import { ProjectsView } from './features/ProjectsView';
import { TradesView } from './features/TradesView';
import { api, type ItemDTO, type TraderFilterRef } from './lib/api';
import { clearAiLastError, type AiActivityKind } from './lib/ai-activity';
import { consumeOAuthCallback } from './lib/byo-ai/oauth';
import { getStoredByoConnection, saveByoConnection } from './lib/byo-ai/runtime';
import type { ByoAiConnection } from './lib/byo-ai/types';
import {
  getStoredExperimentsMode,
  getStoredOfferLabelExperiment,
  saveExperimentsMode,
  saveOfferLabelExperiment,
  type OfferLabelExperiment,
} from './lib/experiments';
import { syncAppBadge, usePushNotifications } from './lib/notifications';
import { usePwaInstall } from './lib/pwa';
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
  const singleIntentSeqRef = useRef(0);
  const [singleIntentReq, setSingleIntentReq] = useState<{ id: number; intent: ItemIntent } | null>(
    null
  );
  const [postPublishWantPrompt, setPostPublishWantPrompt] = useState<{
    offerNames: string[];
    offerId?: string;
  } | null>(null);
  const [theme, setTheme] = useState<ThemePreference>(() => getStoredTheme());
  const [byoConnection, setByoConnection] = useState<ByoAiConnection | null>(() =>
    getStoredByoConnection()
  );

  const [authOpen, setAuthOpen] = useState(false);
  const [connectAiOpen, setConnectAiOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const [profileSection, setProfileSection] = useState<ProfileSection>('profile');
  const [selectedItem, setSelectedItem] = useState<ItemDTO | null>(null);
  const [selectedItemEditMode, setSelectedItemEditMode] = useState(false);
  const [offerTargetItem, setOfferTargetItem] = useState<ItemDTO | null>(null);
  const [pendingOfferItem, setPendingOfferItem] = useState<ItemDTO | null>(null);
  const [selectedTrader, setSelectedTrader] = useState<TraderFilterRef | null>(() => {
    const id = new URLSearchParams(window.location.search).get('trader')?.trim();
    return id ? { id } : null;
  });
  const [quickListRefineItem, setQuickListRefineItem] = useState<ItemDTO | null>(null);
  const [quickListSession, setQuickListSession] = useState<QuickListSessionState>({
    busy: false,
    draftCount: 0,
    hasPendingImages: false,
  });
  const [matchesItemId, setMatchesItemId] = useState<string | null>(null);
  const [targetTradeId, setTargetTradeId] = useState<string | null>(null);
  const [collabOpen, setCollabOpen] = useState(false);
  const [collabTab, setCollabTab] = useState<CollabTab>('design');
  const [infoOpen, setInfoOpen] = useState(false);
  const [qaMode, setQaMode] = useState<boolean>(() => getStoredQaMode());
  const [experimentsMode, setExperimentsMode] = useState<boolean>(() => getStoredExperimentsMode());
  const [offerLabelExperiment, setOfferLabelExperiment] = useState<OfferLabelExperiment>(() =>
    getStoredOfferLabelExperiment()
  );
  const [prefillTestCase, setPrefillTestCase] = useState<TestCaseDraft | null>(null);
  const [toasts, setToasts] = useState<ToastMessage[]>([]);
  const [commsOpen, setCommsOpen] = useState(false);
  const [activeCommsRoom, setActiveCommsRoom] = useState<ActiveCommsRoom | null>(null);
  const [selectedTradeId, setSelectedTradeId] = useState<string | null>(null);
  const [selectedProjectId, setSelectedProjectId] = useState<string | null>(null);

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
      const helpParam = parsed.searchParams.get('help');

      if (parsed.searchParams.has('help') && helpParam !== '0' && helpParam !== 'false') {
        setInfoOpen(true);
      }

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

  const openItemDetail = useCallback((item: ItemDTO, opts?: { edit?: boolean }) => {
    setSelectedItemEditMode(Boolean(opts?.edit));
    setSelectedItem(item);
    const targetPath = `/items/${encodeURIComponent(item.id)}`;
    if (window.location.pathname !== targetPath) {
      window.history.pushState({ itemId: item.id }, '', targetPath);
    }
  }, []);

  const closeItemDetail = useCallback(() => {
    setSelectedItem(null);
    setSelectedItemEditMode(false);
    if (window.location.pathname.startsWith('/items/')) {
      const target = selectedTrader ? `/?trader=${encodeURIComponent(selectedTrader.id)}` : '/';
      window.history.replaceState({}, '', target);
    }
  }, [selectedTrader]);

  useEffect(() => {
    const handlePopState = () => {
      const match = window.location.pathname.match(/^\/items\/([^/]+)$/);
      if (!match?.[1]) {
        setSelectedItem(null);
        return;
      }
      void api
        .getItem(decodeURIComponent(match[1]))
        .then((res) => setSelectedItem(res.item))
        .catch(() => setSelectedItem(null));
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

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

  useEffect(() => {
    if (!user || !pendingOfferItem) return;
    if (pendingOfferItem.ownerId !== user.id) {
      setOfferTargetItem(pendingOfferItem);
    }
    setPendingOfferItem(null);
  }, [user, pendingOfferItem]);

  const handleOpenMakeOffer = useCallback(
    (item: ItemDTO) => {
      if (!user) {
        setPendingOfferItem(item);
        setAuthOpen(true);
        return;
      }
      if (user.id === item.ownerId) {
        openItemDetail(item);
        return;
      }
      setOfferTargetItem(item);
    },
    [user, openItemDetail]
  );

  const tradesQuery = useQuery({
    queryKey: ['trades', user?.id],
    queryFn: () => api.listTrades(),
    enabled: Boolean(user),
  });

  const commsInboxQuery = useQuery({
    queryKey: ['comms-inbox', user?.id],
    queryFn: () => api.getCommsInbox(),
    enabled: Boolean(user && experimentsMode),
    staleTime: 15_000,
  });

  const unreadCommsCount = experimentsMode ? (commsInboxQuery.data?.totalUnread ?? 0) : 0;

  // Support /?comms=scope:entityId deep links in Experiments mode
  useEffect(() => {
    if (!experimentsMode) return;
    const params = new URLSearchParams(window.location.search);
    const rawComms = params.get('comms');
    if (rawComms) {
      const parsed = parseRoomKey(rawComms);
      if (parsed) {
        setActiveCommsRoom({ scope: parsed.scope, entityId: parsed.entityId });
        setCommsOpen(true);
      }
    }
  }, [experimentsMode]);

  // Live /ws/inbox updates for unread counts & cross-room notifications
  useEffect(() => {
    if (!user || !experimentsMode) return;
    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const wsUrl = `${proto}//${window.location.host}/ws/inbox`;
    let closed = false;
    try {
      const ws = new WebSocket(wsUrl);
      ws.onmessage = (evt) => {
        if (closed) return;
        try {
          const payload = JSON.parse(String(evt.data)) as RealtimeEvent;
          if (payload.type === 'inbox_event') {
            void qc.invalidateQueries({ queryKey: ['comms-inbox'] });
            const currentlyViewing =
              commsOpen &&
              activeCommsRoom &&
              `${activeCommsRoom.scope}:${activeCommsRoom.entityId}` === payload.roomKey;
            if (!currentlyViewing) {
              notify('info', payload.title, `${payload.senderName}: ${payload.preview}`);
            }
          }
        } catch {
          // Ignore malformed WS events
        }
      };
      return () => {
        closed = true;
        ws.close();
      };
    } catch {
      return undefined;
    }
  }, [user, experimentsMode, qc, notify, commsOpen, activeCommsRoom]);

  const openCommsRoom = useCallback(
    (scope: CommsRoomScope, entityId: string, title?: string) => {
      if (!user) {
        setAuthOpen(true);
        return;
      }
      setActiveCommsRoom({ scope, entityId, title });
      setCommsOpen(true);
    },
    [user]
  );

  const startDirectMessage = useCallback(
    async (targetUserId: string, contextItemId?: string | null) => {
      if (!user) {
        setAuthOpen(true);
        return;
      }
      try {
        const res = await api.startDm({ targetUserId, contextItemId });
        void qc.invalidateQueries({ queryKey: ['comms-inbox'] });
        setActiveCommsRoom({
          scope: 'dm',
          entityId: res.room.entityId,
          title: res.room.title,
        });
        setCommsOpen(true);
      } catch (err) {
        notify('error', 'Could not open message thread', err instanceof Error ? err.message : undefined);
      }
    },
    [user, qc, notify]
  );

  const startFederatedChat = useCallback(
    async (remoteItemId: string, remoteName: string) => {
      if (!user) {
        setAuthOpen(true);
        return;
      }
      try {
        const res = await api.sendFederatedMessage({
          remoteItemId,
          body: `Hi! I'm interested in "${remoteName}" and would love to discuss a swap.`,
        });
        void qc.invalidateQueries({ queryKey: ['comms-inbox'] });
        setActiveCommsRoom({
          scope: 'federated',
          entityId: res.room.entityId,
          title: res.room.title,
        });
        setCommsOpen(true);
        if (!res.delivered && res.deliveryError) {
          notify('info', 'Inquiry saved locally', `Peer node unreachable right now: ${res.deliveryError}`);
        } else {
          notify('success', 'Inquiry sent to peer community!');
        }
      } catch (err) {
        notify('error', 'Could not message community trader', err instanceof Error ? err.message : undefined);
      }
    },
    [user, qc, notify]
  );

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
    if (tab === 'discover' && selectedTrader && user && selectedTrader.id === user.id) {
      handleClearTrader();
    }
    if (tab !== 'projects' && new URLSearchParams(window.location.search).has('project')) {
      syncProjectUrl(null);
    }
  }

  function handleOpenMyListings() {
    if (!user) return;
    handleSelectTrader({
      id: user.id,
      name: user.name,
      ratingAvg: user.ratingAvg,
      tradesCompleted: user.tradesCompleted,
    });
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
      setQuickListSession({ busy: false, draftCount: 0, hasPendingImages: false });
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

  function handleChangeOfferLabelExperiment(variant: OfferLabelExperiment) {
    saveOfferLabelExperiment(variant);
    setOfferLabelExperiment(variant);
  }

  function handleToggleExperiments(enabled: boolean) {
    saveExperimentsMode(enabled);
    setExperimentsMode(enabled);
    if (!enabled) {
      setCommsOpen(false);
      setCollabOpen(false);
    }
    notify(
      'info',
      enabled ? 'Experiments UI enabled' : 'Switched to Regular UI',
      enabled
        ? 'Open Lab (Co-Design, Roles, Test Lab, Network), Embedded Messages/Q&A/Pool Lounges/Action Cards, My Listings hub, and Search-to-AI active.'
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

  function openAiSettings() {
    if (user) {
      openProfile('ai');
    } else {
      setConnectAiOpen(true);
    }
  }

  async function refreshUserAndData() {
    await qc.invalidateQueries({ queryKey: ['me'] });
    await qc.invalidateQueries({ queryKey: ['items'] });
    await qc.invalidateQueries({ queryKey: ['my-drafts'] });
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

  function openSingleListWithIntent(intent: ItemIntent) {
    if (!user) {
      setAuthOpen(true);
      return;
    }
    singleIntentSeqRef.current += 1;
    setSingleIntentReq({ id: singleIntentSeqRef.current, intent });
    setPostPublishWantPrompt(null);
    setListMode('single');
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

  function handleOpenAiActivityTarget(kind: AiActivityKind) {
    if (kind === 'quick_list') {
      openList('quick');
    } else if (kind === 'deep_rerank' || kind === 'explain') {
      setActiveTab('matches');
    } else if (kind === 'negotiate') {
      setActiveTab('trades');
    }
  }

  useEffect(() => {
    setQuickListSession({ busy: false, draftCount: 0, hasPendingImages: false });
  }, [user?.id]);

  const keepQuickListMounted = Boolean(
    user &&
      (quickListSession.busy ||
        quickListSession.draftCount > 0 ||
        quickListSession.hasPendingImages)
  );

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
        quickListSession={quickListSession}
        onOpenAiActivityTarget={handleOpenAiActivityTarget}
        onOpenConnectAi={openAiSettings}
        onOpenProfile={openProfile}
        onOpenMyListings={handleOpenMyListings}
        experimentsMode={experimentsMode}
        pendingTradesCount={pendingTradesCount}
        unreadCommsCount={unreadCommsCount}
        onOpenComms={() => {
          setActiveCommsRoom(null);
          setCommsOpen(true);
        }}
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
          <>
            {user && postPublishWantPrompt ? (
              <AddWantPromptBanner
                user={user}
                offerNames={postPublishWantPrompt.offerNames}
                offerId={postPublishWantPrompt.offerId}
                onWantCreated={() => {
                  void qc.invalidateQueries({ queryKey: ['items'] });
                  void qc.invalidateQueries({ queryKey: ['my-items-for-matches'] });
                  void qc.invalidateQueries({ queryKey: ['my-quick-list-items'] });
                }}
                onOpenWantForm={() => openSingleListWithIntent('want')}
                onOpenQuickListWants={(prefill) => {
                  setPostPublishWantPrompt(null);
                  openList('quick', prefill);
                }}
                onViewMatches={(itemId) => {
                  setPostPublishWantPrompt(null);
                  if (itemId) setMatchesItemId(itemId);
                  setActiveTab('matches');
                }}
                onDismiss={() => setPostPublishWantPrompt(null)}
                onNotify={notify}
              />
            ) : null}
            <DiscoverView
            user={user}
            experimentsMode={experimentsMode}
            offerLabelVariant={offerLabelExperiment}
            onChangeOfferLabelVariant={handleChangeOfferLabelExperiment}
            selectedTrader={selectedTrader}
            onSelectTrader={handleSelectTrader}
            onClearTrader={handleClearTrader}
            onSelectItem={(item) => openItemDetail(item)}
            onEditItem={(item) => openItemDetail(item, { edit: true })}
            onMakeOffer={handleOpenMakeOffer}
            onAskItem={(item) => openCommsRoom('item', item.id, `Q&A: ${item.name}`)}
            onMessageRemoteItem={(remote) => void startFederatedChat(remote.id, remote.name)}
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
            onUserUpdated={refreshUserAndData}
            onNotify={notify}
          />
          </>
        ) : null}

        {activeTab === 'list' || keepQuickListMounted ? (
          <div hidden={activeTab !== 'list'}>
            <ListView
              key={user?.id ?? 'anon'}
              mode={listMode}
              onChangeMode={setListMode}
              user={user}
              byoConnection={byoConnection}
              experimentsMode={experimentsMode}
              isQuickListActive={activeTab === 'list' && listMode === 'quick'}
              keepQuickListMounted={keepQuickListMounted}
              onQuickListSessionChange={setQuickListSession}
              initialQuickPrompt={quickPromptReq}
              onConsumeInitialQuickPrompt={() => setQuickPromptReq(null)}
              initialQuickImages={quickImagesReq}
              onConsumeInitialQuickImages={() => setQuickImagesReq(null)}
              initialRefineItem={quickListRefineItem}
              onConsumeInitialRefineItem={() => setQuickListRefineItem(null)}
              initialSingleIntent={singleIntentReq}
              onConsumeInitialSingleIntent={() => setSingleIntentReq(null)}
              onRequireAuth={() => setAuthOpen(true)}
              onUserUpdated={refreshUserAndData}
              onOpenLocations={() => openProfile('locations')}
              onSavedDraft={() => {
                void qc.invalidateQueries({ queryKey: ['my-drafts'] });
                void qc.invalidateQueries({ queryKey: ['items'] });
                void qc.invalidateQueries({ queryKey: ['my-quick-list-items'] });
              }}
              onDone={(publishedItems) => {
                void qc.invalidateQueries({ queryKey: ['items'] });
                void qc.invalidateQueries({ queryKey: ['my-drafts'] });
                void qc.invalidateQueries({ queryKey: ['my-items-for-matches'] });
                void qc.invalidateQueries({ queryKey: ['projects'] });
                const publishedOffers = (publishedItems ?? []).filter(
                  (it) => it.intent === 'offer_trade' && it.status === 'available'
                );
                const publishedWants = (publishedItems ?? []).filter((it) => it.intent === 'want');
                if (publishedOffers.length > 0 && publishedWants.length === 0) {
                  setPostPublishWantPrompt({
                    offerNames: publishedOffers.map((o) => o.name),
                    offerId: publishedOffers[0]?.id,
                  });
                } else {
                  setPostPublishWantPrompt(null);
                }
                setActiveTab('discover');
              }}
              onNotify={notify}
            />
          </div>
        ) : null}

        {activeTab === 'matches' ? (
          <MatchesView
            user={user}
            experimentsMode={experimentsMode}
            initialItemId={matchesItemId}
            byoConnection={byoConnection}
            qaMode={effectiveQaMode}
            onSelectTrader={handleSelectTrader}
            onSuggestTestCase={(draft) => {
              if (!experimentsMode) return;
              setPrefillTestCase(draft);
              setCollabTab('test');
              setCollabOpen(true);
            }}
            onOpenConnectAi={openAiSettings}
            onOpenProfile={openProfile}
            onRequireAuth={() => setAuthOpen(true)}
            onUserUpdated={refreshUserAndData}
            onOpenCreateItem={() => openList('single')}
            onOpenAddWant={() => openSingleListWithIntent('want')}
            onOpenQuickList={() => openList('quick')}
            onTradeCreated={() => {
              void qc.invalidateQueries({ queryKey: ['trades'] });
              setActiveTab('trades');
            }}
            onMessageTrader={(targetUserId, contextItemId) =>
              void startDirectMessage(targetUserId, contextItemId)
            }
            onNotify={notify}
          />
        ) : null}

        {activeTab === 'projects' ? (
          <ProjectsView
            user={user}
            experimentsMode={experimentsMode}
            initialProjectId={selectedProjectId ?? initialProjectId}
            onConsumeInitialProjectId={() => setSelectedProjectId(null)}
            onSelectProject={syncProjectUrl}
            onSelectTrader={handleSelectTrader}
            onSelectItem={(item) => openItemDetail(item)}
            onMakeOffer={handleOpenMakeOffer}
            onOpenItem={(itemId) => {
              void api.getItem(itemId).then((r) => openItemDetail(r.item)).catch(() => undefined);
            }}
            onOpenTrade={(tradeOfferId) => {
              setSelectedTradeId(tradeOfferId);
              setActiveTab('trades');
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
            experimentsMode={experimentsMode}
            initialTradeId={selectedTradeId ?? targetTradeId}
            onConsumeInitialTradeId={() => {
              setSelectedTradeId(null);
              setTargetTradeId(null);
            }}
            onOpenItem={(itemId) => {
              void api.getItem(itemId).then((r) => openItemDetail(r.item)).catch(() => undefined);
            }}
            onOpenTrade={(tradeOfferId) => setSelectedTradeId(tradeOfferId)}
            onSelectTrader={handleSelectTrader}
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
        onOpenInfo={() => setInfoOpen(true)}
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
        onClose={() => {
          setAuthOpen(false);
          if (!qc.getQueryData(['me'])) {
            setPendingOfferItem(null);
          }
        }}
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
        onClose={closeItemDetail}
        user={user}
        experimentsMode={experimentsMode}
        onSelectItem={(next) => openItemDetail(next)}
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
        onProposeTradeSuccess={(tradeId) => {
          void qc.invalidateQueries({ queryKey: ['trades'] });
          void qc.invalidateQueries({ queryKey: ['items'] });
          if (tradeId) setSelectedTradeId(tradeId);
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
        onRequireAuth={() => {
          closeItemDetail();
          setAuthOpen(true);
        }}
        onOpenCreateItem={() => {
          closeItemDetail();
          openList('single');
        }}
        onAddWantListing={() => {
          closeItemDetail();
          openSingleListWithIntent('want');
        }}
        onMessageTrader={(targetUserId, contextItemId) => {
          closeItemDetail();
          void startDirectMessage(targetUserId, contextItemId);
        }}
        onOpenTrade={(tradeOfferId) => {
          closeItemDetail();
          setSelectedTradeId(tradeOfferId);
          setActiveTab('trades');
        }}
        onNotify={notify}
      />

      <MakeOfferModal
        item={offerTargetItem}
        user={user}
        onClose={() => setOfferTargetItem(null)}
        onViewDetails={(it) => {
          setOfferTargetItem(null);
          openItemDetail(it);
        }}
        onOfferSuccess={(tradeId) => {
          void qc.invalidateQueries({ queryKey: ['trades'] });
          void qc.invalidateQueries({ queryKey: ['items'] });
          if (tradeId) setSelectedTradeId(tradeId);
          setActiveTab('trades');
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
        onSaveByoConnection={handleSaveByo}
        pushState={pushState}
        pwaState={pwa}
      />

      <OpenCollabModal
        open={experimentsMode && collabOpen}
        activeTab={collabTab}
        onSelectTab={setCollabTab}
        onClose={() => setCollabOpen(false)}
        user={user}
        experimentsMode={experimentsMode}
        offerLabelVariant={offerLabelExperiment}
        onChangeOfferLabelVariant={handleChangeOfferLabelExperiment}
        qaMode={qaMode}
        onToggleQaMode={handleToggleQaMode}
        prefillTestCase={prefillTestCase}
        onClearPrefill={() => setPrefillTestCase(null)}
        onRequireAuth={() => setAuthOpen(true)}
        onDiscussEntry={(entry) => {
          setCollabOpen(false);
          openCommsRoom('collab', entry.id, `Open Lab: ${entry.title}`);
        }}
        onNotify={notify}
      />

      <HelpInfoModal
        open={infoOpen}
        onClose={() => setInfoOpen(false)}
        userSignedIn={Boolean(user)}
        onOpenQuickList={() => {
          setInfoOpen(false);
          openList('quick');
        }}
        onOpenMatches={() => {
          setInfoOpen(false);
          setActiveTab('matches');
        }}
      />

      {experimentsMode ? (
        <CommsDrawer
          open={commsOpen}
          onClose={() => setCommsOpen(false)}
          user={user}
          activeRoom={activeCommsRoom}
          onSelectRoom={setActiveCommsRoom}
          onRequireAuth={() => {
            setCommsOpen(false);
            setAuthOpen(true);
          }}
          onOpenItem={(itemId) => {
            void api.getItem(itemId).then((r) => openItemDetail(r.item)).catch(() => undefined);
          }}
          onOpenTrade={(tradeOfferId) => {
            setSelectedTradeId(tradeOfferId);
            setActiveTab('trades');
          }}
          onOpenProject={(projectId) => {
            setSelectedProjectId(projectId);
            setActiveTab('projects');
          }}
          onNotify={notify}
        />
      ) : null}

      <ToastContainer
        toasts={toasts}
        onDismiss={(id) => setToasts((p) => p.filter((t) => t.id !== id))}
      />
    </div>
  );
}
