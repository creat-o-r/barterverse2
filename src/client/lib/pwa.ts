import { useCallback, useEffect, useRef, useState } from 'react';

interface BeforeInstallPromptEvent extends Event {
  readonly platforms?: string[];
  readonly userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
  prompt(): Promise<void>;
}

const DISMISS_STORAGE_KEY = 'bv_install_banner_dismissed_at';
const DISMISS_COOLDOWN_MS = 7 * 24 * 60 * 60 * 1000;

export function detectStandaloneMode(): boolean {
  if (typeof window === 'undefined') return false;
  const matchStandalone = window.matchMedia?.('(display-mode: standalone)').matches ?? false;
  const nav = window.navigator as Navigator & { standalone?: boolean };
  return matchStandalone || nav.standalone === true;
}

export function detectIosSafari(): boolean {
  if (typeof window === 'undefined') return false;
  const ua = window.navigator.userAgent || '';
  const isIos =
    /iPad|iPhone|iPod/.test(ua) ||
    (window.navigator.platform === 'MacIntel' && window.navigator.maxTouchPoints > 1);
  if (!isIos) return false;
  const isOtherBrowser = /CriOS|FxiOS|OPiOS|EdgiOS/.test(ua);
  return !isOtherBrowser;
}

function isBannerDismissedRecently(): boolean {
  try {
    const raw = localStorage.getItem(DISMISS_STORAGE_KEY);
    if (!raw) return false;
    const ts = Number(raw);
    if (!Number.isFinite(ts)) return false;
    return Date.now() - ts < DISMISS_COOLDOWN_MS;
  } catch {
    return false;
  }
}

export async function registerServiceWorker(): Promise<ServiceWorkerRegistration | null> {
  if (typeof window === 'undefined' || !('serviceWorker' in navigator)) {
    return null;
  }
  try {
    return await navigator.serviceWorker.register('/sw.js', { scope: '/' });
  } catch {
    return null;
  }
}

export interface PwaInstallState {
  isStandalone: boolean;
  isIosSafari: boolean;
  canPromptInstall: boolean;
  needsIosInstallGuide: boolean;
  showInstallBanner: boolean;
  iosGuideOpen: boolean;
  updateAvailable: boolean;
  openIosGuide: () => void;
  closeIosGuide: () => void;
  dismissInstallBanner: () => void;
  promptInstall: () => Promise<'accepted' | 'dismissed' | 'ios_guide' | 'unavailable'>;
  applyUpdate: () => void;
}

export function usePwaInstall(options?: {
  onSwMessage?: (data: {
    type?: string;
    url?: string;
    notificationId?: string | null;
    unreadCount?: number;
  }) => void;
}): PwaInstallState {
  const [isStandalone, setIsStandalone] = useState<boolean>(() => detectStandaloneMode());
  const [isIosSafari] = useState<boolean>(() => detectIosSafari());
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [bannerDismissed, setBannerDismissed] = useState<boolean>(() => isBannerDismissedRecently());
  const [iosGuideOpen, setIosGuideOpen] = useState(false);
  const [waitingWorker, setWaitingWorker] = useState<ServiceWorker | null>(null);
  const onSwMessageRef = useRef(options?.onSwMessage);
  onSwMessageRef.current = options?.onSwMessage;

  useEffect(() => {
    let active = true;
    void registerServiceWorker().then((reg) => {
      if (!active || !reg) return;
      if (reg.waiting && navigator.serviceWorker.controller) {
        setWaitingWorker(reg.waiting);
      }
      reg.addEventListener('updatefound', () => {
        const installing = reg.installing;
        if (!installing) return;
        installing.addEventListener('statechange', () => {
          if (installing.state === 'installed' && navigator.serviceWorker.controller) {
            setWaitingWorker(installing);
          }
        });
      });
    });

    const handleMessage = (event: MessageEvent) => {
      if (event.data && typeof event.data === 'object') {
        onSwMessageRef.current?.(
          event.data as {
            type?: string;
            url?: string;
            notificationId?: string | null;
            unreadCount?: number;
          }
        );
      }
    };

    const handleControllerChange = () => {
      setWaitingWorker(null);
    };

    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.addEventListener('message', handleMessage);
      navigator.serviceWorker.addEventListener('controllerchange', handleControllerChange);
    }

    return () => {
      active = false;
      if ('serviceWorker' in navigator) {
        navigator.serviceWorker.removeEventListener('message', handleMessage);
        navigator.serviceWorker.removeEventListener('controllerchange', handleControllerChange);
      }
    };
  }, []);

  useEffect(() => {
    const media = window.matchMedia?.('(display-mode: standalone)');
    const syncStandalone = () => setIsStandalone(detectStandaloneMode());
    syncStandalone();
    media?.addEventListener?.('change', syncStandalone);

    const handleBeforeInstallPrompt = (e: Event) => {
      e.preventDefault();
      setDeferredPrompt(e as BeforeInstallPromptEvent);
    };

    const handleAppInstalled = () => {
      setDeferredPrompt(null);
      setIsStandalone(true);
      setIosGuideOpen(false);
    };

    window.addEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
    window.addEventListener('appinstalled', handleAppInstalled);

    return () => {
      media?.removeEventListener?.('change', syncStandalone);
      window.removeEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
      window.removeEventListener('appinstalled', handleAppInstalled);
    };
  }, []);

  const dismissInstallBanner = useCallback(() => {
    setBannerDismissed(true);
    try {
      localStorage.setItem(DISMISS_STORAGE_KEY, String(Date.now()));
    } catch {
      // Ignore storage access errors
    }
  }, []);

  const promptInstall = useCallback(async () => {
    if (isStandalone) return 'unavailable';
    if (deferredPrompt) {
      await deferredPrompt.prompt();
      const choice = await deferredPrompt.userChoice;
      if (choice.outcome === 'accepted') {
        setDeferredPrompt(null);
      }
      return choice.outcome;
    }
    if (isIosSafari) {
      setIosGuideOpen(true);
      return 'ios_guide';
    }
    return 'unavailable';
  }, [deferredPrompt, isIosSafari, isStandalone]);

  const applyUpdate = useCallback(() => {
    if (!waitingWorker) return;
    waitingWorker.postMessage({ type: 'SKIP_WAITING' });
    window.location.reload();
  }, [waitingWorker]);

  const canPromptInstall = !isStandalone && deferredPrompt !== null;
  const needsIosInstallGuide = !isStandalone && isIosSafari && deferredPrompt === null;
  const showInstallBanner = !bannerDismissed && (canPromptInstall || needsIosInstallGuide);

  return {
    isStandalone,
    isIosSafari,
    canPromptInstall,
    needsIosInstallGuide,
    showInstallBanner,
    iosGuideOpen,
    updateAvailable: waitingWorker !== null,
    openIosGuide: () => setIosGuideOpen(true),
    closeIosGuide: () => setIosGuideOpen(false),
    dismissInstallBanner,
    promptInstall,
    applyUpdate,
  };
}
