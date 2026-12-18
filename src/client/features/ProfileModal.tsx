import { useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Bell,
  BellOff,
  BellRing,
  CheckCircle2,
  Download,
  MapPin,
  Plus,
  Send,
  ShieldCheck,
  Smartphone,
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
import { ModalDialog } from '../components/ModalDialog';
import { TrustBadge } from '../components/TrustBadge';
import { api, type UserProfileDTO } from '../lib/api';

interface ProfileModalProps {
  open: boolean;
  onClose: () => void;
  user: UserProfileDTO | null;
  onUserUpdated: () => Promise<void> | void;
  onNotify: (tone: 'success' | 'error' | 'info', title: string, detail?: string) => void;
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

export function ProfileModal({
  open,
  onClose,
  user,
  onUserUpdated,
  onNotify,
  pushState,
  pwaState,
}: ProfileModalProps) {
  const qc = useQueryClient();
  const [name, setName] = useState('');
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
  const [locLat, setLocLat] = useState('37.7749');
  const [locLng, setLocLng] = useState('-122.4194');

  useEffect(() => {
    if (!user || !open) return;
    setName(user.name);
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
  }, [user, open]);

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
        name: name.trim(),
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

  async function handleAddLocation(e: React.FormEvent) {
    e.preventDefault();
    if (!locLabel.trim() || !locArea.trim()) return;
    try {
      await api.createLocation({
        label: locLabel.trim(),
        displayArea: locArea.trim(),
        lat: Number(locLat),
        lng: Number(locLng),
        isDefault: (locationsQuery.data?.locations.length ?? 0) === 0,
      });
      setLocLabel('');
      setLocArea('');
      await qc.invalidateQueries({ queryKey: ['my-locations'] });
      await onUserUpdated();
      onNotify('success', 'Saved location added');
    } catch (err) {
      onNotify('error', 'Could not add location', err instanceof Error ? err.message : undefined);
    }
  }

  const locations = locationsQuery.data?.locations ?? user.locations ?? [];
  const blocks = blocksQuery.data?.blocks ?? [];

  return (
    <ModalDialog
      open={open}
      onClose={onClose}
      title="Trader Profile & Matching Preferences"
      subtitle={`${user.email} · role: ${user.role}`}
      size="lg"
    >
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-[var(--bg-subtle)] p-3.5">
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
              <label htmlFor="prof-name" className="block text-xs font-semibold text-[var(--text-secondary)] mb-1">
                Display Name
              </label>
              <input
                id="prof-name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                required
                className="bv-input text-xs"
              />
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

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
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
                value={tradeTiming}
                onChange={(e) => setTradeTiming(e.target.value as TradeTiming)}
                className="bv-select text-xs"
              >
                {TRADE_TIMINGS.map((t) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="prof-dist" className="block text-xs font-semibold text-[var(--text-secondary)] mb-1">
                Max Distance (km)
              </label>
              <input
                id="prof-dist"
                type="number"
                min={1}
                max={5000}
                value={maxDistanceKm}
                onChange={(e) => setMaxDistanceKm(Number(e.target.value))}
                className="bv-input text-xs"
              />
            </div>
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
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={locationSensitive}
                onChange={(e) => setLocationSensitive(e.target.checked)}
              />
              <span>Location Sensitive</span>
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

        {/* Mobile App & Notifications */}
        <div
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

        {/* Saved Locations */}
        <div className="border-t border-[var(--border-default)] pt-4 space-y-3">
          <h2 className="text-sm font-bold text-[var(--text-primary)] inline-flex items-center gap-1.5">
            <MapPin className="w-4 h-4 text-[var(--brand-primary)]" />
            Saved Locations ({locations.length})
          </h2>
          <div className="space-y-1.5">
            {locations.map((loc) => (
              <div
                key={loc.id}
                className="rounded-lg border border-[var(--border-default)] px-3 py-2 text-xs flex items-center justify-between gap-2"
              >
                <span>
                  <strong>{loc.label}</strong> — {loc.displayArea} ({loc.lat.toFixed(3)},{' '}
                  {loc.lng.toFixed(3)})
                </span>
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
            ))}
          </div>
          <form onSubmit={handleAddLocation} className="grid grid-cols-2 sm:grid-cols-5 gap-2">
            <input
              type="text"
              value={locLabel}
              onChange={(e) => setLocLabel(e.target.value)}
              placeholder="Label (Home)"
              className="bv-input text-xs"
            />
            <input
              type="text"
              value={locArea}
              onChange={(e) => setLocArea(e.target.value)}
              placeholder="Neighborhood"
              className="bv-input text-xs"
            />
            <input
              type="number"
              step="any"
              value={locLat}
              onChange={(e) => setLocLat(e.target.value)}
              placeholder="Lat"
              className="bv-input text-xs"
            />
            <input
              type="number"
              step="any"
              value={locLng}
              onChange={(e) => setLocLng(e.target.value)}
              placeholder="Lng"
              className="bv-input text-xs"
            />
            <button type="submit" className="bv-btn bv-btn-secondary text-xs">
              <Plus className="w-3.5 h-3.5" /> Add
            </button>
          </form>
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
