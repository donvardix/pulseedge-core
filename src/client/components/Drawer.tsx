import { useEffect, useId, useRef, type ReactNode } from 'react';
import { X } from 'lucide-react';
import { t } from '../i18n';

function useDialogController(open: boolean, onClose: () => void) {
  const dialogRef = useRef<HTMLDialogElement | null>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (open && !dialog.open) {
      dialog.showModal();
    } else if (!open && dialog.open) {
      dialog.close();
    }
  }, [open]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    const handleClose = () => {
      dialog.returnValue = '';
      onClose();
    };
    dialog.addEventListener('close', handleClose);

    // Fallback light-dismiss when native closedBy is unsupported
    if (!('closedBy' in HTMLDialogElement.prototype)) {
      let pressedOutside = false;
      const isOutside = (e: PointerEvent) => {
        const rect = dialog.getBoundingClientRect();
        return (
          e.clientX < rect.left ||
          e.clientX > rect.right ||
          e.clientY < rect.top ||
          e.clientY > rect.bottom
        );
      };
      const onPointerDown = (e: PointerEvent) => {
        pressedOutside = isOutside(e);
      };
      const onPointerUp = (e: PointerEvent) => {
        if (pressedOutside && isOutside(e) && dialog.open) {
          dialog.close();
        }
      };
      dialog.addEventListener('pointerdown', onPointerDown);
      dialog.addEventListener('pointerup', onPointerUp);
      return () => {
        dialog.removeEventListener('close', handleClose);
        dialog.removeEventListener('pointerdown', onPointerDown);
        dialog.removeEventListener('pointerup', onPointerUp);
      };
    }

    return () => {
      dialog.removeEventListener('close', handleClose);
    };
  }, [onClose]);

  return dialogRef;
}

export function Drawer({
  open,
  onClose,
  title,
  subtitle,
  children,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  children: ReactNode;
}) {
  const titleId = useId();
  const dialogRef = useDialogController(open, onClose);

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      {...({ closedby: 'any' } as Record<string, string>)}
      className="m-0 ml-auto h-dvh max-h-dvh w-full max-w-2xl border-l border-pe-border bg-pe-bg p-0 text-zinc-100 open:flex open:flex-col"
    >
      <div className="flex items-start justify-between border-b border-pe-border px-5 py-4">
        <div>
          <h1 id={titleId} className="text-base font-semibold text-zinc-100">
            {title}
          </h1>
          {subtitle && <p className="mt-0.5 text-xs text-zinc-400">{subtitle}</p>}
        </div>
        <button
          type="button"
          onClick={() => dialogRef.current?.close()}
          aria-label={t('common.close')}
          className="rounded-lg border border-pe-border bg-pe-surface p-1.5 text-zinc-400 transition-colors hover:bg-pe-hover hover:text-zinc-100"
        >
          <X className="h-4 w-4" />
        </button>
      </div>
      <div className="flex-1 overflow-y-auto p-5">{children}</div>
    </dialog>
  );
}

const MODAL_SIZE_CLASS = {
  md: 'max-w-md',
  lg: 'max-w-2xl',
  xl: 'max-w-3xl',
} as const;

export function ModalDialog({
  open,
  onClose,
  title,
  subtitle,
  headerExtra,
  size = 'md',
  children,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: ReactNode;
  headerExtra?: ReactNode;
  size?: keyof typeof MODAL_SIZE_CLASS;
  children: ReactNode;
}) {
  const titleId = useId();
  const dialogRef = useDialogController(open, onClose);

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      {...({ closedby: 'any' } as Record<string, string>)}
      className={`m-auto w-[calc(100%-2rem)] ${MODAL_SIZE_CLASS[size]} max-h-[88dvh] rounded-xl border border-pe-border bg-pe-surface p-0 text-zinc-100 open:flex open:flex-col`}
    >
      <div className="flex shrink-0 items-start justify-between gap-3 border-b border-pe-border px-5 py-3.5">
        <div className="min-w-0">
          <h1 id={titleId} className="truncate text-sm font-semibold text-zinc-100">
            {title}
          </h1>
          {subtitle && <div className="mt-0.5 text-xs text-zinc-400">{subtitle}</div>}
        </div>
        <div className="flex shrink-0 items-center gap-2">
          {headerExtra}
          <button
            type="button"
            onClick={() => dialogRef.current?.close()}
            aria-label={t('common.close')}
            className="rounded-lg p-1 text-zinc-400 hover:bg-pe-hover hover:text-zinc-100"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>
      <div className="flex-1 overflow-y-auto p-5">{children}</div>
    </dialog>
  );
}
