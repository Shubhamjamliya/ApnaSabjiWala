import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";

export interface ConfirmOptions {
  title: string;
  message: ReactNode;
  /** Highlighted warning shown below the message */
  warning?: ReactNode;
  confirmText?: string;
  cancelText?: string;
  /** danger = red (deletes), warning = amber (edits that affect money/status) */
  variant?: "danger" | "warning";
}

interface PendingConfirm extends ConfirmOptions {
  resolve: (confirmed: boolean) => void;
}

const VARIANT_STYLES = {
  danger: {
    iconBg: "bg-red-100",
    iconColor: "text-red-600",
    warningBox: "bg-red-50 border-red-200 text-red-800",
    button: "bg-red-600 hover:bg-red-700 focus:ring-red-500",
  },
  warning: {
    iconBg: "bg-amber-100",
    iconColor: "text-amber-600",
    warningBox: "bg-amber-50 border-amber-200 text-amber-800",
    button: "bg-amber-600 hover:bg-amber-700 focus:ring-amber-500",
  },
};

function ConfirmDialog({ pending, onClose }: { pending: PendingConfirm; onClose: (confirmed: boolean) => void }) {
  const variant = pending.variant || "danger";
  const styles = VARIANT_STYLES[variant];
  const cancelRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    cancelRef.current?.focus();
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  return (
    <div
      className="fixed inset-0 z-[100] flex items-center justify-center bg-black/50 p-4"
      onClick={() => onClose(false)}
      role="presentation">
      <div
        className="w-full max-w-md rounded-xl bg-white shadow-2xl"
        onClick={(e) => e.stopPropagation()}
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="confirm-dialog-title">
        <div className="flex gap-4 p-6">
          <div className={`flex h-11 w-11 flex-shrink-0 items-center justify-center rounded-full ${styles.iconBg}`}>
            <svg
              width="22"
              height="22"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              className={styles.iconColor}>
              <path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z" />
              <line x1="12" y1="9" x2="12" y2="13" />
              <line x1="12" y1="17" x2="12.01" y2="17" />
            </svg>
          </div>
          <div className="min-w-0 flex-1">
            <h3 id="confirm-dialog-title" className="text-lg font-semibold text-neutral-900">
              {pending.title}
            </h3>
            <div className="mt-2 text-sm text-neutral-600">{pending.message}</div>
            {pending.warning && (
              <div className={`mt-3 rounded-lg border px-3 py-2 text-xs font-medium ${styles.warningBox}`}>
                {pending.warning}
              </div>
            )}
          </div>
        </div>
        <div className="flex justify-end gap-2 rounded-b-xl border-t border-neutral-100 bg-neutral-50 px-6 py-3">
          <button
            ref={cancelRef}
            type="button"
            onClick={() => onClose(false)}
            className="rounded-lg border border-neutral-300 bg-white px-4 py-2 text-sm font-medium text-neutral-700 hover:bg-neutral-100">
            {pending.cancelText || "Cancel"}
          </button>
          <button
            type="button"
            onClick={() => onClose(true)}
            className={`rounded-lg px-4 py-2 text-sm font-medium text-white focus:outline-none focus:ring-2 focus:ring-offset-2 ${styles.button}`}>
            {pending.confirmText || (variant === "danger" ? "Delete" : "Confirm")}
          </button>
        </div>
      </div>
    </div>
  );
}

/**
 * Promise-based confirmation popup.
 *
 *   const [confirm, confirmDialog] = useConfirm();
 *   if (!(await confirm({ title, message, warning }))) return;
 *   ...
 *   return <>{...}{confirmDialog}</>;
 */
export function useConfirm(): [(options: ConfirmOptions) => Promise<boolean>, ReactNode] {
  const [pending, setPending] = useState<PendingConfirm | null>(null);

  const confirm = useCallback(
    (options: ConfirmOptions) =>
      new Promise<boolean>((resolve) => {
        setPending({ ...options, resolve });
      }),
    []
  );

  const handleClose = useCallback(
    (confirmed: boolean) => {
      pending?.resolve(confirmed);
      setPending(null);
    },
    [pending]
  );

  const dialog = pending ? <ConfirmDialog pending={pending} onClose={handleClose} /> : null;
  return [confirm, dialog];
}
