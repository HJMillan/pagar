import type { ReactNode } from "react";
import { motion, useMotionValue, useReducedMotion, useTransform } from "motion/react";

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

export function SwipeActionRow({ children, actions, className }: SwipeActionRowProps) {
  const prefersReduced = useReducedMotion();
  const actionWidth = actions.length * ACTION_BUTTON_WIDTH;
  const x = useMotionValue(0);
  const railScaleX = useTransform(x, [0, -actionWidth], [0.72, 1]);
  const railOpacity = useTransform(x, [0, -24, -actionWidth], [0, 0.85, 1]);

  if (actions.length === 0 || prefersReduced) {
    return <div className={cn("relative", className)}>{children}</div>;
  }

  return (
    <div className={cn("relative overflow-hidden rounded-lg", className)}>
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
              x.set(0);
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

      {/* Foreground draggable content */}
      <motion.div
        style={{ x }}
        drag="x"
        dragDirectionLock
        dragConstraints={{ left: -actionWidth, right: 0 }}
        dragElastic={{ left: 0.14, right: 0.02 }}
        onDragEnd={(_event, info) => {
          const shouldOpen = info.offset.x < -actionWidth * 0.45 || info.velocity.x < -280;
          x.set(shouldOpen ? -actionWidth : 0);
        }}
        className="relative z-10 touch-pan-y bg-card transition-shadow"
      >
        {children}
      </motion.div>
    </div>
  );
}
