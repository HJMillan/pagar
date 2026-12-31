import { motion, PresenceContext, useReducedMotion } from "motion/react";

import { cn } from "@/lib/utils";

const DIGITS = ["0", "1", "2", "3", "4", "5", "6", "7", "8", "9"] as const;

/** Height of one digit cell; must match the `1.15em` classes below. */
const DIGIT_HEIGHT_EM = 1.15;

interface NumberOdometerProps {
  value: string;
  className?: string;
  /** Digits roll up from zero when the number appears. Turn off inside lists. */
  rollOnMount?: boolean;
  /** Holds every digit at zero until it is time to roll (screen readers get the value). */
  waiting?: boolean;
}

export function NumberOdometer({
  value,
  className,
  rollOnMount = true,
  waiting = false,
}: NumberOdometerProps) {
  const prefersReduced = useReducedMotion();
  const chars = Array.from(value);

  return (
    <span className={cn("inline-flex items-center whitespace-nowrap tabular-nums", className)}>
      <span className="sr-only">{value}</span>
      {/* A surrounding <AnimatePresence initial={false}> would otherwise cancel the roll */}
      <PresenceContext.Provider value={null}>
        <span aria-hidden="true" className="inline-flex items-center">
          {chars.map((char, idx) => {
            const posFromEnd = chars.length - idx;
            if (char >= "0" && char <= "9") {
              const digit = waiting && !prefersReduced ? 0 : Number(char);
              return (
                <span
                  key={`d-${posFromEnd}`}
                  className="relative inline-flex h-[1.15em] min-w-[0.62em] w-[1ch] justify-center overflow-hidden leading-[1.15em]"
                >
                  <motion.span
                    className="flex flex-col items-center leading-[1.15em]"
                    initial={rollOnMount && !prefersReduced ? { y: "0em" } : false}
                    // Offset in em, not %: the strip is stretched to the cell height, so a
                    // percentage would move a fraction of one digit and show the wrong number.
                    animate={{ y: `${-digit * DIGIT_HEIGHT_EM}em` }}
                    transition={
                      prefersReduced
                        ? { duration: 0 }
                        : { type: "spring", stiffness: 260, damping: 28, mass: 0.85 }
                    }
                  >
                    {DIGITS.map((d) => (
                      <span key={d} className="block h-[1.15em] leading-[1.15em]">
                        {d}
                      </span>
                    ))}
                  </motion.span>
                </span>
              );
            }

            return (
              <span
                key={`s-${posFromEnd}`}
                className="inline-flex h-[1.15em] items-center leading-[1.15em]"
              >
                {char === " " ? "\u00A0" : char}
              </span>
            );
          })}
        </span>
      </PresenceContext.Provider>
    </span>
  );
}
