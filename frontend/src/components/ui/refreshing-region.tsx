import type { ReactNode } from "react";

import { cn } from "@/lib/utils";

interface RefreshingRegionProps {
  /** True while the content still belongs to the previous period or filters. */
  busy: boolean;
  /** Announced to screen readers while the new data loads. */
  label: string;
  className?: string;
  children: ReactNode;
}

/**
 * Keeps the previous figures on screen, dimmed, while the new ones load, so they roll to
 * their new value instead of being replaced by a skeleton. The old content can not be used
 * meanwhile: its actions would apply to a period the user already left.
 */
export function RefreshingRegion({ busy, label, className, children }: RefreshingRegionProps) {
  return (
    <>
      <p role="status" className="sr-only">
        {busy ? label : ""}
      </p>
      <div
        aria-busy={busy}
        inert={busy}
        className={cn(
          "transition-opacity duration-150 motion-reduce:transition-none",
          // The delay avoids a flicker when the answer comes right away
          busy && "opacity-50 delay-100",
          className,
        )}
      >
        {children}
      </div>
    </>
  );
}
