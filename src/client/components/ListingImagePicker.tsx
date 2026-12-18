import { useId, useRef, useState } from 'react';
import { ImagePlus, Loader2, Star, Upload, X } from 'lucide-react';
import { api } from '../lib/api';

export interface UploadedImageMeta {
  url: string;
  key: string;
  name?: string;
  mimeType?: string;
}

export interface ListingImagePickerProps {
  images: string[];
  onChange: (nextUrls: string[]) => void | Promise<void>;
  onUploadedMeta?: (meta: UploadedImageMeta[]) => void;
  onNotify: (tone: 'success' | 'error' | 'info', title: string, detail?: string) => void;
  maxImages?: number;
  compact?: boolean;
  disabled?: boolean;
  label?: string;
  testIdPrefix?: string;
}

const ACCEPTED_TYPES = 'image/png,image/jpeg,image/webp,image/gif';

export function ListingImagePicker({
  images,
  onChange,
  onUploadedMeta,
  onNotify,
  maxImages = 5,
  compact = false,
  disabled = false,
  label = 'Photos',
  testIdPrefix,
}: ListingImagePickerProps) {
  const inputId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const imagesRef = useRef(images);
  imagesRef.current = images;

  const [uploadProgress, setUploadProgress] = useState<{ current: number; total: number } | null>(
    null
  );
  const [dragging, setDragging] = useState(false);

  const isBusy = disabled || uploadProgress !== null;
  const remainingSlots = Math.max(0, maxImages - images.length);

  async function uploadFiles(rawFiles: File[]) {
    if (isBusy) return;
    const validFiles = rawFiles.filter(
      (f) => f.type.startsWith('image/') || /\.(png|jpe?g|webp|gif)$/i.test(f.name)
    );
    if (validFiles.length === 0) return;

    const currentUrls = imagesRef.current;
    const slots = Math.max(0, maxImages - currentUrls.length);
    if (slots === 0) {
      onNotify('info', `Maximum ${maxImages} photos allowed`);
      return;
    }

    const queue = validFiles.slice(0, slots);
    const uploadedUrls: string[] = [];
    const uploadedMeta: UploadedImageMeta[] = [];
    setUploadProgress({ current: 1, total: queue.length });

    try {
      for (let i = 0; i < queue.length; i += 1) {
        setUploadProgress({ current: i + 1, total: queue.length });
        const file = queue[i];
        const res = await api.uploadImage(file);
        uploadedUrls.push(res.url);
        uploadedMeta.push({
          url: res.url,
          key: res.key,
          name: file.name || undefined,
          mimeType: file.type || undefined,
        });
      }

      if (uploadedUrls.length > 0) {
        onUploadedMeta?.(uploadedMeta);
        await onChange([...imagesRef.current, ...uploadedUrls]);
      }

      if (validFiles.length > slots) {
        onNotify(
          'info',
          `Added ${uploadedUrls.length} photo(s)`,
          `Limit is ${maxImages} photos per listing.`
        );
      }
    } catch (err) {
      if (uploadedUrls.length > 0) {
        onUploadedMeta?.(uploadedMeta);
        await onChange([...imagesRef.current, ...uploadedUrls]);
      }
      onNotify('error', 'Image upload failed', err instanceof Error ? err.message : undefined);
    } finally {
      setUploadProgress(null);
    }
  }

  function handleFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const files = Array.from(e.target.files ?? []);
    e.target.value = '';
    if (files.length > 0) {
      void uploadFiles(files);
    }
  }

  function handleDrop(e: React.DragEvent<HTMLDivElement>) {
    e.preventDefault();
    setDragging(false);
    if (isBusy || remainingSlots === 0) return;
    const files = Array.from(e.dataTransfer.files ?? []);
    if (files.length > 0) {
      void uploadFiles(files);
    }
  }

  function handlePaste(e: React.ClipboardEvent<HTMLDivElement>) {
    if (isBusy || remainingSlots === 0) return;
    const files: File[] = [];
    for (const item of Array.from(e.clipboardData.items ?? [])) {
      if (item.kind === 'file' && item.type.startsWith('image/')) {
        const file = item.getAsFile();
        if (file) files.push(file);
      }
    }
    if (files.length > 0) {
      e.preventDefault();
      void uploadFiles(files);
    }
  }

  function handleSetCover(index: number) {
    if (isBusy || index <= 0 || index >= images.length) return;
    const chosen = images[index];
    const next = [chosen, ...images.filter((_, i) => i !== index)];
    void onChange(next);
  }

  function handleRemove(index: number) {
    if (isBusy) return;
    const next = images.filter((_, i) => i !== index);
    void onChange(next);
  }

  return (
    <div
      className="space-y-2"
      onPaste={handlePaste}
      data-testid={testIdPrefix ? `${testIdPrefix}-image-picker` : undefined}
    >
      <div className="flex items-center justify-between gap-2">
        <label
          htmlFor={inputId}
          className="text-xs font-semibold text-[var(--text-secondary)] inline-flex items-center gap-1.5"
        >
          <ImagePlus className="w-3.5 h-3.5 text-[var(--brand-primary)]" aria-hidden="true" />
          <span>
            {label} ({images.length}/{maxImages})
          </span>
        </label>

        {compact || images.length > 0 ? (
          <button
            type="button"
            disabled={isBusy || remainingSlots === 0}
            onClick={() => inputRef.current?.click()}
            className="bv-btn bv-btn-secondary text-xs py-1 px-2.5"
          >
            {uploadProgress ? (
              <>
                <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                <span>
                  Uploading {uploadProgress.current}/{uploadProgress.total}…
                </span>
              </>
            ) : (
              <>
                <ImagePlus className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Add Photo{remainingSlots > 1 ? 's' : ''}</span>
              </>
            )}
          </button>
        ) : null}
      </div>

      <input
        ref={inputRef}
        id={inputId}
        type="file"
        accept={ACCEPTED_TYPES}
        multiple
        disabled={isBusy || remainingSlots === 0}
        onChange={handleFileChange}
        data-testid={testIdPrefix ? `${testIdPrefix}-image-input` : undefined}
        className="sr-only"
      />

      {!compact && images.length === 0 ? (
        <div
          role="button"
          tabIndex={isBusy ? -1 : 0}
          onClick={() => {
            if (!isBusy) inputRef.current?.click();
          }}
          onKeyDown={(e) => {
            if (!isBusy && (e.key === 'Enter' || e.key === ' ')) {
              e.preventDefault();
              inputRef.current?.click();
            }
          }}
          onDragOver={(e) => {
            e.preventDefault();
            if (!isBusy && remainingSlots > 0) setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={handleDrop}
          aria-label="Drop photos here or click to upload"
          className={`rounded-xl border-2 border-dashed p-5 text-center transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-[var(--brand-primary)] focus-visible:outline-offset-2 ${
            dragging
              ? 'border-[var(--brand-primary)] bg-[var(--brand-soft)]/35'
              : 'border-[var(--border-strong)] bg-[var(--bg-subtle)]/40 hover:border-[var(--brand-primary)]/60'
          }`}
        >
          {uploadProgress ? (
            <div className="flex flex-col items-center gap-1.5 text-xs text-[var(--text-secondary)]">
              <Loader2 className="w-5 h-5 animate-spin text-[var(--brand-primary)]" aria-hidden="true" />
              <span className="font-semibold text-[var(--text-primary)]">
                Uploading {uploadProgress.current}/{uploadProgress.total}…
              </span>
            </div>
          ) : (
            <div className="flex flex-col items-center gap-1 text-xs">
              <Upload className="w-5 h-5 text-[var(--brand-primary)]" aria-hidden="true" />
              <span className="font-semibold text-[var(--text-primary)]">
                Drop photos here or click to upload
              </span>
              <span className="text-[11px] text-[var(--text-muted)]">
                PNG, JPG, WebP, GIF · up to 5 MB · You can also paste from clipboard
              </span>
            </div>
          )}
        </div>
      ) : null}

      {images.length > 0 ? (
        <div
          onDragOver={(e) => {
            e.preventDefault();
            if (!isBusy && remainingSlots > 0) setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={handleDrop}
          className={`flex flex-wrap gap-2.5 rounded-xl p-1.5 transition-colors ${
            dragging ? 'bg-[var(--brand-soft)]/30 ring-2 ring-[var(--brand-primary)]/40' : ''
          }`}
        >
          {images.map((url, idx) => (
            <div
              key={`${url}-${idx}`}
              className="relative group rounded-xl border border-[var(--border-default)] bg-[var(--bg-subtle)] overflow-hidden shrink-0"
            >
              <img
                src={url}
                alt={`Photo ${idx + 1}`}
                className={`${compact ? 'w-16 h-16' : 'w-20 h-20'} object-cover block`}
              />

              {idx === 0 ? (
                <span
                  className="absolute bottom-1 left-1 rounded-md px-1.5 py-0.5 text-[10px] font-bold leading-none shadow-sm"
                  style={{
                    backgroundColor: 'var(--brand-primary)',
                    color: 'var(--brand-primary-fg)',
                  }}
                >
                  Cover
                </span>
              ) : (
                <button
                  type="button"
                  disabled={isBusy}
                  onClick={() => handleSetCover(idx)}
                  aria-label="Set as cover photo"
                  title="Set as cover photo"
                  className="absolute bottom-1 left-1 rounded-md bg-black/70 text-white hover:bg-black/90 p-1 border-0 cursor-pointer transition-colors"
                >
                  <Star className="w-3 h-3" aria-hidden="true" />
                </button>
              )}

              <button
                type="button"
                disabled={isBusy}
                onClick={() => handleRemove(idx)}
                aria-label="Remove photo"
                title="Remove photo"
                className="absolute top-1 right-1 rounded-full bg-[var(--accent-rose)] text-white p-1 border-0 cursor-pointer shadow-sm hover:opacity-90"
              >
                <X className="w-3 h-3" aria-hidden="true" />
              </button>
            </div>
          ))}
        </div>
      ) : null}
    </div>
  );
}
