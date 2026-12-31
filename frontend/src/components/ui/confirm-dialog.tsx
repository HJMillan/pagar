import { useCallback, useEffect, useId, useRef, useState } from "react";

import { Button } from "@/components/ui/button";

export interface ConfirmOptions {
  title: string;
  description: string;
  confirmLabel: string;
}

interface ConfirmDialogProps extends ConfirmOptions {
  onSettle: (accepted: boolean) => void;
}

function ConfirmDialog({ title, description, confirmLabel, onSettle }: ConfirmDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const acceptedRef = useRef(false);
  const baseId = useId();
  const titleId = `${baseId}-title`;
  const descriptionId = `${baseId}-description`;

  useEffect(() => {
    const dialog = dialogRef.current;
    if (dialog && !dialog.open) {
      dialog.showModal();
    }
  }, []);

  // Always leave through close(): the browser returns focus to the control that opened it.
  const close = (accepted: boolean) => {
    acceptedRef.current = accepted;
    dialogRef.current?.close();
  };

  return (
    <dialog
      ref={dialogRef}
      role="alertdialog"
      aria-labelledby={titleId}
      aria-describedby={descriptionId}
      className="confirm-dialog"
      onClose={() => onSettle(acceptedRef.current)}
      onClick={(event) => {
        if (event.target === dialogRef.current) close(false);
      }}
    >
      <div className="flex flex-col gap-5 p-6">
        <div className="flex flex-col gap-2">
          <h2 id={titleId} className="text-lg font-semibold leading-snug tracking-tight">
            {title}
          </h2>
          <p id={descriptionId} className="text-sm text-muted-foreground">
            {description}
          </p>
        </div>
        {/* Cancel goes first so it receives the initial focus */}
        <div className="flex flex-wrap justify-end gap-2">
          <Button type="button" variant="outline" onClick={() => close(false)}>
            Cancelar
          </Button>
          <Button type="button" variant="destructive" onClick={() => close(true)}>
            {confirmLabel}
          </Button>
        </div>
      </div>
    </dialog>
  );
}

/** Asks before a destructive action. Render `confirmDialog` once in the calling component. */
export function useConfirm() {
  const [options, setOptions] = useState<ConfirmOptions | null>(null);
  const resolverRef = useRef<((accepted: boolean) => void) | null>(null);

  const confirm = useCallback(
    (next: ConfirmOptions) =>
      new Promise<boolean>((resolve) => {
        resolverRef.current?.(false);
        resolverRef.current = resolve;
        setOptions(next);
      }),
    [],
  );

  const handleSettle = (accepted: boolean) => {
    resolverRef.current?.(accepted);
    resolverRef.current = null;
    setOptions(null);
  };

  return {
    confirm,
    confirmDialog: options ? <ConfirmDialog {...options} onSettle={handleSettle} /> : null,
  };
}
