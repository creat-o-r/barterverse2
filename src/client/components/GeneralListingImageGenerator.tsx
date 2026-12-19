import { useEffect, useId, useRef, useState } from 'react';
import { Check, Loader2, RefreshCw, Sparkles, Wand2 } from 'lucide-react';
import {
  GENERAL_IMAGE_STYLE_META,
  GENERAL_IMAGE_STYLES,
  type GeneralImageStyle,
} from '../../core/ai/general-listing-images';
import type {
  GeneratedImageCandidateDTO,
  ItemIntent,
  ItemKind,
} from '../../core/domain/types';
import { api } from '../lib/api';

export interface GeneralListingImageGeneratorProps {
  title: string;
  description: string;
  category: string;
  intent: ItemIntent;
  itemKind: ItemKind;
  subListingNames?: string[];
  existingImageCount: number;
  maxImages?: number;
  disabled?: boolean;
  compact?: boolean;
  testIdPrefix: string;
  onAddImages: (urls: string[]) => void | Promise<void>;
  onNotify: (tone: 'success' | 'error' | 'info', title: string, detail?: string) => void;
}

function dataUrlToFile(dataUrl: string, filename: string, fallbackMime: string): File {
  const commaIdx = dataUrl.indexOf(',');
  const header = commaIdx >= 0 ? dataUrl.slice(0, commaIdx) : '';
  const base64 = commaIdx >= 0 ? dataUrl.slice(commaIdx + 1) : dataUrl;
  const mimeMatch = header.match(/data:([^;]+);base64/i);
  const mimeType = mimeMatch?.[1] || fallbackMime || 'image/png';
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new File([bytes], filename, { type: mimeType });
}

function extensionForMime(mimeType: string): string {
  if (mimeType === 'image/jpeg') return 'jpg';
  if (mimeType === 'image/webp') return 'webp';
  return 'png';
}

export function GeneralListingImageGenerator({
  title,
  description,
  category,
  intent,
  itemKind,
  subListingNames = [],
  existingImageCount,
  maxImages = 5,
  disabled = false,
  compact = false,
  testIdPrefix,
  onAddImages,
  onNotify,
}: GeneralListingImageGeneratorProps) {
  const panelId = useId();
  const hintId = useId();
  const styleGroupName = useId();
  const countGroupName = useId();
  const selectAllRef = useRef<HTMLInputElement>(null);

  const [open, setOpen] = useState(false);
  const [style, setStyle] = useState<GeneralImageStyle>('studio_photo');
  const [count, setCount] = useState<number>(3);
  const [customHint, setCustomHint] = useState('');
  const [generating, setGenerating] = useState(false);
  const [applying, setApplying] = useState(false);
  const [candidates, setCandidates] = useState<GeneratedImageCandidateDTO[]>([]);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [statusMessage, setStatusMessage] = useState('');

  const remainingSlots = Math.max(0, maxImages - existingImageCount);
  const maxSelectable = Math.min(candidates.length, remainingSlots);
  const allSelectableChosen = maxSelectable > 0 && selectedIds.length >= maxSelectable;
  const someSelected = selectedIds.length > 0 && selectedIds.length < maxSelectable;
  const isBusy = disabled || generating || applying;

  useEffect(() => {
    if (selectAllRef.current) {
      selectAllRef.current.indeterminate = someSelected;
    }
  }, [someSelected]);

  useEffect(() => {
    if (remainingSlots === 0 && selectedIds.length > 0) {
      setSelectedIds([]);
    }
  }, [remainingSlots, selectedIds.length]);

  function toggleCandidate(id: string) {
    setSelectedIds((prev) => {
      if (prev.includes(id)) {
        return prev.filter((item) => item !== id);
      }
      if (prev.length >= remainingSlots) {
        return prev;
      }
      return [...prev, id];
    });
  }

  function handleToggleSelectAll() {
    if (allSelectableChosen || selectedIds.length > 0) {
      setSelectedIds([]);
      return;
    }
    setSelectedIds(candidates.slice(0, remainingSlots).map((c) => c.id));
  }

  async function handleGenerate() {
    if (isBusy) return;
    setGenerating(true);
    setStatusMessage('Generating image options…');
    setSelectedIds([]);
    try {
      const res = await api.generateListingImages({
        title: title.trim() || category || 'General Listing',
        description: description.trim(),
        category: category || 'General',
        intent,
        itemKind,
        listingScope: 'general',
        subListingNames: subListingNames.map((s) => s.trim()).filter(Boolean).slice(0, 6),
        style,
        customHint: customHint.trim(),
        count,
      });
      setCandidates(res.candidates);
      const usedFallback = res.candidates.some((c) => c.isFallback);
      setStatusMessage(
        usedFallback
          ? `Generated ${res.candidates.length} preview options (offline studio mode). Select up to ${remainingSlots} to add.`
          : `Generated ${res.candidates.length} image options with ${res.provider}. Select up to ${remainingSlots} to add.`
      );
    } catch (err) {
      const detail = err instanceof Error ? err.message : undefined;
      setStatusMessage(detail ? `Generation failed: ${detail}` : 'Could not generate images.');
      onNotify('error', 'Image generation failed', detail);
    } finally {
      setGenerating(false);
    }
  }

  async function handleAddSelected() {
    if (isBusy || selectedIds.length === 0) return;
    const chosen = candidates.filter((c) => selectedIds.includes(c.id)).slice(0, remainingSlots);
    if (chosen.length === 0) return;

    setApplying(true);
    setStatusMessage(`Uploading ${chosen.length} selected image${chosen.length === 1 ? '' : 's'}…`);
    try {
      const uploadedUrls: string[] = [];
      for (let i = 0; i < chosen.length; i += 1) {
        const cand = chosen[i];
        const ext = extensionForMime(cand.mimeType);
        const file = dataUrlToFile(cand.dataUrl, `generated-${style}-${i + 1}.${ext}`, cand.mimeType);
        const uploaded = await api.uploadImage(file);
        uploadedUrls.push(uploaded.url);
      }
      await onAddImages(uploadedUrls);
      setCandidates((prev) => prev.filter((c) => !selectedIds.includes(c.id)));
      setSelectedIds([]);
      setStatusMessage(
        `Added ${uploadedUrls.length} generated image${uploadedUrls.length === 1 ? '' : 's'} to this listing.`
      );
      onNotify(
        'success',
        `Added ${uploadedUrls.length} generated image${uploadedUrls.length === 1 ? '' : 's'}`,
        'You can reorder or remove them above.'
      );
    } catch (err) {
      const detail = err instanceof Error ? err.message : undefined;
      setStatusMessage(detail ? `Upload failed: ${detail}` : 'Could not upload selected images.');
      onNotify('error', 'Could not add selected images', detail);
    } finally {
      setApplying(false);
    }
  }

  return (
    <div
      className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-subtle)]/40 overflow-hidden"
      data-testid={`${testIdPrefix}-image-gen-container`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
        <div className="flex items-center gap-2 min-w-0">
          <Wand2 className="w-3.5 h-3.5 text-[var(--brand-primary)] shrink-0" aria-hidden="true" />
          <span className="text-[11px] font-medium text-[var(--text-secondary)]">
            {remainingSlots === 0
              ? `Photo limit reached (${maxImages}/${maxImages})`
              : 'Need visuals for your general listing pool? Generate options and pick favorites.'}
          </span>
        </div>
        <button
          type="button"
          aria-expanded={open}
          aria-controls={panelId}
          disabled={disabled || (remainingSlots === 0 && !open)}
          data-testid={`${testIdPrefix}-open-image-gen`}
          onClick={() => setOpen((prev) => !prev)}
          className="bv-btn bv-btn-secondary text-xs py-1 px-2.5 shrink-0"
        >
          <Sparkles className="w-3.5 h-3.5 text-[var(--brand-primary)]" aria-hidden="true" />
          <span>{open ? 'Hide Generator' : 'Generate Relevant Images'}</span>
        </button>
      </div>

      {open ? (
        <div
          id={panelId}
          data-testid={`${testIdPrefix}-image-gen-panel`}
          className={`border-t border-[var(--border-default)] bg-[var(--bg-surface)]/70 ${
            compact ? 'p-3 space-y-3' : 'p-4 space-y-4'
          }`}
        >
          <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-start">
            <fieldset className="sm:col-span-8 border-0 p-0 m-0 space-y-1.5">
              <legend className="text-[11px] font-semibold text-[var(--text-secondary)] mb-1">
                Visual style
              </legend>
              <div className="grid grid-cols-2 gap-1.5">
                {GENERAL_IMAGE_STYLES.map((styleKey) => {
                  const meta = GENERAL_IMAGE_STYLE_META[styleKey];
                  const active = style === styleKey;
                  const radioId = `${styleGroupName}-${styleKey}`;
                  return (
                    <label
                      key={styleKey}
                      htmlFor={radioId}
                      className={`flex items-start gap-2 rounded-lg border px-2.5 py-2 min-h-[44px] cursor-pointer transition-colors ${
                        active
                          ? 'border-[var(--brand-primary)] bg-[var(--brand-soft)]/55 text-[var(--text-primary)]'
                          : 'border-[var(--border-default)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:border-[var(--border-strong)]'
                      }`}
                    >
                      <input
                        id={radioId}
                        type="radio"
                        name={styleGroupName}
                        value={styleKey}
                        checked={active}
                        disabled={isBusy}
                        data-testid={`${testIdPrefix}-style-${styleKey}`}
                        onChange={() => setStyle(styleKey)}
                        className="mt-0.5 accent-[var(--brand-primary)] focus-visible:outline-2 focus-visible:outline-[var(--brand-primary)] focus-visible:outline-offset-2"
                      />
                      <span className="min-w-0 leading-tight">
                        <span className="block text-xs font-semibold text-[var(--text-primary)]">
                          {meta.label}
                        </span>
                        {!compact ? (
                          <span className="block text-[10px] text-[var(--text-muted)] mt-0.5">
                            {meta.hint}
                          </span>
                        ) : null}
                      </span>
                    </label>
                  );
                })}
              </div>
            </fieldset>

            <fieldset className="sm:col-span-4 border-0 p-0 m-0 space-y-1.5">
              <legend className="text-[11px] font-semibold text-[var(--text-secondary)] mb-1">
                Number of options
              </legend>
              <div className="flex flex-wrap gap-1.5">
                {[2, 3, 4].map((num) => {
                  const radioId = `${countGroupName}-${num}`;
                  const active = count === num;
                  return (
                    <label
                      key={num}
                      htmlFor={radioId}
                      className={`inline-flex items-center gap-1.5 rounded-lg border px-3 min-h-[44px] cursor-pointer text-xs font-semibold transition-colors ${
                        active
                          ? 'border-[var(--brand-primary)] bg-[var(--brand-soft)]/55 text-[var(--text-primary)]'
                          : 'border-[var(--border-default)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:border-[var(--border-strong)]'
                      }`}
                    >
                      <input
                        id={radioId}
                        type="radio"
                        name={countGroupName}
                        value={num}
                        checked={active}
                        disabled={isBusy}
                        data-testid={`${testIdPrefix}-count-${num}`}
                        onChange={() => setCount(num)}
                        className="accent-[var(--brand-primary)] focus-visible:outline-2 focus-visible:outline-[var(--brand-primary)] focus-visible:outline-offset-2"
                      />
                      <span>{num}</span>
                    </label>
                  );
                })}
              </div>
            </fieldset>
          </div>

          <div className="flex flex-col sm:flex-row sm:items-end gap-2">
            <div className="flex-1 min-w-0">
              <label
                htmlFor={hintId}
                className="block text-[11px] font-semibold text-[var(--text-secondary)] mb-1"
              >
                Focus / details to highlight (optional)
              </label>
              <input
                id={hintId}
                type="text"
                maxLength={240}
                value={customHint}
                disabled={isBusy}
                data-testid={`${testIdPrefix}-image-hint`}
                onChange={(e) => setCustomHint(e.target.value)}
                placeholder="e.g. bright wooden workbench, softbox, stands & cables"
                className="bv-input text-xs"
              />
            </div>
            <button
              type="button"
              disabled={isBusy || remainingSlots === 0}
              data-testid={`${testIdPrefix}-generate-images-btn`}
              onClick={() => void handleGenerate()}
              className="bv-btn bv-btn-primary text-xs py-2 px-3.5 shrink-0"
            >
              {generating ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                  <span>Generating…</span>
                </>
              ) : candidates.length > 0 ? (
                <>
                  <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Regenerate</span>
                </>
              ) : (
                <>
                  <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Generate Options</span>
                </>
              )}
            </button>
          </div>

          {statusMessage ? (
            <p
              role="status"
              aria-live="polite"
              className="text-[11px] text-[var(--text-secondary)] m-0"
            >
              {statusMessage}
            </p>
          ) : null}

          {candidates.length > 0 ? (
            <div className="space-y-2.5" data-testid={`${testIdPrefix}-generated-grid`}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="inline-flex items-center gap-2 min-h-[44px] cursor-pointer text-xs font-semibold text-[var(--text-primary)]">
                  <input
                    ref={selectAllRef}
                    type="checkbox"
                    checked={allSelectableChosen}
                    disabled={isBusy || remainingSlots === 0}
                    onChange={handleToggleSelectAll}
                    className="w-4 h-4 accent-[var(--brand-primary)] cursor-pointer focus-visible:outline-2 focus-visible:outline-[var(--brand-primary)] focus-visible:outline-offset-2"
                  />
                  <span>
                    Select all ({selectedIds.length}/{Math.min(candidates.length, remainingSlots)} max)
                  </span>
                </label>

                <button
                  type="button"
                  disabled={isBusy || selectedIds.length === 0}
                  data-testid={`${testIdPrefix}-apply-selected-images`}
                  onClick={() => void handleAddSelected()}
                  className="bv-btn bv-btn-primary text-xs py-1.5 px-3"
                >
                  {applying ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                      <span>Adding…</span>
                    </>
                  ) : (
                    <>
                      <Check className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Add Selected ({selectedIds.length})</span>
                    </>
                  )}
                </button>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                {candidates.map((cand, idx) => {
                  const checked = selectedIds.includes(cand.id);
                  const limitReached = !checked && selectedIds.length >= remainingSlots;
                  const checkboxId = `${panelId}-cand-${idx}`;
                  return (
                    <div
                      key={cand.id}
                      className={`rounded-xl overflow-hidden border transition-all bg-[var(--bg-surface)] ${
                        checked
                          ? 'border-[var(--brand-primary)] ring-2 ring-[color-mix(in_srgb,var(--brand-primary)_28%,transparent)]'
                          : 'border-[var(--border-default)]'
                      } ${limitReached ? 'opacity-55' : ''}`}
                    >
                      <label
                        htmlFor={checkboxId}
                        className={`block cursor-pointer ${limitReached ? 'cursor-not-allowed' : ''}`}
                      >
                        <div className="relative aspect-[16/10] w-full bg-[var(--bg-subtle)] overflow-hidden">
                          <img
                            src={cand.dataUrl}
                            alt={cand.label}
                            className="w-full h-full object-cover block"
                          />
                          {checked ? (
                            <span
                              className="absolute top-1.5 right-1.5 inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-bold shadow-sm"
                              style={{
                                backgroundColor: 'var(--brand-primary)',
                                color: 'var(--brand-primary-fg)',
                              }}
                            >
                              <Check className="w-3 h-3" aria-hidden="true" />
                              <span>Selected</span>
                            </span>
                          ) : null}
                        </div>
                        <div className="flex items-center gap-2 px-2.5 py-2 min-h-[44px]">
                          <input
                            id={checkboxId}
                            type="checkbox"
                            checked={checked}
                            disabled={isBusy || limitReached}
                            data-testid={`${testIdPrefix}-gen-select-${idx}`}
                            onChange={() => toggleCandidate(cand.id)}
                            className="w-4 h-4 shrink-0 accent-[var(--brand-primary)] cursor-pointer focus-visible:outline-2 focus-visible:outline-[var(--brand-primary)] focus-visible:outline-offset-2 disabled:cursor-not-allowed"
                          />
                          <span className="text-[11px] font-semibold text-[var(--text-primary)] leading-tight line-clamp-2">
                            {cand.label}
                          </span>
                        </div>
                      </label>
                    </div>
                  );
                })}
              </div>
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
