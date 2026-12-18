import { useId, useState } from 'react';
import { LocateFixed, MapPin, Plus, Star, X } from 'lucide-react';
import type { ItemLocationEntry } from '../../core/domain/types';
import { api, type UserLocationDTO } from '../lib/api';

export interface ListingLocationsEditorProps {
  locations: ItemLocationEntry[];
  onChange: (next: ItemLocationEntry[]) => void;
  savedLocations?: UserLocationDTO[];
  onLocationCreated?: () => Promise<void> | void;
  onNotify: (tone: 'success' | 'error' | 'info', title: string, detail?: string) => void;
  maxLocations?: number;
  compact?: boolean;
  disabled?: boolean;
  legend?: string;
  testIdPrefix?: string;
}

function locationKey(loc: Pick<ItemLocationEntry, 'locationId' | 'displayArea'>): string {
  return loc.locationId?.trim()
    ? `id:${loc.locationId.trim()}`
    : `area:${loc.displayArea.trim().toLowerCase()}`;
}

export function normalizeLocationEntries(entries: ItemLocationEntry[], max = 5): ItemLocationEntry[] {
  const out: ItemLocationEntry[] = [];
  const seen = new Set<string>();
  for (const entry of entries) {
    const displayArea = entry.displayArea.trim().slice(0, 120);
    if (!displayArea) continue;
    const key = locationKey({ locationId: entry.locationId, displayArea });
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({
      locationId: entry.locationId?.trim() || null,
      label: entry.label?.trim() || null,
      displayArea,
      lat: entry.lat != null && entry.lng != null ? entry.lat : null,
      lng: entry.lat != null && entry.lng != null ? entry.lng : null,
    });
    if (out.length >= max) break;
  }
  return out;
}

export function ListingLocationsEditor({
  locations,
  onChange,
  savedLocations = [],
  onLocationCreated,
  onNotify,
  maxLocations = 5,
  compact = false,
  disabled = false,
  legend = 'Meetup / Pickup Locations',
  testIdPrefix = 'listing-locations',
}: ListingLocationsEditorProps) {
  const customInputId = useId();
  const newPanelId = useId();
  const newLabelId = useId();
  const newAreaId = useId();
  const newLatId = useId();
  const newLngId = useId();

  const [customArea, setCustomArea] = useState('');
  const [showNewPlace, setShowNewPlace] = useState(false);
  const [newLabel, setNewLabel] = useState('');
  const [newArea, setNewArea] = useState('');
  const [newLat, setNewLat] = useState('');
  const [newLng, setNewLng] = useState('');
  const [savingPlace, setSavingPlace] = useState(false);
  const [locatingGps, setLocatingGps] = useState(false);
  const [placeError, setPlaceError] = useState<string | null>(null);

  const atLimit = locations.length >= maxLocations;

  function isSavedSelected(saved: UserLocationDTO): boolean {
    return locations.some(
      (l) =>
        l.locationId === saved.id ||
        (!l.locationId && l.displayArea.trim().toLowerCase() === saved.displayArea.trim().toLowerCase())
    );
  }

  function toggleSavedPlace(saved: UserLocationDTO) {
    if (disabled) return;
    if (isSavedSelected(saved)) {
      const next = locations.filter(
        (l) =>
          l.locationId !== saved.id &&
          !(!l.locationId && l.displayArea.trim().toLowerCase() === saved.displayArea.trim().toLowerCase())
      );
      onChange(next);
      return;
    }
    if (atLimit) {
      onNotify('info', `Maximum ${maxLocations} locations per listing`);
      return;
    }
    onChange(
      normalizeLocationEntries(
        [
          ...locations,
          {
            locationId: saved.id,
            label: saved.label,
            displayArea: saved.displayArea,
            lat: saved.lat ?? null,
            lng: saved.lng ?? null,
          },
        ],
        maxLocations
      )
    );
  }

  function handleAddCustomArea() {
    if (disabled) return;
    const area = customArea.trim();
    if (!area) return;
    if (atLimit) {
      onNotify('info', `Maximum ${maxLocations} locations per listing`);
      return;
    }
    const matchedSaved = savedLocations.find(
      (s) =>
        s.displayArea.trim().toLowerCase() === area.toLowerCase() ||
        s.label.trim().toLowerCase() === area.toLowerCase()
    );
    const nextEntry: ItemLocationEntry = matchedSaved
      ? {
          locationId: matchedSaved.id,
          label: matchedSaved.label,
          displayArea: matchedSaved.displayArea,
          lat: matchedSaved.lat ?? null,
          lng: matchedSaved.lng ?? null,
        }
      : {
          locationId: null,
          label: null,
          displayArea: area,
          lat: null,
          lng: null,
        };
    onChange(normalizeLocationEntries([...locations, nextEntry], maxLocations));
    setCustomArea('');
  }

  function handlePromotePrimary(index: number) {
    if (disabled || index <= 0 || index >= locations.length) return;
    const target = locations[index];
    const next = [target, ...locations.filter((_, i) => i !== index)];
    onChange(next);
  }

  function handleRemoveLocation(index: number) {
    if (disabled) return;
    onChange(locations.filter((_, i) => i !== index));
  }

  function handleUseGps() {
    if (disabled || locatingGps) return;
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      onNotify('info', 'Geolocation unavailable in this browser');
      return;
    }
    setLocatingGps(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setNewLat(pos.coords.latitude.toFixed(5));
        setNewLng(pos.coords.longitude.toFixed(5));
        setPlaceError(null);
        setLocatingGps(false);
      },
      (err) => {
        setLocatingGps(false);
        onNotify('error', 'Could not get current location', err.message);
      },
      { enableHighAccuracy: false, timeout: 8000 }
    );
  }

  async function handleSaveNewPlace() {
    if (disabled || savingPlace) return;
    const labelTrim = newLabel.trim();
    const areaTrim = newArea.trim();
    if (!labelTrim || !areaTrim) {
      setPlaceError('Enter both a place label and an area/neighborhood.');
      return;
    }

    const latTrim = newLat.trim();
    const lngTrim = newLng.trim();
    if ((latTrim && !lngTrim) || (!latTrim && lngTrim)) {
      setPlaceError('Enter both latitude and longitude, or leave both blank.');
      return;
    }

    let parsedLat: number | null = null;
    let parsedLng: number | null = null;
    if (latTrim && lngTrim) {
      parsedLat = Number(latTrim);
      parsedLng = Number(lngTrim);
      if (
        !Number.isFinite(parsedLat) ||
        !Number.isFinite(parsedLng) ||
        parsedLat < -90 ||
        parsedLat > 90 ||
        parsedLng < -180 ||
        parsedLng > 180
      ) {
        setPlaceError('Coordinates must be valid lat (-90..90) and lng (-180..180).');
        return;
      }
    }

    setPlaceError(null);
    setSavingPlace(true);
    try {
      const res = await api.createLocation({
        label: labelTrim,
        displayArea: areaTrim,
        lat: parsedLat,
        lng: parsedLng,
        isDefault: savedLocations.length === 0,
      });
      const created = res.location;
      onChange(
        normalizeLocationEntries(
          [
            ...locations,
            {
              locationId: created.id,
              label: created.label,
              displayArea: created.displayArea,
              lat: created.lat ?? null,
              lng: created.lng ?? null,
            },
          ],
          maxLocations
        )
      );
      setNewLabel('');
      setNewArea('');
      setNewLat('');
      setNewLng('');
      setShowNewPlace(false);
      await onLocationCreated?.();
      onNotify('success', 'Saved place added', `${created.label} — ${created.displayArea}`);
    } catch (err) {
      onNotify('error', 'Could not save place', err instanceof Error ? err.message : undefined);
    } finally {
      setSavingPlace(false);
    }
  }

  return (
    <fieldset
      data-testid={testIdPrefix}
      className={`rounded-xl border border-[var(--border-default)] bg-[var(--bg-subtle)]/35 ${
        compact ? 'p-2.5 space-y-2' : 'p-3 space-y-2.5'
      }`}
    >
      <legend className="px-1 text-[11px] font-semibold text-[var(--text-secondary)]">
        {legend} ({locations.length}/{maxLocations})
      </legend>

      {/* Selected locations on this listing */}
      {locations.length > 0 ? (
        <ul className="space-y-1.5" data-testid={`${testIdPrefix}-list`}>
          {locations.map((loc, idx) => (
            <li
              key={`${locationKey(loc)}-${idx}`}
              data-testid={`${testIdPrefix}-item-${idx}`}
              className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] px-2.5 py-1.5 text-xs"
            >
              <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                <MapPin className="w-3.5 h-3.5 text-[var(--brand-primary)] shrink-0" aria-hidden="true" />
                {loc.label ? (
                  <strong className="text-[var(--text-primary)]">{loc.label}</strong>
                ) : null}
                <span className="text-[var(--text-secondary)] truncate">
                  {loc.label ? `— ${loc.displayArea}` : loc.displayArea}
                </span>
                {idx === 0 ? (
                  <span className="inline-flex items-center gap-0.5 rounded-full bg-[var(--brand-soft)] text-[var(--brand-soft-fg)] px-2 py-0.5 text-[10px] font-bold">
                    <Star className="w-2.5 h-2.5" aria-hidden="true" />
                    Primary
                  </span>
                ) : null}
              </div>

              <div className="flex items-center gap-1 shrink-0">
                {idx > 0 ? (
                  <button
                    type="button"
                    disabled={disabled}
                    onClick={() => handlePromotePrimary(idx)}
                    className="bv-btn bv-btn-ghost text-[11px] py-0.5 px-1.5"
                    title="Make primary location"
                  >
                    Make primary
                  </button>
                ) : null}
                <button
                  type="button"
                  disabled={disabled}
                  onClick={() => handleRemoveLocation(idx)}
                  aria-label={`Remove location ${loc.label || loc.displayArea}`}
                  data-testid={`${testIdPrefix}-remove-${idx}`}
                  className="bv-btn bv-btn-ghost p-1 text-[var(--accent-rose)]"
                >
                  <X className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              </div>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-[11px] text-[var(--text-muted)]">
          No location attached yet (flexible meetup area). Pick a saved place or add a meetup area below.
        </p>
      )}

      {/* Saved places quick toggle pills */}
      {savedLocations.length > 0 ? (
        <div className="space-y-1">
          <span className="block text-[10px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
            Your Saved Places
          </span>
          <div className="flex flex-wrap gap-1.5">
            {savedLocations.map((saved) => {
              const selected = isSavedSelected(saved);
              return (
                <button
                  key={saved.id}
                  type="button"
                  disabled={disabled || (!selected && atLimit)}
                  aria-pressed={selected}
                  data-testid={`${testIdPrefix}-saved-${saved.id}`}
                  onClick={() => toggleSavedPlace(saved)}
                  className={`bv-btn text-[11px] py-1 px-2.5 rounded-full ${
                    selected
                      ? 'bg-[var(--brand-soft)] text-[var(--brand-soft-fg)] border-[var(--brand-primary)] font-semibold'
                      : 'bv-btn-secondary'
                  }`}
                >
                  <MapPin className="w-3 h-3" aria-hidden="true" />
                  <span>
                    {saved.label} — {saved.displayArea}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      ) : null}

      {/* Add custom area + toggle Save new place */}
      <div className="flex flex-wrap items-end gap-2">
        <div className="flex-1 min-w-[11rem]">
          <label
            htmlFor={customInputId}
            className="block text-[10px] font-semibold text-[var(--text-muted)] mb-0.5"
          >
            Add custom neighborhood or meetup spot
          </label>
          <input
            id={customInputId}
            type="text"
            disabled={disabled || atLimit}
            value={customArea}
            onChange={(e) => setCustomArea(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                e.preventDefault();
                handleAddCustomArea();
              }
            }}
            placeholder="e.g. SoMa Ferry Building or Auckland CBD"
            data-testid={`${testIdPrefix}-custom-input`}
            className="bv-input text-xs"
          />
        </div>
        <button
          type="button"
          disabled={disabled || atLimit || !customArea.trim()}
          onClick={handleAddCustomArea}
          data-testid={`${testIdPrefix}-add-custom`}
          className="bv-btn bv-btn-secondary text-xs py-1.5 px-2.5"
        >
          <Plus className="w-3.5 h-3.5" aria-hidden="true" />
          <span>Add</span>
        </button>
        <button
          type="button"
          disabled={disabled}
          aria-expanded={showNewPlace}
          aria-controls={newPanelId}
          data-testid={`${testIdPrefix}-toggle-new-place`}
          onClick={() => {
            setShowNewPlace((s) => !s);
            setPlaceError(null);
          }}
          className="bv-btn bv-btn-ghost text-xs py-1.5 px-2"
        >
          <Plus className="w-3.5 h-3.5 text-[var(--brand-primary)]" aria-hidden="true" />
          <span>{showNewPlace ? 'Close' : 'Save new place'}</span>
        </button>
      </div>

      {/* Collapsible inline "Save new place" panel (no nested <form>) */}
      {showNewPlace ? (
        <div
          id={newPanelId}
          data-testid={`${testIdPrefix}-new-place-panel`}
          className="rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] p-2.5 space-y-2"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-bold text-[var(--text-primary)]">
              Save a reusable place to your profile
            </span>
            <button
              type="button"
              disabled={disabled || locatingGps}
              onClick={handleUseGps}
              className="bv-btn bv-btn-ghost text-[11px] py-0.5 px-2"
            >
              <LocateFixed className="w-3 h-3 text-[var(--brand-primary)]" aria-hidden="true" />
              <span>{locatingGps ? 'Locating…' : 'Use Current GPS'}</span>
            </button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <div>
              <label htmlFor={newLabelId} className="block text-[10px] font-semibold text-[var(--text-muted)] mb-0.5">
                Place Label
              </label>
              <input
                id={newLabelId}
                type="text"
                value={newLabel}
                onChange={(e) => {
                  setNewLabel(e.target.value);
                  if (placeError) setPlaceError(null);
                }}
                placeholder="e.g. Work or Studio"
                aria-invalid={Boolean(placeError && !newLabel.trim())}
                data-testid={`${testIdPrefix}-new-label`}
                className="bv-input text-xs"
              />
            </div>
            <div>
              <label htmlFor={newAreaId} className="block text-[10px] font-semibold text-[var(--text-muted)] mb-0.5">
                Area / Neighborhood
              </label>
              <input
                id={newAreaId}
                type="text"
                value={newArea}
                onChange={(e) => {
                  setNewArea(e.target.value);
                  if (placeError) setPlaceError(null);
                }}
                placeholder="e.g. Downtown SF"
                aria-invalid={Boolean(placeError && !newArea.trim())}
                data-testid={`${testIdPrefix}-new-area`}
                className="bv-input text-xs"
              />
            </div>
            <div>
              <label htmlFor={newLatId} className="block text-[10px] font-semibold text-[var(--text-muted)] mb-0.5">
                Latitude (optional)
              </label>
              <input
                id={newLatId}
                type="number"
                step="any"
                value={newLat}
                onChange={(e) => {
                  setNewLat(e.target.value);
                  if (placeError) setPlaceError(null);
                }}
                placeholder="e.g. 37.7749"
                className="bv-input text-xs"
              />
            </div>
            <div>
              <label htmlFor={newLngId} className="block text-[10px] font-semibold text-[var(--text-muted)] mb-0.5">
                Longitude (optional)
              </label>
              <input
                id={newLngId}
                type="number"
                step="any"
                value={newLng}
                onChange={(e) => {
                  setNewLng(e.target.value);
                  if (placeError) setPlaceError(null);
                }}
                placeholder="e.g. -122.4194"
                className="bv-input text-xs"
              />
            </div>
          </div>
          {placeError ? (
            <p role="alert" className="text-[11px] font-semibold text-[var(--accent-rose)]">
              {placeError}
            </p>
          ) : null}
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => {
                setShowNewPlace(false);
                setPlaceError(null);
              }}
              className="bv-btn bv-btn-ghost text-xs py-1 px-2"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={savingPlace}
              onClick={() => void handleSaveNewPlace()}
              data-testid={`${testIdPrefix}-save-new-place`}
              className="bv-btn bv-btn-primary text-xs py-1 px-2.5"
            >
              {savingPlace ? 'Saving…' : 'Save & Add'}
            </button>
          </div>
        </div>
      ) : null}
    </fieldset>
  );
}
