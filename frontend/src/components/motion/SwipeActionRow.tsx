import { type ReactNode, useCallback, useEffect, useRef, useState } from "react";
import { animate, motion, useMotionValue, useReducedMotion, useTransform } from "motion/react";

import { cn } from "@/lib/utils";

export interface SwipeAction {
  label: string;
  icon: ReactNode;
  variant?: "default" | "destructive";
  onClick: () => void;
  disabled?: boolean;
}

interface SwipeActionRowProps {
  children: ReactNode;
  actions: SwipeAction[];
  className?: string;
}

const ACTION_BUTTON_WIDTH = 72;

function useIsCoarsePointer(): boolean {
  const [isCoarse, setIsCoarse] = useState<boolean>(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
      return false;
    }
    return window.matchMedia("(pointer: coarse)").matches;
  });

  useEffect(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
      return undefined;
    }
    const mq = window.matchMedia("(pointer: coarse)");
    const handleChange = (event: MediaQueryListEvent) => setIsCoarse(event.matches);
    mq.addEventListener("change", handleChange);
    return () => mq.removeEventListener("change", handleChange);
  }, []);

  return isCoarse;
}

export function SwipeActionRow({ children, actions, className }: SwipeActionRowProps) {
  const prefersReduced = useReducedMotion();
  const isTouchDevice = useIsCoarsePointer();
  const containerRef = useRef<HTMLDivElement>(null);
  const [isOpen, setIsOpen] = useState(false);

  const actionWidth = actions.length * ACTION_BUTTON_WIDTH;
  const x = useMotionValue(0);
  const railScaleX = useTransform(x, [0, -actionWidth], [0.72, 1]);
  const railOpacity = useTransform(x, [0, -24, -actionWidth], [0, 0.85, 1]);

  const animateTo = useCallback(
    (open: boolean) => {
      setIsOpen(open);
      const target = open ? -actionWidth : 0;
      if (prefersReduced) {
        x.set(target);
        return;
      }
      animate(x, target, { type: "spring", stiffness: 380, damping: 34 });
    },
    [actionWidth, prefersReduced, x],
  );

  useEffect(() => {
    if (!isOpen) return undefined;

    const handleOutsidePointer = (event: PointerEvent) => {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        animateTo(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        animateTo(false);
      }
    };

    document.addEventListener("pointerdown", handleOutsidePointer);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("pointerdown", handleOutsidePointer);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [animateTo, isOpen]);

  if (actions.length === 0 || prefersReduced || !isTouchDevice) {
    return <div className={cn("relative", className)}>{children}</div>;
  }

  return (
    <div ref={containerRef} className={cn("relative overflow-hidden rounded-lg", className)}>
      {/* Elastic stretched trailing action rail */}
      <motion.div
        aria-hidden="true"
        style={{ scaleX: railScaleX, opacity: railOpacity, width: `${actionWidth}px` }}
        className="absolute inset-y-0 right-0 flex origin-right items-stretch"
      >
        {actions.map((action) => (
          <button
            key={action.label}
            type="button"
            tabIndex={-1}
            disabled={action.disabled}
            onClick={() => {
              animateTo(false);
              action.onClick();
            }}
            className={cn(
              "flex flex-1 flex-col items-center justify-center gap-1 px-2 text-xs font-medium transition-opacity disabled:opacity-50",
              action.variant === "destructive"
                ? "bg-destructive text-destructive-foreground"
                : "bg-secondary text-secondary-foreground",
            )}
          >
            {action.icon}
            <span className="truncate">{action.label}</span>
          </button>
        ))}
      </motion.div>

      {/* Foreground draggable content (touch/coarse pointers only) */}
      <motion.div
        style={{ x }}
        drag="x"
        dragDirectionLock
        dragConstraints={{ left: -actionWidth, right: 0 }}
        dragElastic={{ left: 0.14, right: 0.02 }}
        onDragEnd={(_event, info) => {
          const shouldOpen = info.offset.x < -actionWidth * 0.45 || info.velocity.x < -280;
          animateTo(shouldOpen);
        }}
        onClickCapture={(event) => {
          if (isOpen) {
            event.preventDefault();
            event.stopPropagation();
            animateTo(false);
          }
        }}
        className="relative z-10 touch-pan-y bg-card transition-shadow"
      >
        {children}
      </motion.div>
    </div>
  );
}
