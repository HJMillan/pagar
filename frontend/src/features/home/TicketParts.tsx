import type { ReactNode } from "react";

import { NumberOdometer } from "@/components/motion/NumberOdometer";
import { cn } from "@/lib/utils";

/** Perforated line between two blocks printed on the same ticket. */
export const TICKET_CUT = "border-t-2 border-dashed border-perforation pt-5";

interface TicketLineProps {
  label: ReactNode;
  value: string;
  /** Printed but crossed out: the line exists and does not apply here. */
  struck?: boolean;
  strong?: boolean;
  /** Rolls the digits when the value changes. */
  rolling?: boolean;
}

/** One printed line: concept on the left, value on the right. */
export function TicketLine({ label, value, struck, strong, rolling }: TicketLineProps) {
  return (
    <div
      className={cn(
        "flex items-baseline justify-between gap-4",
        struck && "text-muted-foreground line-through",
        strong && "font-bold",
      )}
    >
      <span className="min-w-0">{label}</span>
      {rolling ? (
        <NumberOdometer value={value} rollOnMount={false} className="shrink-0" />
      ) : (
        <span className="text-right whitespace-nowrap">{value}</span>
      )}
    </div>
  );
}

interface TicketRowProps {
  id?: string;
  /** Copy that explains the piece of ticket next to it. */
  children: ReactNode;
  paper: ReactNode;
  first?: boolean;
  last?: boolean;
}

/**
 * Copy on the left, a stretch of ticket on the right. On desktop consecutive rows touch,
 * so the paper reads as one long ticket; on mobile each stretch stands on its own.
 */
export function TicketRow({ id, children, paper, first, last }: TicketRowProps) {
  return (
    <section
      id={id}
      className="grid scroll-mt-20 gap-7 pb-16 lg:grid-cols-[minmax(0,1fr)_27.5rem] lg:gap-x-18 lg:pb-0"
    >
      <div className={cn("flex flex-col items-start gap-5 lg:pb-12", first ? "lg:pt-18" : "lg:pt-14")}>
        {children}
      </div>
      <div data-ticket-print className="flex flex-col">
        <div
          className={cn(
            "flex grow flex-col gap-5 bg-card px-5 py-7 font-ticket text-[0.95rem] leading-normal text-card-foreground tabular-nums-ar sm:px-9",
            first ? "lg:pt-9" : "lg:pt-0",
          )}
        >
          {first ? null : <div aria-hidden="true" className="hidden border-t-2 border-dashed border-perforation lg:block" />}
          {paper}
        </div>
        <div aria-hidden="true" className={cn("ticket-tear", !last && "lg:hidden")} />
      </div>
    </section>
  );
}

export function TicketHeading({ id, children }: { id?: string; children: ReactNode }) {
  return (
    <h2
      id={id}
      className="font-display text-[clamp(2.1rem,4vw,3.25rem)] leading-[1.02] font-extrabold tracking-[-0.035em] text-balance"
    >
      {children}
    </h2>
  );
}
