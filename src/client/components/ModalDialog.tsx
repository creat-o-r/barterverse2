import { useEffect, useId, useRef, type ReactNode } from 'react';
import { X } from 'lucide-react';

export interface ModalDialogProps {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  closedBy?: 'any' | 'closerequest' | 'none';
  size?: 'sm' | 'md' | 'lg' | 'xl' | 'full';
  hideHeader?: boolean;
  headerActions?: ReactNode;
  children: ReactNode;
}

export function ModalDialog({
  open,
  onClose,
  title,
  subtitle,
  closedBy = 'any',
  size = 'md',
  hideHeader = false,
  headerActions,
  children,
}: ModalDialogProps) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;

    if (open && !dialog.open) {
      dialog.showModal();
    } else if (!open && dialog.open) {
      dialog.close();
    }
  }, [open]);

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;

    const handleClose = () => {
      dialog.returnValue = '';
      onCloseRef.current();
    };

    const handleCancel = (e: Event) => {
      if (closedBy === 'none') {
        e.preventDefault();
      }
    };

    dialog.addEventListener('close', handleClose);
    dialog.addEventListener('cancel', handleCancel);

    // Progressive-enhancement light-dismiss fallback when closedBy is unsupported
    let cleanupFallback: (() => void) | undefined;
    if (closedBy === 'any' && !('closedBy' in HTMLDialogElement.prototype)) {
      let pressedOutside = false;
      const isOutside = (e: PointerEvent) => {
        const r = dialog.getBoundingClientRect();
        return (
          e.clientX < r.left ||
          e.clientX > r.right ||
          e.clientY < r.top ||
          e.clientY > r.bottom
        );
      };
      const onPointerDown = (e: PointerEvent) => {
        pressedOutside = isOutside(e);
      };
      const onPointerUp = (e: PointerEvent) => {
        if (pressedOutside && isOutside(e)) {
          dialog.close();
        }
        pressedOutside = false;
      };
      dialog.addEventListener('pointerdown', onPointerDown);
      dialog.addEventListener('pointerup', onPointerUp);
      cleanupFallback = () => {
        dialog.removeEventListener('pointerdown', onPointerDown);
        dialog.removeEventListener('pointerup', onPointerUp);
      };
    }

    return () => {
      dialog.removeEventListener('close', handleClose);
      dialog.removeEventListener('cancel', handleCancel);
      cleanupFallback?.();
    };
  }, [closedBy]);

  const dialogExtraAttrs: Record<string, string> = {
    closedby: closedBy,
  };

  return (
    <dialog
      ref={ref}
      aria-labelledby={hideHeader ? undefined : titleId}
      aria-label={hideHeader ? title : undefined}
      data-size={size}
      {...dialogExtraAttrs}
      className="text-left"
    >
      {hideHeader ? (
        <div className="flex flex-col flex-1 min-h-0 overflow-hidden">{children}</div>
      ) : (
        <>
          <header className="flex items-start justify-between gap-4 border-b border-[var(--border-default)] px-5 py-4 shrink-0">
            <div className="min-w-0">
              <h1
                id={titleId}
                className="text-lg font-bold tracking-tight text-[var(--text-primary)] m-0"
              >
                {title}
              </h1>
              {subtitle ? (
                <p className="mt-0.5 text-xs text-[var(--text-muted)]">{subtitle}</p>
              ) : null}
            </div>
            <div className="flex items-center gap-2 shrink-0">
              {headerActions}
              <button
                type="button"
                onClick={() => ref.current?.close()}
                aria-label={`Close ${title}`}
                className="bv-btn bv-btn-ghost p-1.5 rounded-lg"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </header>
          <div className="overflow-y-auto px-5 py-4 flex-1">{children}</div>
        </>
      )}
    </dialog>
  );
}
