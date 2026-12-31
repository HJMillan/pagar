import { motion, useReducedMotion } from "motion/react";

import { cn } from "@/lib/utils";

interface CheckmarkDrawProps {
  className?: string;
  size?: number;
  delay?: number;
}

export function CheckmarkDraw({ className, size = 18, delay = 0 }: CheckmarkDrawProps) {
  const prefersReduced = useReducedMotion();

  return (
    <motion.svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2.2}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={cn("shrink-0", className)}
    >
      <motion.circle
        cx="12"
        cy="12"
        r="9.5"
        initial={prefersReduced ? { pathLength: 1, opacity: 1 } : { pathLength: 0, opacity: 0.4 }}
        animate={{ pathLength: 1, opacity: 1 }}
        transition={
          prefersReduced
            ? { duration: 0 }
            : { delay, duration: 0.34, ease: [0.22, 1, 0.36, 1] }
        }
      />
      <motion.path
        d="M7.5 12.4l3 3 6-6.2"
        initial={prefersReduced ? { pathLength: 1, opacity: 1 } : { pathLength: 0, opacity: 0 }}
        animate={{ pathLength: 1, opacity: 1 }}
        transition={
          prefersReduced
            ? { duration: 0 }
            : { delay: delay + 0.22, duration: 0.24, ease: [0.22, 1, 0.36, 1] }
        }
      />
    </motion.svg>
  );
}
