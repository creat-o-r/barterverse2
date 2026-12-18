import { useCallback, useEffect, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { parseRoomKey, type CommsRoomScope } from '../core/comms/types';
import type { RealtimeEvent } from '../core/domain/types';
import { CommsDrawer, type ActiveCommsRoom } from './components/CommsDrawer';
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
import { api, type ItemDTO } from './lib/api';
import { clearAiLastError } from './lib/ai-activity';
import { consumeOAuthCallback } from './lib/byo-ai/oauth';
import { getStoredByoConnection, saveByoConnection } from './lib/byo-ai/runtime';
import type { ByoAiConnection } from './lib/byo-ai/types';
import { getStoredExperimentsMode, saveExperimentsMode } from './lib/experiments';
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
  const [selectedItem, setSelectedItem] = useState<ItemDTO | null>(null);
  const [quickListRefineItem, setQuickListRefineItem] = useState<ItemDTO | null>(null);
  const [matchesItemId, setMatchesItemId] = useState<string | null>(null);
  const [collabOpen, setCollabOpen] = useState(false);
  const [collabTab, setCollabTab] = useState<CollabTab>('design');
  const [qaMode, setQaMode] = useState<boolean>(() => getStoredQaMode());
  const [experimentsMode, setExperimentsMode] = useState<boolean>(() => getStoredExperimentsMode());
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

  const commsInboxQuery = useQuery({
    queryKey: ['comms-inbox', user?.id],
    queryFn: () => api.getCommsInbox(),
    enabled: Boolean(user && experimentsMode),
    staleTime: 15_000,
  });

  const pendingTradesCount =
    tradesQuery.data?.trades.filter((t) => t.status === 'pending' || t.status === 'accepted')
      .length ?? 0;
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

  function handleToggleExperiments(enabled: boolean) {
    saveExperimentsMode(enabled);
    setExperimentsMode(enabled);
    if (!enabled) {
      setCommsOpen(false);
    }
    notify(
      'info',
      enabled ? 'Experiments UI enabled' : 'Switched to Regular UI',
      enabled
        ? 'Embedded Messages, Q&A, Pool Lounges, Action Cards, and Search-to-AI active.'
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
        onOpenProfile={() => setProfileOpen(true)}
        experimentsMode={experimentsMode}
        pendingTradesCount={pendingTradesCount}
        unreadCommsCount={unreadCommsCount}
        onOpenComms={() => {
          setActiveCommsRoom(null);
          setCommsOpen(true);
        }}
      />

      <main id="main-content" tabIndex={-1} className="mx-auto w-full max-w-7xl flex-1 px-4 sm:px-6 py-6 focus:outline-none">
        {activeTab === 'discover' ? (
          <DiscoverView
            user={user}
            experimentsMode={experimentsMode}
            onSelectItem={setSelectedItem}
            onAskItem={(item) => openCommsRoom('item', item.id, `Q&A: ${item.name}`)}
            onMessageRemoteItem={(remote) => void startFederatedChat(remote.id, remote.name)}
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
            experimentsMode={experimentsMode}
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
            onOpenCreateItem={() => openList('single')}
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
            initialProjectId={selectedProjectId}
            onConsumeInitialProjectId={() => setSelectedProjectId(null)}
            onOpenItem={(itemId) => {
              void api.getItem(itemId).then((r) => setSelectedItem(r.item)).catch(() => undefined);
            }}
            onOpenTrade={(tradeOfferId) => {
              setSelectedTradeId(tradeOfferId);
              setActiveTab('trades');
            }}
            onRequireAuth={() => setAuthOpen(true)}
            onNotify={notify}
          />
        ) : null}

        {activeTab === 'trades' ? (
          <TradesView
            user={user}
            experimentsMode={experimentsMode}
            initialTradeId={selectedTradeId}
            onConsumeInitialTradeId={() => setSelectedTradeId(null)}
            onOpenItem={(itemId) => {
              void api.getItem(itemId).then((r) => setSelectedItem(r.item)).catch(() => undefined);
            }}
            onOpenTrade={(tradeOfferId) => setSelectedTradeId(tradeOfferId)}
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
        onRequireAuth={() => setAuthOpen(true)}
        onMessageTrader={(targetUserId, contextItemId) => {
          setSelectedItem(null);
          void startDirectMessage(targetUserId, contextItemId);
        }}
        onOpenTrade={(tradeOfferId) => {
          setSelectedItem(null);
          setSelectedTradeId(tradeOfferId);
          setActiveTab('trades');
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
        experimentsMode={experimentsMode}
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
            void api.getItem(itemId).then((r) => setSelectedItem(r.item)).catch(() => undefined);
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
