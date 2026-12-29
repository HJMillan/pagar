import type { ReactNode } from "react";
import { motion, useReducedMotion } from "motion/react";

import { cn } from "@/lib/utils";

interface DeleteCollapseItemProps {
  children: ReactNode;
  className?: string;
}

export function DeleteCollapseItem({ children, className }: DeleteCollapseItemProps) {
  const prefersReduced = useReducedMotion();

  return (
    <motion.div
      layout
      initial={prefersReduced ? { opacity: 1 } : { opacity: 0, height: 0 }}
      animate={{ opacity: 1, height: "auto" }}
      exit={
        prefersReduced
          ? { opacity: 0 }
          : { opacity: 0, height: 0, scaleY: 0.92, marginTop: 0, marginBottom: 0 }
      }
      transition={
        prefersReduced
          ? { duration: 0 }
          : { duration: 0.22, ease: [0.22, 1, 0.36, 1] }
      }
      className={cn("overflow-hidden", className)}
    >
      {children}
    </motion.div>
  );
}
