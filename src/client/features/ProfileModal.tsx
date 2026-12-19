import { useEffect, useMemo, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Bell,
  BellOff,
  BellRing,
  Brain,
  CheckCircle2,
  Compass,
  Download,
  Loader2,
  LocateFixed,
  MapPin,
  Monitor,
  Moon,
  Palette,
  Pencil,
  Plus,
  Search,
  Send,
  ShieldCheck,
  SlidersHorizontal,
  Smartphone,
  Star,
  Sun,
  Trash2,
} from 'lucide-react';
import {
  DEFAULT_NOTIFICATION_PREFERENCES,
  DELIVERY_METHODS,
  MOTIVATIONS,
  TRADE_TIMINGS,
  USER_PRIVACIES,
  type DeliveryMethod,
  type Motivation,
  type NotificationPreferences,
  type PushSubscriptionSummaryDTO,
  type TradeTiming,
  type UserPrivacy,
} from '../../core/domain/types';
import { MaxDistanceControl } from '../components/MaxDistanceControl';
import { ModalDialog } from '../components/ModalDialog';
import { TrustBadge } from '../components/TrustBadge';
import { ByoAiSettingsPanel } from './ConnectAIModal';
import { api, type UserProfileDTO } from '../lib/api';
import type { ByoAiConnection } from '../lib/byo-ai/types';
import {
  findNearestCuratedPlace,
  formatApproxCoords,
  isValidLatLng,
  LOCATION_LABEL_PRESETS,
  mergePlaceSuggestions,
  parseCoordinateInput,
  roundPrivacyCoords,
  searchCuratedPlaces,
  type PlaceSuggestion,
} from '../lib/locations';
import type { ThemePreference } from '../lib/theme';

export type ProfileSection = 'profile' | 'locations' | 'notifications' | 'appearance' | 'ai';

const THEME_OPTIONS: Array<{ id: ThemePreference; label: string; icon: typeof Monitor }> = [
  { id: 'system', label: 'System', icon: Monitor },
  { id: 'light', label: 'Light', icon: Sun },
  { id: 'dark', label: 'Dark', icon: Moon },
];

interface ProfileModalProps {
  open: boolean;
  onClose: () => void;
  user: UserProfileDTO | null;
  initialSection?: ProfileSection;
  onUserUpdated: () => Promise<void> | void;
  onNotify: (tone: 'success' | 'error' | 'info', title: string, detail?: string) => void;
  theme?: ThemePreference;
  onSetTheme?: (pref: ThemePreference) => void;
  byoConnection?: ByoAiConnection | null;
  platformAiProvider?: string | null;
  onSaveByoConnection?: (conn: ByoAiConnection | null) => void;
  onOpenConnectAi?: () => void;
  pushState?: {
    permission: NotificationPermission;
    isDeviceSubscribed: boolean;
    isIosSafariNotInstalled: boolean;
    pushSupportedOnServer: boolean;
    subscriptions: PushSubscriptionSummaryDTO[];
    busy: boolean;
    enablePush: () => Promise<void>;
    disablePush: () => Promise<void>;
    removeSubscription: (id: string) => Promise<void>;
    sendTest: () => Promise<void>;
  };
  pwaState?: {
    isStandalone: boolean;
    canPromptInstall: boolean;
    needsIosInstallGuide: boolean;
    promptInstall: () => Promise<unknown>;
  };
}

const TRADE_TIMING_COPY: Record<TradeTiming, { label: string; description: string }> = {
  simultaneous: {
    label: 'Simultaneous — swap at the same time',
    description:
      'Prefer exchanging together (e.g., in-person meetup). Slightly lowers ranking with Staged-only traders.',
  },
  staged: {
    label: 'Staged — sequential / staggered handoff',
    description:
      'Prefer one side delivering first (e.g., staggered shipping or services over time). Slightly lowers ranking with Simultaneous-only traders.',
  },
  flexible: {
    label: 'Flexible — same time or staggered',
    description: 'Open to either simultaneous swaps or staggered handoffs. Never lowers match ranking.',
  },
};

export function ProfileModal({
  open,
  onClose,
  user,
  initialSection = 'profile',
  onUserUpdated,
  onNotify,
  theme = 'system',
  onSetTheme,
  byoConnection,
  platformAiProvider,
  onSaveByoConnection,
  onOpenConnectAi,
  pushState,
  pwaState,
}: ProfileModalProps) {
  const qc = useQueryClient();
  const profileSectionRef = useRef<HTMLDivElement>(null);
  const locationsSectionRef = useRef<HTMLDivElement>(null);
  const notificationsSectionRef = useRef<HTMLDivElement>(null);
  const appearanceSectionRef = useRef<HTMLDivElement>(null);
  const aiSectionRef = useRef<HTMLDivElement>(null);
  const [showByoConfig, setShowByoConfig] = useState(false);

  const [alias, setAlias] = useState('');
  const [bio, setBio] = useState('');
  const [privacy, setPrivacy] = useState<UserPrivacy>('public');
  const [motivations, setMotivations] = useState<Motivation[]>([]);
  const [tradeTiming, setTradeTiming] = useState<TradeTiming>('flexible');
  const [openToThirdParty, setOpenToThirdParty] = useState(true);
  const [openToChainDelivery, setOpenToChainDelivery] = useState(false);
  const [minMatchScore, setMinMatchScore] = useState(0.4);
  const [locationSensitive, setLocationSensitive] = useState(true);
  const [maxDistanceKm, setMaxDistanceKm] = useState(25);
  const [deliveryMethods, setDeliveryMethods] = useState<DeliveryMethod[]>(['public_meetup']);
  const [notifPrefs, setNotifPrefs] = useState<NotificationPreferences>(
    DEFAULT_NOTIFICATION_PREFERENCES
  );
  const [saving, setSaving] = useState(false);

  // Add location form
  const [locLabel, setLocLabel] = useState('');
  const [locArea, setLocArea] = useState('');
  const [locLat, setLocLat] = useState('');
  const [locLng, setLocLng] = useState('');
  const [locMakeDefault, setLocMakeDefault] = useState(false);
  const [locQuery, setLocQuery] = useState('');
  const [remoteSuggestions, setRemoteSuggestions] = useState<PlaceSuggestion[]>([]);
  const [searchingPlaces, setSearchingPlaces] = useState(false);
  const [locatingGps, setLocatingGps] = useState(false);
  const [locStatusMsg, setLocStatusMsg] = useState('');
  const [locError, setLocError] = useState('');
  const [savingLocation, setSavingLocation] = useState(false);

  // Edit existing saved location
  const [editingLocId, setEditingLocId] = useState<string | null>(null);
  const [editLocLabel, setEditLocLabel] = useState('');
  const [editLocArea, setEditLocArea] = useState('');
  const [editLocLat, setEditLocLat] = useState('');
  const [editLocLng, setEditLocLng] = useState('');

  useEffect(() => {
    if (!user || !open) return;
    setAlias(user.name);
    setBio(user.bio ?? '');
    setPrivacy(user.privacy);
    setMotivations(user.preferences.motivations ?? []);
    setTradeTiming(user.preferences.tradeTiming ?? 'flexible');
    setOpenToThirdParty(user.preferences.openToThirdParty ?? true);
    setOpenToChainDelivery(user.preferences.openToChainDelivery ?? false);
    setMinMatchScore(user.preferences.minMatchScore ?? 0.4);
    setLocationSensitive(user.logisticsPreferences.locationSensitive ?? true);
    setMaxDistanceKm(user.logisticsPreferences.maxDistanceKm ?? 25);
    setDeliveryMethods(user.logisticsPreferences.defaultDeliveryMethods ?? ['public_meetup']);
    setNotifPrefs({
      ...DEFAULT_NOTIFICATION_PREFERENCES,
      ...(user.preferences.notifications ?? {}),
    });
    setLocMakeDefault((user.locations?.length ?? 0) === 0);
    setLocError('');
    setLocStatusMsg('');
  }, [user, open]);

  useEffect(() => {
    if (!open) return;
    setShowByoConfig(initialSection === 'ai');
    if (initialSection === 'profile') return;
    const raf = requestAnimationFrame(() => {
      const target =
        initialSection === 'locations'
          ? locationsSectionRef.current
          : initialSection === 'appearance'
            ? appearanceSectionRef.current
            : initialSection === 'ai'
              ? aiSectionRef.current
              : notificationsSectionRef.current;
      target?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
    return () => cancelAnimationFrame(raf);
  }, [open, initialSection]);

  useEffect(() => {
    if (!open) return;
    const q = locQuery.trim();
    if (q.length < 3 || parseCoordinateInput(q)) {
      setRemoteSuggestions([]);
      setSearchingPlaces(false);
      return;
    }
    let cancelled = false;
    setSearchingPlaces(true);
    const timer = setTimeout(() => {
      void api
        .searchPlaces(q)
        .then((res) => {
          if (cancelled) return;
          setRemoteSuggestions(
            (res.results ?? []).map((r) => ({
              ...r,
              source: 'geocoder' as const,
            }))
          );
        })
        .catch(() => {
          if (!cancelled) setRemoteSuggestions([]);
        })
        .finally(() => {
          if (!cancelled) setSearchingPlaces(false);
        });
    }, 280);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [locQuery, open]);

  const parsedQueryCoords = useMemo(() => parseCoordinateInput(locQuery), [locQuery]);
  const placeSuggestions = useMemo(() => {
    if (!locQuery.trim() || parsedQueryCoords) return [];
    const curated = searchCuratedPlaces(locQuery);
    return mergePlaceSuggestions(curated, remoteSuggestions);
  }, [locQuery, parsedQueryCoords, remoteSuggestions]);

  const healthQuery = useQuery({
    queryKey: ['health'],
    queryFn: () => api.getHealth(),
    enabled: open,
    staleTime: 60_000,
    retry: false,
  });

  const locationsQuery = useQuery({
    queryKey: ['my-locations', user?.id],
    queryFn: () => api.getLocations(),
    enabled: Boolean(user && open),
  });

  const blocksQuery = useQuery({
    queryKey: ['my-blocks', user?.id],
    queryFn: () => api.getBlocks(),
    enabled: Boolean(user && open),
  });

  if (!user) {
    return (
      <ModalDialog open={false} onClose={onClose} title="Profile">
        <div />
      </ModalDialog>
    );
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      await api.updateMe({
        alias: alias.trim(),
        bio: bio.trim(),
        privacy,
        preferences: {
          motivations,
          tradeTiming,
          openToThirdParty,
          openToChainDelivery,
          minMatchScore,
          notifications: notifPrefs,
        },
        logisticsPreferences: {
          locationSensitive,
          maxDistanceKm,
          defaultDeliveryMethods: deliveryMethods,
        },
      });
      await onUserUpdated();
      onNotify('success', 'Profile & preferences saved');
      onClose();
    } catch (err) {
      onNotify('error', 'Update failed', err instanceof Error ? err.message : undefined);
    } finally {
      setSaving(false);
    }
  }

  async function handleSaveNotificationPrefs() {
    setSaving(true);
    try {
      await api.updateMe({
        preferences: {
          notifications: notifPrefs,
        },
      });
      await onUserUpdated();
      onNotify('success', 'Notification preferences saved');
    } catch (err) {
      onNotify('error', 'Could not save alert settings', err instanceof Error ? err.message : undefined);
    } finally {
      setSaving(false);
    }
  }

  async function handleVerifyDev() {
    setSaving(true);
    try {
      const res = await api.verifyDev();
      await onUserUpdated();
      if (res.verificationEmailSent) {
        onNotify('info', 'Verification email sent', 'Check your inbox to verify your email address.');
      } else {
        onNotify('success', 'Email confirmed', 'You are ready to propose and accept trades.');
      }
    } catch (err) {
      onNotify('error', 'Verification failed', err instanceof Error ? err.message : undefined);
    } finally {
      setSaving(false);
    }
  }

  function handleUseEditGps() {
    if (locatingGps) return;
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      onNotify('info', 'Geolocation unavailable in this browser');
      return;
    }
    setLocatingGps(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setEditLocLat(pos.coords.latitude.toFixed(5));
        setEditLocLng(pos.coords.longitude.toFixed(5));
        setLocatingGps(false);
      },
      (err) => {
        setLocatingGps(false);
        onNotify('error', 'Could not get current location', err.message);
      },
      { enableHighAccuracy: false, timeout: 8000 }
    );
  }

  function parseOptionalCoords(latStr: string, lngStr: string): { ok: true; lat: number | null; lng: number | null } | { ok: false; error: string } {
    const la = latStr.trim();
    const ln = lngStr.trim();
    if (!la && !ln) return { ok: true, lat: null, lng: null };
    if (!la || !ln) return { ok: false, error: 'Enter both latitude and longitude, or leave both blank.' };
    const latNum = Number(la);
    const lngNum = Number(ln);
    if (!Number.isFinite(latNum) || !Number.isFinite(lngNum) || latNum < -90 || latNum > 90 || lngNum < -180 || lngNum > 180) {
      return { ok: false, error: 'Coordinates must be valid lat (-90..90) and lng (-180..180).' };
    }
    return { ok: true, lat: latNum, lng: lngNum };
  }

  async function handleUseMyLocation() {
    if (locatingGps) return;
    if (typeof navigator === 'undefined' || !('geolocation' in navigator)) {
      setLocError('Browser location is not available. Search your city or expand exact coordinates below.');
      return;
    }
    setLocatingGps(true);
    setLocError('');
    setLocStatusMsg('Getting approximate neighborhood location…');

    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const rounded = roundPrivacyCoords(pos.coords.latitude, pos.coords.longitude, 2);
        setLocLat(String(rounded.lat));
        setLocLng(String(rounded.lng));
        void api
          .reverseGeocode(rounded.lat, rounded.lng)
          .then((res) => {
            if (res.displayArea && res.displayArea !== 'My Neighborhood') {
              setLocArea(res.displayArea);
              setLocStatusMsg(`Located ${res.displayArea} (rounded to ${formatApproxCoords(rounded.lat, rounded.lng)})`);
              return;
            }
            const nearest = findNearestCuratedPlace(rounded.lat, rounded.lng);
            const fallbackArea = nearest?.displayArea ?? res.displayArea ?? 'My Neighborhood';
            setLocArea(fallbackArea);
            setLocStatusMsg(`Located ${fallbackArea} (rounded to ${formatApproxCoords(rounded.lat, rounded.lng)})`);
          })
          .catch(() => {
            const nearest = findNearestCuratedPlace(rounded.lat, rounded.lng);
            const fallbackArea = nearest?.displayArea ?? 'My Neighborhood';
            setLocArea(fallbackArea);
            setLocStatusMsg(`Located ${fallbackArea} (${formatApproxCoords(rounded.lat, rounded.lng)})`);
          })
          .finally(() => {
            setLocatingGps(false);
          });
      },
      (geoErr) => {
        setLocatingGps(false);
        setLocStatusMsg('');
        setLocError(
          geoErr.code === geoErr.PERMISSION_DENIED
            ? 'Location permission was declined. Search your city/neighborhood instead.'
            : 'Could not determine current location. Search your city/neighborhood instead.'
        );
      },
      { enableHighAccuracy: false, timeout: 8000, maximumAge: 120_000 }
    );
  }

  function handleSelectPlace(place: PlaceSuggestion) {
    setLocArea(place.displayArea);
    setLocLat(String(place.lat));
    setLocLng(String(place.lng));
    setLocQuery('');
    setRemoteSuggestions([]);
    setLocError('');
    setLocStatusMsg(
      `Selected ${place.displayArea} (${formatApproxCoords(place.lat, place.lng)})`
    );
    if (!locLabel.trim()) {
      setLocLabel('Home');
    }
  }

  async function handleUsePastedCoords() {
    if (!parsedQueryCoords) return;
    const { lat, lng } = parsedQueryCoords;
    setLocLat(String(lat));
    setLocLng(String(lng));
    setLocQuery('');
    setLocError('');
    setLocStatusMsg(`Coordinates set to ${formatApproxCoords(lat, lng)}`);
    if (!locArea.trim()) {
      try {
        const res = await api.reverseGeocode(lat, lng);
        const nearest = findNearestCuratedPlace(lat, lng);
        const area =
          res.displayArea && res.displayArea !== 'My Neighborhood'
            ? res.displayArea
            : nearest?.displayArea ?? res.displayArea;
        if (area) setLocArea((prev) => (prev.trim() ? prev : area));
      } catch {
        const nearest = findNearestCuratedPlace(lat, lng);
        if (nearest) setLocArea((prev) => (prev.trim() ? prev : nearest.displayArea));
      }
    }
  }

  async function handleSetDefaultLocation(locId: string) {
    try {
      await api.updateLocation(locId, { isDefault: true });
      await qc.invalidateQueries({ queryKey: ['my-locations'] });
      await onUserUpdated();
      onNotify('success', 'Default location updated');
    } catch (err) {
      onNotify('error', 'Could not set default location', err instanceof Error ? err.message : undefined);
    }
  }

  async function handleAddLocation(e: React.FormEvent) {
    e.preventDefault();
    setLocError('');
    const label = locLabel.trim();
    const displayArea = locArea.trim();
    if (!label) {
      setLocError('Give this location a short label (e.g. Home, Work, Studio).');
      return;
    }
    if (!displayArea) {
      setLocError('Enter or search a neighborhood or city.');
      return;
    }
    const lat = Number(locLat);
    const lng = Number(locLng);
    if (!locLat.trim() || !locLng.trim() || !isValidLatLng(lat, lng)) {
      setLocError(
        'Pick a city from Search, click "Use My Location", paste coordinates, or expand "Edit exact coordinates".'
      );
      return;
    }
    setSavingLocation(true);
    try {
      const shouldDefault = locMakeDefault || (locationsQuery.data?.locations.length ?? 0) === 0;
      await api.createLocation({
        label,
        displayArea,
        lat,
        lng,
        isDefault: shouldDefault,
      });
      setLocLabel('');
      setLocArea('');
      setLocLat('');
      setLocLng('');
      setLocQuery('');
      setLocMakeDefault(false);
      setLocStatusMsg(`Saved "${label}" in ${displayArea}.`);
      await qc.invalidateQueries({ queryKey: ['my-locations'] });
      await onUserUpdated();
      onNotify('success', 'Saved location added', displayArea);
    } catch (err) {
      onNotify('error', 'Could not add location', err instanceof Error ? err.message : undefined);
    } finally {
      setSavingLocation(false);
    }
  }

  async function handleSaveEditLocation(e: React.FormEvent, id: string) {
    e.preventDefault();
    if (!editLocLabel.trim() || !editLocArea.trim()) return;
    const coords = parseOptionalCoords(editLocLat, editLocLng);
    if (!coords.ok) {
      onNotify('error', coords.error);
      return;
    }
    try {
      await api.updateLocation(id, {
        label: editLocLabel.trim(),
        displayArea: editLocArea.trim(),
        lat: coords.lat,
        lng: coords.lng,
      });
      setEditingLocId(null);
      await qc.invalidateQueries({ queryKey: ['my-locations'] });
      await onUserUpdated();
      onNotify('success', 'Saved location updated');
    } catch (err) {
      onNotify('error', 'Could not update location', err instanceof Error ? err.message : undefined);
    }
  }

  const locations = locationsQuery.data?.locations ?? user.locations ?? [];
  const blocks = blocksQuery.data?.blocks ?? [];
  const parsedFormLat = Number(locLat);
  const parsedFormLng = Number(locLng);
  const hasResolvedCoords =
    Boolean(locLat.trim() && locLng.trim()) && isValidLatLng(parsedFormLat, parsedFormLng);

  function jumpToSection(section: ProfileSection) {
    if (section === 'ai') {
      setShowByoConfig(true);
    }
    const target =
      section === 'profile'
        ? profileSectionRef.current
        : section === 'locations'
          ? locationsSectionRef.current
          : section === 'appearance'
            ? appearanceSectionRef.current
            : section === 'ai'
              ? aiSectionRef.current
              : notificationsSectionRef.current;
    requestAnimationFrame(() => {
      target?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
  }

  return (
    <ModalDialog
      open={open}
      onClose={onClose}
      title="Trader Profile & Settings"
      subtitle={`${user.email} · role: ${user.role}`}
      size="lg"
    >
      <div className="space-y-6">
        {/* Quick section jump bar */}
        <div
          role="navigation"
          aria-label="Profile sections"
          data-testid="profile-section-nav"
          className="flex flex-wrap items-center gap-1.5 rounded-xl border border-[var(--border-default)] bg-[var(--bg-subtle)]/65 p-1.5"
        >
          <button
            type="button"
            onClick={() => jumpToSection('profile')}
            className="bv-btn bv-btn-ghost text-xs py-1 px-2.5"
          >
            <SlidersHorizontal className="w-3.5 h-3.5 text-[var(--brand-primary)]" aria-hidden="true" />
            <span>Profile &amp; Matching</span>
          </button>
          <button
            type="button"
            onClick={() => jumpToSection('locations')}
            className="bv-btn bv-btn-ghost text-xs py-1 px-2.5"
          >
            <MapPin className="w-3.5 h-3.5 text-[var(--brand-primary)]" aria-hidden="true" />
            <span>Locations ({locations.length})</span>
          </button>
          <button
            type="button"
            onClick={() => jumpToSection('notifications')}
            className="bv-btn bv-btn-ghost text-xs py-1 px-2.5"
          >
            <Bell className="w-3.5 h-3.5 text-[var(--brand-primary)]" aria-hidden="true" />
            <span>Alerts &amp; App</span>
          </button>
          <button
            type="button"
            onClick={() => jumpToSection('appearance')}
            className="bv-btn bv-btn-ghost text-xs py-1 px-2.5"
          >
            <Palette className="w-3.5 h-3.5 text-[var(--brand-primary)]" aria-hidden="true" />
            <span>Theme</span>
          </button>
          <button
            type="button"
            onClick={() => jumpToSection('ai')}
            className="bv-btn bv-btn-ghost text-xs py-1 px-2.5"
          >
            <Brain className="w-3.5 h-3.5 text-[var(--brand-primary)]" aria-hidden="true" />
            <span>AI</span>
          </button>
        </div>

        <div
          ref={profileSectionRef}
          className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-[var(--bg-subtle)] p-3.5"
        >
          <div className="flex items-center gap-3">
            <TrustBadge tradesCompleted={user.tradesCompleted} ratingAvg={user.ratingAvg} />
            {user.emailVerified ? (
              <span className="inline-flex items-center gap-1 text-xs font-semibold text-[var(--accent-emerald)]">
                <CheckCircle2 className="w-4 h-4" /> Email Verified
              </span>
            ) : (
              <span className="inline-flex items-center gap-1 text-xs font-semibold text-[var(--accent-amber)]">
                Unverified Email
              </span>
            )}
          </div>
          {!user.emailVerified ? (
            <button
              type="button"
              disabled={saving}
              onClick={handleVerifyDev}
              className="bv-btn bv-btn-primary text-xs py-1.5"
            >
              <ShieldCheck className="w-3.5 h-3.5" />
              {healthQuery.data?.emailDeliveryConfigured &&
              healthQuery.data?.environment === 'production'
                ? 'Send Verification Email'
                : healthQuery.data?.environment === 'development'
                  ? 'Verify Email (Dev)'
                  : 'Confirm Email'}
            </button>
          ) : null}
        </div>

        <form onSubmit={handleSave} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label
                htmlFor="prof-alias"
                className="block text-xs font-semibold text-[var(--text-secondary)] mb-1"
              >
                Alias
              </label>
              <input
                id="prof-alias"
                name="alias"
                autoComplete="nickname"
                placeholder="e.g. cedar-fox or Maker42"
                aria-describedby="prof-alias-help"
                value={alias}
                onChange={(e) => setAlias(e.target.value)}
                required
                className="bv-input text-xs"
              />
              <p
                id="prof-alias-help"
                className="mt-1 text-[11px] leading-snug text-[var(--text-muted)]"
              >
                Public alias shown on your listings, projects, and trade chats.
              </p>
            </div>
            <div>
              <label htmlFor="prof-privacy" className="block text-xs font-semibold text-[var(--text-secondary)] mb-1">
                Profile Privacy
              </label>
              <select
                id="prof-privacy"
                value={privacy}
                onChange={(e) => setPrivacy(e.target.value as UserPrivacy)}
                className="bv-select text-xs"
              >
                {USER_PRIVACIES.map((p) => (
                  <option key={p} value={p}>
                    {p.replace('_', ' ')}
                  </option>
                ))}
              </select>
            </div>
            <div className="sm:col-span-2">
              <label htmlFor="prof-bio" className="block text-xs font-semibold text-[var(--text-secondary)] mb-1">
                Bio
              </label>
              <textarea
                id="prof-bio"
                rows={2}
                value={bio}
                onChange={(e) => setBio(e.target.value)}
                className="bv-textarea text-xs"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label htmlFor="prof-minscore" className="block text-xs font-semibold text-[var(--text-secondary)] mb-1">
                Min Match Score Preset
              </label>
              <select
                id="prof-minscore"
                value={String(minMatchScore)}
                onChange={(e) => setMinMatchScore(Number(e.target.value))}
                className="bv-select text-xs"
              >
                <option value="0.4">Exploratory (≥ 0.40)</option>
                <option value="0.6">Good (≥ 0.60)</option>
                <option value="0.8">Strong (≥ 0.80)</option>
              </select>
            </div>
            <div>
              <label htmlFor="prof-timing" className="block text-xs font-semibold text-[var(--text-secondary)] mb-1">
                Trade Timing
              </label>
              <select
                id="prof-timing"
                aria-describedby="prof-timing-help"
                value={tradeTiming}
                onChange={(e) => setTradeTiming(e.target.value as TradeTiming)}
                className="bv-select text-xs"
              >
                {TRADE_TIMINGS.map((t) => (
                  <option key={t} value={t}>
                    {TRADE_TIMING_COPY[t].label}
                  </option>
                ))}
              </select>
              <p id="prof-timing-help" className="mt-1 text-[11px] leading-snug text-[var(--text-muted)]">
                {TRADE_TIMING_COPY[tradeTiming].description}
              </p>
            </div>
          </div>

          <div className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-subtle)]/35 p-3">
            <MaxDistanceControl
              compact
              value={locationSensitive ? maxDistanceKm : null}
              onChange={(next) => {
                if (next === null) {
                  setLocationSensitive(false);
                } else {
                  setLocationSensitive(true);
                  setMaxDistanceKm(next);
                }
              }}
              maxKm={5000}
              inputId="prof-dist"
              label="Default Match Radius"
              testIdPrefix="profile-distance"
              helperText="Applies to your direct swaps & 3-way match discovery. Select Any to match regardless of distance."
            />
          </div>

          <div className="flex flex-wrap gap-4 text-xs">
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={openToThirdParty}
                onChange={(e) => setOpenToThirdParty(e.target.checked)}
              />
              <span>Open to 3-Way Cycles</span>
            </label>
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={openToChainDelivery}
                onChange={(e) => setOpenToChainDelivery(e.target.checked)}
              />
              <span>Open to Chain Delivery</span>
            </label>
          </div>

          <div>
            <span className="block text-xs font-semibold text-[var(--text-secondary)] mb-1.5">
              Motivations
            </span>
            <div className="flex flex-wrap gap-1.5">
              {MOTIVATIONS.map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() =>
                    setMotivations((p) => (p.includes(m) ? p.filter((x) => x !== m) : [...p, m]))
                  }
                  className={`bv-btn text-xs py-1 px-2.5 ${
                    motivations.includes(m)
                      ? 'bg-[var(--brand-soft)] text-[var(--brand-soft-fg)] border-[var(--brand-primary)]'
                      : 'bv-btn-secondary'
                  }`}
                >
                  {m.replace('_', ' ')}
                </button>
              ))}
            </div>
          </div>

          <div>
            <span className="block text-xs font-semibold text-[var(--text-secondary)] mb-1.5">
              Default Delivery Methods
            </span>
            <div className="flex flex-wrap gap-1.5">
              {DELIVERY_METHODS.map((d) => (
                <button
                  key={d}
                  type="button"
                  onClick={() =>
                    setDeliveryMethods((p) =>
                      p.includes(d) ? (p.length > 1 ? p.filter((x) => x !== d) : p) : [...p, d]
                    )
                  }
                  className={`bv-btn text-xs py-1 px-2.5 ${
                    deliveryMethods.includes(d)
                      ? 'bg-[var(--brand-soft)] text-[var(--brand-soft-fg)] border-[var(--brand-primary)]'
                      : 'bv-btn-secondary'
                  }`}
                >
                  {d.replace('_', ' ')}
                </button>
              ))}
            </div>
          </div>

          <div className="flex justify-end">
            <button type="submit" disabled={saving} className="bv-btn bv-btn-primary text-xs">
              {saving ? 'Saving…' : 'Save Preferences'}
            </button>
          </div>
        </form>

        {/* Saved Locations */}
        <div
          ref={locationsSectionRef}
          data-testid="profile-locations-section"
          className="border-t border-[var(--border-default)] pt-4 space-y-3"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-bold text-[var(--text-primary)] inline-flex items-center gap-1.5 m-0">
              <MapPin className="w-4 h-4 text-[var(--brand-primary)]" />
              Saved Locations ({locations.length})
            </h2>
            <span className="text-[11px] text-[var(--text-muted)]">
              Pick a city, use GPS (neighborhood precision), or paste map coordinates
            </span>
          </div>

          <div className="space-y-1.5">
            {locations.map((loc) =>
              editingLocId === loc.id ? (
                <form
                  key={loc.id}
                  onSubmit={(e) => void handleSaveEditLocation(e, loc.id)}
                  className="rounded-lg border border-[var(--border-strong)] bg-[var(--bg-subtle)]/35 p-2.5 space-y-2"
                >
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                    <input
                      type="text"
                      value={editLocLabel}
                      onChange={(e) => setEditLocLabel(e.target.value)}
                      placeholder="Label"
                      required
                      aria-label="Edit location label"
                      className="bv-input text-xs"
                    />
                    <input
                      type="text"
                      value={editLocArea}
                      onChange={(e) => setEditLocArea(e.target.value)}
                      placeholder="Area / Neighborhood"
                      required
                      aria-label="Edit location area"
                      className="bv-input text-xs"
                    />
                    <input
                      type="number"
                      step="any"
                      value={editLocLat}
                      onChange={(e) => setEditLocLat(e.target.value)}
                      placeholder="Lat (optional)"
                      aria-label="Edit latitude"
                      className="bv-input text-xs"
                    />
                    <input
                      type="number"
                      step="any"
                      value={editLocLng}
                      onChange={(e) => setEditLocLng(e.target.value)}
                      placeholder="Lng (optional)"
                      aria-label="Edit longitude"
                      className="bv-input text-xs"
                    />
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <button
                      type="button"
                      disabled={locatingGps}
                      onClick={() => handleUseEditGps()}
                      className="bv-btn bv-btn-ghost text-[11px] py-1 px-2"
                    >
                      <LocateFixed className="w-3 h-3 text-[var(--brand-primary)]" />
                      <span>{locatingGps ? 'Locating…' : 'Use Current GPS'}</span>
                    </button>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setEditingLocId(null)}
                        className="bv-btn bv-btn-secondary text-xs py-1"
                      >
                        Cancel
                      </button>
                      <button type="submit" className="bv-btn bv-btn-primary text-xs py-1">
                        Save
                      </button>
                    </div>
                  </div>
                </form>
              ) : (
                <div
                  key={loc.id}
                  data-testid={`saved-location-row-${loc.id}`}
                  className="rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] px-3 py-2 text-xs flex flex-wrap items-center justify-between gap-2"
                >
                  <div className="min-w-0 flex flex-wrap items-center gap-1.5">
                    <strong>{loc.label}</strong>
                    {loc.isDefault ? (
                      <span className="inline-flex items-center gap-0.5 rounded-full bg-[var(--brand-soft)] px-2 py-0.5 text-[10px] font-bold text-[var(--brand-soft-fg)]">
                        <Star className="w-2.5 h-2.5 fill-current" aria-hidden="true" />
                        Default
                      </span>
                    ) : null}
                    <span className="text-[var(--text-secondary)]">
                      — {loc.displayArea} (
                      {loc.lat != null && loc.lng != null
                        ? formatApproxCoords(loc.lat, loc.lng)
                        : 'Area only'}
                      )
                    </span>
                  </div>
                  <div className="flex items-center gap-1">
                    {!loc.isDefault ? (
                      <button
                        type="button"
                        data-testid={`location-set-default-${loc.id}`}
                        onClick={() => void handleSetDefaultLocation(loc.id)}
                        className="bv-btn bv-btn-secondary text-[11px] py-0.5 px-2"
                      >
                        Set default
                      </button>
                    ) : null}
                    <button
                      type="button"
                      onClick={() => {
                        setEditingLocId(loc.id);
                        setEditLocLabel(loc.label);
                        setEditLocArea(loc.displayArea);
                        setEditLocLat(loc.lat != null ? String(loc.lat) : '');
                        setEditLocLng(loc.lng != null ? String(loc.lng) : '');
                      }}
                      className="bv-btn bv-btn-ghost p-1"
                      aria-label={`Edit ${loc.label}`}
                    >
                      <Pencil className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        void api.deleteLocation(loc.id).then(async () => {
                          await qc.invalidateQueries({ queryKey: ['my-locations'] });
                          await onUserUpdated();
                        })
                      }
                      className="bv-btn bv-btn-ghost p-1 text-[var(--accent-rose)]"
                      aria-label={`Delete ${loc.label}`}
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              )
            )}
          </div>

          <form
            onSubmit={handleAddLocation}
            data-testid="add-location-form"
            className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-subtle)]/55 p-3 space-y-3"
          >
            {/* 1. Quick GPS + Place/Coord Lookup */}
            <div className="flex flex-col sm:flex-row gap-2 sm:items-end">
              <div className="flex-1 min-w-0 relative">
                <label
                  htmlFor="loc-place-search"
                  className="block text-[11px] font-semibold text-[var(--text-secondary)] mb-1"
                >
                  Find neighborhood / city or paste coordinates / Google Maps link
                </label>
                <div className="relative">
                  <Search
                    className="w-3.5 h-3.5 text-[var(--text-muted)] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none"
                    aria-hidden="true"
                  />
                  <input
                    id="loc-place-search"
                    type="text"
                    value={locQuery}
                    onChange={(e) => setLocQuery(e.target.value)}
                    placeholder="Try 'Auckland', 'Brooklyn', or paste '40.7128, -74.0060'"
                    data-testid="location-search-input"
                    autoComplete="off"
                    className="bv-input text-xs pl-8"
                  />
                </div>
              </div>

              <button
                type="button"
                data-testid="location-geolocate-button"
                disabled={locatingGps}
                onClick={() => void handleUseMyLocation()}
                className="bv-btn bv-btn-secondary text-xs py-2 px-3 shrink-0"
              >
                {locatingGps ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                ) : (
                  <LocateFixed className="w-3.5 h-3.5 text-[var(--brand-primary)]" aria-hidden="true" />
                )}
                <span>{locatingGps ? 'Locating…' : 'Use My Location'}</span>
              </button>
            </div>

            {parsedQueryCoords ? (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--brand-primary)]/40 bg-[var(--brand-soft)]/35 px-3 py-2">
                <span className="text-xs text-[var(--text-primary)] inline-flex items-center gap-1.5">
                  <Compass className="w-3.5 h-3.5 text-[var(--brand-primary)]" aria-hidden="true" />
                  <span>
                    Detected coordinates:{' '}
                    <strong>{formatApproxCoords(parsedQueryCoords.lat, parsedQueryCoords.lng)}</strong>
                  </span>
                </span>
                <button
                  type="button"
                  data-testid="location-use-pasted-coords"
                  onClick={() => void handleUsePastedCoords()}
                  className="bv-btn bv-btn-primary text-xs py-1 px-2.5"
                >
                  Use coordinates
                </button>
              </div>
            ) : null}

            {!parsedQueryCoords && (placeSuggestions.length > 0 || searchingPlaces) ? (
              <div
                role="region"
                aria-label="Matching places"
                className="rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] divide-y divide-[var(--border-default)] max-h-48 overflow-y-auto"
              >
                {searchingPlaces && placeSuggestions.length === 0 ? (
                  <div className="px-3 py-2 text-[11px] text-[var(--text-muted)]">
                    Searching places…
                  </div>
                ) : null}
                {placeSuggestions.map((place, idx) => (
                  <button
                    key={`${place.displayArea}-${place.lat}-${place.lng}-${idx}`}
                    type="button"
                    data-testid={`location-suggestion-${idx}`}
                    onClick={() => handleSelectPlace(place)}
                    className="w-full text-left px-3 py-2 hover:bg-[var(--bg-subtle)] transition-colors flex items-center justify-between gap-2 cursor-pointer border-0 bg-transparent"
                  >
                    <span className="min-w-0">
                      <span className="block text-xs font-semibold text-[var(--text-primary)] truncate">
                        {place.displayArea}
                      </span>
                      <span className="block text-[11px] text-[var(--text-muted)] truncate">
                        {place.subtitle}
                      </span>
                    </span>
                    <span className="text-[10px] font-mono text-[var(--text-muted)] shrink-0">
                      {formatApproxCoords(place.lat, place.lng)}
                    </span>
                  </button>
                ))}
              </div>
            ) : null}

            {/* Live feedback & selected coords pill */}
            <div aria-live="polite" className="min-h-[1rem] space-y-1">
              {hasResolvedCoords ? (
                <div
                  data-testid="location-selected-preview"
                  className="inline-flex items-center gap-1.5 rounded-full bg-[var(--accent-emerald-soft)] px-2.5 py-0.5 text-[11px] font-semibold text-[var(--accent-emerald)]"
                >
                  <CheckCircle2 className="w-3 h-3" aria-hidden="true" />
                  <span>
                    Coordinates ready: {formatApproxCoords(parsedFormLat, parsedFormLng)}
                  </span>
                </div>
              ) : null}
              {locStatusMsg ? (
                <p className="text-[11px] text-[var(--text-secondary)] m-0">{locStatusMsg}</p>
              ) : null}
              {locError ? (
                <p role="alert" className="text-[11px] font-medium text-[var(--accent-rose)] m-0">
                  {locError}
                </p>
              ) : null}
            </div>

            {/* 2. Label presets + Display Area */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <label
                  htmlFor="loc-label"
                  className="block text-[11px] font-semibold text-[var(--text-secondary)]"
                >
                  Label
                </label>
                <input
                  id="loc-label"
                  type="text"
                  value={locLabel}
                  onChange={(e) => setLocLabel(e.target.value)}
                  placeholder="Home, Work, Studio..."
                  data-testid="location-label-input"
                  className="bv-input text-xs"
                />
                <div className="flex flex-wrap gap-1">
                  {LOCATION_LABEL_PRESETS.map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      data-testid={`location-preset-${preset.toLowerCase()}`}
                      onClick={() => setLocLabel(preset)}
                      className={`rounded-full px-2 py-0.5 text-[10px] font-semibold border cursor-pointer transition-colors ${
                        locLabel === preset
                          ? 'border-[var(--brand-primary)] bg-[var(--brand-soft)] text-[var(--brand-soft-fg)]'
                          : 'border-[var(--border-default)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                      }`}
                    >
                      {preset}
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="loc-area"
                  className="block text-[11px] font-semibold text-[var(--text-secondary)]"
                >
                  Public Neighborhood / City
                </label>
                <input
                  id="loc-area"
                  type="text"
                  value={locArea}
                  onChange={(e) => setLocArea(e.target.value)}
                  placeholder="Shown to nearby traders (e.g. Mission District)"
                  data-testid="location-area-input"
                  className="bv-input text-xs"
                />
                <label className="flex items-center gap-2 text-[11px] text-[var(--text-secondary)] cursor-pointer pt-0.5">
                  <input
                    type="checkbox"
                    checked={locMakeDefault}
                    onChange={(e) => setLocMakeDefault(e.target.checked)}
                  />
                  <span>Set as default location</span>
                </label>
              </div>
            </div>

            {/* 3. Secondary raw coordinates collapsed via <details> */}
            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <details
                data-testid="location-manual-coords"
                className="text-xs text-[var(--text-secondary)]"
              >
                <summary className="cursor-pointer select-none font-medium text-[11px] hover:text-[var(--text-primary)]">
                  Edit exact coordinates manually (optional)
                </summary>
                <div className="mt-2 grid grid-cols-2 gap-2 max-w-xs">
                  <div>
                    <label htmlFor="loc-lat" className="block text-[10px] font-semibold mb-0.5">
                      Latitude
                    </label>
                    <input
                      id="loc-lat"
                      type="text"
                      inputMode="decimal"
                      value={locLat}
                      onChange={(e) => setLocLat(e.target.value)}
                      placeholder="37.7749"
                      className="bv-input text-xs py-1"
                    />
                  </div>
                  <div>
                    <label htmlFor="loc-lng" className="block text-[10px] font-semibold mb-0.5">
                      Longitude
                    </label>
                    <input
                      id="loc-lng"
                      type="text"
                      inputMode="decimal"
                      value={locLng}
                      onChange={(e) => setLocLng(e.target.value)}
                      placeholder="-122.4194"
                      className="bv-input text-xs py-1"
                    />
                  </div>
                </div>
              </details>

              <button
                type="submit"
                disabled={savingLocation}
                data-testid="location-save-button"
                className="bv-btn bv-btn-primary text-xs py-1.5 px-3"
              >
                <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                <span>{savingLocation ? 'Saving…' : 'Save Location'}</span>
              </button>
            </div>
          </form>
        </div>

        {/* Mobile App & Notifications */}
        <div
          ref={notificationsSectionRef}
          data-testid="profile-notifications-section"
          className="border-t border-[var(--border-default)] pt-4 space-y-3"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-bold text-[var(--text-primary)] inline-flex items-center gap-1.5 m-0">
              <Bell className="w-4 h-4 text-[var(--brand-primary)]" />
              Mobile App &amp; Notifications
            </h2>
            {pwaState ? (
              pwaState.isStandalone ? (
                <span className="inline-flex items-center gap-1 rounded-full bg-[var(--accent-emerald-soft)] px-2.5 py-0.5 text-[11px] font-semibold text-[var(--accent-emerald)]">
                  <Smartphone className="w-3 h-3" /> Installed PWA
                </span>
              ) : pwaState.canPromptInstall || pwaState.needsIosInstallGuide ? (
                <button
                  type="button"
                  data-testid="profile-install-app-button"
                  onClick={() => void pwaState.promptInstall()}
                  className="bv-btn bv-btn-secondary text-xs py-1 px-2.5"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>{pwaState.needsIosInstallGuide ? 'iOS Install Guide' : 'Install App'}</span>
                </button>
              ) : null
            ) : null}
          </div>

          <div className="rounded-xl bg-[var(--bg-subtle)] p-3 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-xs">
                <p className="font-semibold text-[var(--text-primary)] m-0">
                  {pushState?.isDeviceSubscribed
                    ? 'Push alerts active on this device'
                    : pushState?.isIosSafariNotInstalled
                      ? 'Install to Home Screen for iOS Push'
                      : pushState?.permission === 'denied'
                        ? 'Browser notification permission blocked'
                        : pushState?.permission === 'granted'
                          ? 'Browser notifications allowed'
                          : 'Enable device push notifications'}
                </p>
                <p className="text-[11px] text-[var(--text-muted)] m-0 mt-0.5">
                  {pushState?.pushSupportedOnServer
                    ? 'VAPID Web Push is configured for background delivery.'
                    : 'In-app alerts active; configure VAPID keys for background Web Push.'}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                {pushState?.isDeviceSubscribed ? (
                  <button
                    type="button"
                    disabled={pushState.busy}
                    onClick={() => void pushState.disablePush()}
                    className="bv-btn bv-btn-secondary text-xs py-1.5 px-2.5"
                  >
                    <BellOff className="w-3.5 h-3.5" />
                    <span>Pause device</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    data-testid="profile-enable-push-button"
                    disabled={pushState?.busy || pushState?.permission === 'denied'}
                    onClick={() => void pushState?.enablePush()}
                    className="bv-btn bv-btn-primary text-xs py-1.5 px-2.5"
                  >
                    <BellRing className="w-3.5 h-3.5" />
                    <span>{pushState?.busy ? 'Working…' : 'Enable Push'}</span>
                  </button>
                )}
                <button
                  type="button"
                  data-testid="profile-test-notification-button"
                  disabled={pushState?.busy}
                  onClick={() => void pushState?.sendTest()}
                  className="bv-btn bv-btn-secondary text-xs py-1.5 px-2.5"
                >
                  <Send className="w-3.5 h-3.5" />
                  <span>Send Test</span>
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1 text-xs">
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={notifPrefs.pushEnabled}
                  onChange={(e) =>
                    setNotifPrefs((p) => ({ ...p, pushEnabled: e.target.checked }))
                  }
                />
                <span>Allow push notifications</span>
              </label>
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={notifPrefs.tradeOffers}
                  onChange={(e) =>
                    setNotifPrefs((p) => ({ ...p, tradeOffers: e.target.checked }))
                  }
                />
                <span>Trade offers &amp; status updates</span>
              </label>
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={notifPrefs.tradeMessages}
                  onChange={(e) =>
                    setNotifPrefs((p) => ({ ...p, tradeMessages: e.target.checked }))
                  }
                />
                <span>New trade chat messages</span>
              </label>
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={notifPrefs.tradeRatings}
                  onChange={(e) =>
                    setNotifPrefs((p) => ({ ...p, tradeRatings: e.target.checked }))
                  }
                />
                <span>New ratings &amp; feedback</span>
              </label>
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={notifPrefs.matchAlerts}
                  onChange={(e) =>
                    setNotifPrefs((p) => ({ ...p, matchAlerts: e.target.checked }))
                  }
                />
                <span>High-fit match alerts</span>
              </label>
            </div>

            <div className="flex justify-end pt-1">
              <button
                type="button"
                data-testid="profile-save-notifications-button"
                disabled={saving}
                onClick={() => void handleSaveNotificationPrefs()}
                className="bv-btn bv-btn-secondary text-xs py-1 px-2.5"
              >
                {saving ? 'Saving…' : 'Save Alert Settings'}
              </button>
            </div>

            {pushState && pushState.subscriptions.length > 0 ? (
              <div className="border-t border-[var(--border-default)] pt-2 space-y-1.5">
                <span className="block text-[10px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
                  Registered Devices ({pushState.subscriptions.length})
                </span>
                {pushState.subscriptions.map((sub) => (
                  <div
                    key={sub.id}
                    className="rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] px-2.5 py-1.5 text-[11px] flex items-center justify-between gap-2"
                  >
                    <span className="truncate">
                      <strong>{sub.deviceLabel || 'Web Device'}</strong>
                      <span className="text-[var(--text-muted)] ml-1.5">
                        {new URL(sub.endpoint).host}
                      </span>
                    </span>
                    <button
                      type="button"
                      onClick={() => void pushState.removeSubscription(sub.id)}
                      className="bv-btn bv-btn-ghost p-1 text-[var(--accent-rose)]"
                      aria-label={`Remove ${sub.deviceLabel || 'device'}`}
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            ) : null}
          </div>
        </div>

        {/* Appearance & AI Settings */}
        <div
          ref={appearanceSectionRef}
          data-testid="profile-appearance-ai-section"
          className="border-t border-[var(--border-default)] pt-4 space-y-3"
        >
          <h2 className="text-sm font-bold text-[var(--text-primary)] inline-flex items-center gap-1.5 m-0">
            <Palette className="w-4 h-4 text-[var(--brand-primary)]" />
            Appearance &amp; AI Settings
          </h2>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="rounded-xl bg-[var(--bg-subtle)] p-3 space-y-2">
              <span className="block text-[11px] font-semibold text-[var(--text-secondary)]">
                Theme
              </span>
              <div className="grid grid-cols-3 gap-1 rounded-lg bg-[var(--bg-canvas)] p-1 border border-[var(--border-default)]">
                {THEME_OPTIONS.map((opt) => {
                  const OptIcon = opt.icon;
                  const selected = theme === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      aria-pressed={selected}
                      onClick={() => onSetTheme?.(opt.id)}
                      className={`bv-btn text-xs py-1.5 px-2 ${
                        selected
                          ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-sm'
                          : 'bv-btn-ghost'
                      }`}
                    >
                      <OptIcon className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>{opt.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div
              ref={aiSectionRef}
              data-testid="profile-ai-section"
              className={
                showByoConfig && onSaveByoConnection
                  ? 'sm:col-span-2 rounded-xl bg-[var(--bg-subtle)] p-3 space-y-3'
                  : 'rounded-xl bg-[var(--bg-subtle)] p-3 flex flex-wrap items-center justify-between gap-2'
              }
            >
              <div className="flex flex-wrap items-center justify-between gap-2 w-full">
                <div className="min-w-0">
                  <span className="block text-[11px] font-semibold text-[var(--text-secondary)]">
                    AI Provider
                  </span>
                  <span className="block text-xs font-bold text-[var(--text-primary)] truncate mt-0.5">
                    {byoConnection
                      ? `BYO-AI: ${byoConnection.label} (${byoConnection.model})`
                      : `Platform AI (${platformAiProvider || 'Standard'})`}
                  </span>
                </div>
                {onSaveByoConnection ? (
                  <button
                    type="button"
                    data-testid="profile-configure-ai-button"
                    aria-expanded={showByoConfig}
                    onClick={() => setShowByoConfig((prev) => !prev)}
                    className="bv-btn bv-btn-secondary text-xs py-1.5 px-2.5 shrink-0"
                  >
                    <Brain className="w-3.5 h-3.5 text-[var(--brand-primary)]" aria-hidden="true" />
                    <span>{showByoConfig ? 'Hide AI setup' : 'Configure AI'}</span>
                  </button>
                ) : onOpenConnectAi ? (
                  <button
                    type="button"
                    data-testid="profile-configure-ai-button"
                    onClick={onOpenConnectAi}
                    className="bv-btn bv-btn-secondary text-xs py-1.5 px-2.5 shrink-0"
                  >
                    <Brain className="w-3.5 h-3.5 text-[var(--brand-primary)]" aria-hidden="true" />
                    <span>Configure AI</span>
                  </button>
                ) : null}
              </div>

              {showByoConfig && onSaveByoConnection ? (
                <div
                  data-testid="profile-byo-ai-panel"
                  className="border-t border-[var(--border-default)] pt-3 space-y-2"
                >
                  <p className="text-[11px] text-[var(--text-muted)]">
                    <strong>Zero-Vault Client BYO-AI:</strong> Keys &amp; OAuth tokens stay strictly
                    in your browser (<code>localStorage</code>).
                  </p>
                  <ByoAiSettingsPanel
                    active={open && showByoConfig}
                    connection={byoConnection ?? null}
                    onSaveConnection={onSaveByoConnection}
                    onNotify={onNotify}
                    onDone={() => setShowByoConfig(false)}
                  />
                </div>
              ) : null}
            </div>
          </div>
        </div>

        {/* Blocked Users */}
        {blocks.length > 0 ? (
          <div className="border-t border-[var(--border-default)] pt-4 space-y-2">
            <h2 className="text-sm font-bold text-[var(--text-primary)]">
              Blocked Traders ({blocks.length})
            </h2>
            {blocks.map((b) => (
              <div
                key={b.id}
                className="rounded-lg border border-[var(--border-default)] px-3 py-2 text-xs flex items-center justify-between"
              >
                <span>{b.blockedUserName || b.blockedUserId}</span>
                <button
                  type="button"
                  onClick={() =>
                    void api.unblockUser(b.blockedUserId).then(() => {
                      void qc.invalidateQueries({ queryKey: ['my-blocks'] });
                      onNotify('info', 'User unblocked');
                    })
                  }
                  className="bv-btn bv-btn-secondary text-xs py-1"
                >
                  Unblock
                </button>
              </div>
            ))}
          </div>
        ) : null}
      </div>
    </ModalDialog>
  );
}
