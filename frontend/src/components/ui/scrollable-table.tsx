import type { ReactNode } from "react";

import { cn } from "@/lib/utils";

interface ScrollableTableProps {
  /** Names the region for screen readers. */
  label: string;
  className?: string;
  children: ReactNode;
}

/** Frame for a table that may be wider than the screen. It takes focus so the arrow keys scroll it. */
export function ScrollableTable({ label, className, children }: ScrollableTableProps) {
  return (
    <div
      role="region"
      aria-label={label}
      tabIndex={0}
      className={cn(
        "overflow-x-auto focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
        className,
      )}
    >
      {children}
    </div>
  );
}
