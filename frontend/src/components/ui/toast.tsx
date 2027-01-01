import { useSyncExternalStore } from "react";
import { AlertCircle, Info, X } from "lucide-react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";

import { CheckmarkDraw } from "@/components/motion/CheckmarkDraw";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export type ToastVariant = "success" | "error" | "info";

export interface ToastAction {
  label: string;
  onClick: () => void;
}

export interface ToastItem {
  id: string;
  variant: ToastVariant;
  message: string;
  action?: ToastAction;
}

const DURATION_MS = 4200;
/** Longer, because there is something to read, decide and press. */
const ACTION_DURATION_MS = 10_000;

let toasts: ToastItem[] = [];
const listeners = new Set<() => void>();
const timers = new Map<string, ReturnType<typeof setTimeout>>();
let counter = 0;

function emit() {
  listeners.forEach((listener) => listener());
}

function dismissToast(id: string) {
  stopTimer(id);
  const next = toasts.filter((item) => item.id !== id);
  if (next.length !== toasts.length) {
    toasts = next;
    emit();
  }
}

/** Closes the notice after its time. Called again when the person moves away from it. */
function startTimer({ id, action }: ToastItem) {
  stopTimer(id);
  timers.set(
    id,
    setTimeout(() => dismissToast(id), action ? ACTION_DURATION_MS : DURATION_MS),
  );
}

function stopTimer(id: string) {
  clearTimeout(timers.get(id));
  timers.delete(id);
}

function pushToast(variant: ToastVariant, message: string, action?: ToastAction): string {
  counter += 1;
  const id = `toast-${counter}`;
  const kept = toasts.slice(-4);
  if (toasts.length >= 5) {
    const keptIds = new Set(kept.map((item) => item.id));
    for (const [existingId, existingTimer] of timers.entries()) {
      if (!keptIds.has(existingId)) {
        clearTimeout(existingTimer);
        timers.delete(existingId);
      }
    }
  }
  const item: ToastItem = { id, variant, message, action };
  toasts = [...kept, item];
  emit();
  startTimer(item);
  return id;
}

function clearToasts() {
  timers.forEach((timer) => clearTimeout(timer));
  timers.clear();
  if (toasts.length > 0) {
    toasts = [];
    emit();
  }
}

export const toast = {
  success: (message: string, action?: ToastAction) => pushToast("success", message, action),
  error: (message: string, action?: ToastAction) => pushToast("error", message, action),
  info: (message: string, action?: ToastAction) => pushToast("info", message, action),
  dismiss: dismissToast,
  clear: clearToasts,
};

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function getSnapshot(): ToastItem[] {
  return toasts;
}

export function Toaster() {
  const items = useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
  const prefersReduced = useReducedMotion();

  return (
    <div
      role="region"
      aria-live="polite"
      aria-label="Notificaciones"
      className="pointer-events-none fixed right-4 bottom-20 z-50 flex w-[calc(100vw-2rem)] max-w-sm flex-col gap-2 pb-[env(safe-area-inset-bottom)] lg:bottom-4 lg:pb-0"
    >
      <AnimatePresence initial={false}>
        {items.map((item) => (
          <motion.div
            key={item.id}
            role="status"
            layout
            onMouseEnter={() => stopTimer(item.id)}
            onMouseLeave={() => startTimer(item)}
            onFocus={() => stopTimer(item.id)}
            onBlur={() => startTimer(item)}
            initial={prefersReduced ? { opacity: 1 } : { opacity: 0, y: 16, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={prefersReduced ? { opacity: 0 } : { opacity: 0, y: 10, scale: 0.96 }}
            transition={
              prefersReduced
                ? { duration: 0 }
                : { duration: 0.2, ease: [0.22, 1, 0.36, 1] }
            }
            className={cn(
              "pointer-events-auto flex items-center gap-3 rounded-xl border bg-popover/95 px-4 py-3 text-sm text-popover-foreground shadow-lg backdrop-blur-md",
              item.variant === "success" && "border-success/40",
              item.variant === "error" && "border-destructive/40",
              item.variant === "info" && "border-border",
            )}
          >
            {item.variant === "success" ? (
              <CheckmarkDraw className="text-success" size={18} />
            ) : item.variant === "error" ? (
              <AlertCircle className="size-4.5 shrink-0 text-destructive" />
            ) : (
              <Info className="size-4.5 shrink-0 text-category-1" />
            )}

            <span className="min-w-0 flex-1 leading-snug">{item.message}</span>

            {item.action ? (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => {
                  toast.dismiss(item.id);
                  item.action?.onClick();
                }}
              >
                {item.action.label}
              </Button>
            ) : null}

            <button
              type="button"
              aria-label="Cerrar notificación"
              onClick={() => toast.dismiss(item.id)}
              className="inline-flex size-7 shrink-0 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
            >
              <X className="size-3.5" />
            </button>
          </motion.div>
        ))}
      </AnimatePresence>
    </div>
  );
}
