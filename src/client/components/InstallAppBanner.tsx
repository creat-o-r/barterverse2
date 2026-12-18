import { Download, PlusSquare, Share, Smartphone, X } from 'lucide-react';
import { ModalDialog } from './ModalDialog';
import type { PwaInstallState } from '../lib/pwa';

interface InstallAppBannerProps {
  pwa: PwaInstallState;
}

export function InstallAppBanner({ pwa }: InstallAppBannerProps) {
  return (
    <>
      {pwa.updateAvailable ? (
        <div
          data-testid="sw-update-banner"
          className="mx-auto w-full max-w-7xl px-4 sm:px-6 pt-3"
        >
          <div className="bv-card px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 border-[var(--brand-primary)] bg-[var(--brand-soft)]/35">
            <p className="text-xs font-medium text-[var(--text-primary)]">
              A newer version of BarterVerse is ready.
            </p>
            <button
              type="button"
              onClick={pwa.applyUpdate}
              className="bv-btn bv-btn-primary text-xs py-1 px-2.5"
            >
              Reload to update
            </button>
          </div>
        </div>
      ) : null}

      {pwa.showInstallBanner ? (
        <div
          data-testid="install-app-banner"
          className="mx-auto w-full max-w-7xl px-4 sm:px-6 pt-3"
        >
          <div className="bv-card px-3.5 py-2.5 flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <img
                src="/icons/icon-192.png"
                alt=""
                className="w-8 h-8 rounded-lg shrink-0"
              />
              <div className="min-w-0">
                <p className="text-xs font-bold text-[var(--text-primary)] truncate">
                  Install BarterVerse
                </p>
                <p className="text-[11px] text-[var(--text-secondary)] truncate">
                  {pwa.needsIosInstallGuide
                    ? 'Add to Home Screen for full-screen access and trade alerts.'
                    : 'Get instant trade & chat notifications on your home screen.'}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                data-testid="install-app-banner-cta"
                onClick={() => void pwa.promptInstall()}
                className="bv-btn bv-btn-primary text-xs py-1.5 px-2.5"
              >
                <Download className="w-3.5 h-3.5" aria-hidden="true" />
                <span>{pwa.needsIosInstallGuide ? 'How to install' : 'Install'}</span>
              </button>
              <button
                type="button"
                onClick={pwa.dismissInstallBanner}
                aria-label="Dismiss install banner"
                className="bv-btn bv-btn-ghost p-1.5"
              >
                <X className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            </div>
          </div>
        </div>
      ) : null}

      <ModalDialog
        open={pwa.iosGuideOpen}
        onClose={pwa.closeIosGuide}
        title="Install BarterVerse on iPhone & iPad"
        subtitle="Add to your Home Screen for native full-screen speed and push alerts"
        size="sm"
      >
        <div className="space-y-4 text-xs text-[var(--text-secondary)]">
          <div className="flex items-center gap-3 rounded-xl bg-[var(--bg-subtle)] p-3">
            <img src="/icons/apple-touch-icon.png" alt="" className="w-11 h-11 rounded-xl shrink-0" />
            <div>
              <p className="font-bold text-[var(--text-primary)]">BarterVerse App</p>
              <p className="text-[11px] text-[var(--text-muted)]">
                Required on iOS 16.4+ to receive background Web Push notifications.
              </p>
            </div>
          </div>

          <ol className="space-y-3 pl-0 list-none">
            <li className="flex items-start gap-2.5">
              <span className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-[var(--brand-soft)] text-[var(--brand-soft-fg)] font-bold shrink-0">
                1
              </span>
              <span>
                Tap the <Share className="inline w-3.5 h-3.5 mx-0.5 text-[var(--brand-primary)]" aria-hidden="true" />{' '}
                <strong>Share</strong> button in Safari&apos;s toolbar.
              </span>
            </li>
            <li className="flex items-start gap-2.5">
              <span className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-[var(--brand-soft)] text-[var(--brand-soft-fg)] font-bold shrink-0">
                2
              </span>
              <span>
                Scroll down and choose{' '}
                <PlusSquare className="inline w-3.5 h-3.5 mx-0.5 text-[var(--brand-primary)]" aria-hidden="true" />{' '}
                <strong>Add to Home Screen</strong>.
              </span>
            </li>
            <li className="flex items-start gap-2.5">
              <span className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-[var(--brand-soft)] text-[var(--brand-soft-fg)] font-bold shrink-0">
                3
              </span>
              <span>
                Open <Smartphone className="inline w-3.5 h-3.5 mx-0.5 text-[var(--brand-primary)]" aria-hidden="true" />{' '}
                <strong>BarterVerse</strong> from your Home Screen and tap{' '}
                <strong>Enable push alerts</strong>.
              </span>
            </li>
          </ol>

          <div className="flex justify-end pt-1">
            <button type="button" onClick={pwa.closeIosGuide} className="bv-btn bv-btn-primary text-xs">
              Got it
            </button>
          </div>
        </div>
      </ModalDialog>
    </>
  );
}
