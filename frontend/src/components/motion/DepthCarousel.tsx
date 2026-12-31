import { type ReactNode, useRef, useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { motion, useReducedMotion } from "motion/react";

import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export interface DepthCarouselItem {
  id: string;
  label: string;
  content: ReactNode;
}

interface DepthCarouselProps {
  items: DepthCarouselItem[];
  ariaLabel: string;
  className?: string;
}

const SWIPE_THRESHOLD_PX = 45;

export function DepthCarousel({ items, ariaLabel, className }: DepthCarouselProps) {
  const prefersReduced = useReducedMotion();
  const [activeIndex, setActiveIndex] = useState(0);
  const pointerStartX = useRef<number | null>(null);
  const count = items.length;

  if (count === 0) {
    return null;
  }

  const safeIndex = Math.min(activeIndex, count - 1);

  const goPrev = () => setActiveIndex((prev) => (Math.min(prev, count - 1) - 1 + count) % count);
  const goNext = () => setActiveIndex((prev) => (Math.min(prev, count - 1) + 1) % count);

  const getPosition = (index: number): "center" | "prev" | "next" | "hidden" => {
    if (index === safeIndex) return "center";
    if (count === 2) {
      return index === (safeIndex + 1) % count ? "next" : "hidden";
    }
    if (index === (safeIndex - 1 + count) % count) return "prev";
    if (index === (safeIndex + 1) % count) return "next";
    return "hidden";
  };

  return (
    <div
      role="region"
      aria-roledescription="carrusel"
      aria-label={ariaLabel}
      tabIndex={0}
      onKeyDown={(e) => {
        if (count <= 1) return;
        if (e.key === "ArrowLeft") {
          e.preventDefault();
          goPrev();
        } else if (e.key === "ArrowRight") {
          e.preventDefault();
          goNext();
        }
      }}
      onPointerDown={(e) => {
        if (count <= 1 || e.pointerType === "mouse") return;
        pointerStartX.current = e.clientX;
      }}
      onPointerUp={(e) => {
        if (pointerStartX.current === null || count <= 1) return;
        const delta = e.clientX - pointerStartX.current;
        pointerStartX.current = null;
        if (delta <= -SWIPE_THRESHOLD_PX) {
          goNext();
        } else if (delta >= SWIPE_THRESHOLD_PX) {
          goPrev();
        }
      }}
      onPointerCancel={() => {
        pointerStartX.current = null;
      }}
      className={cn(
        "flex flex-col gap-6 rounded-xl outline-none focus-visible:ring-2 focus-visible:ring-ring",
        className,
      )}
    >
      <div className="relative mx-auto flex min-h-[300px] w-full items-center justify-center overflow-hidden py-4 md:min-h-[320px]">
        {items.map((item, index) => {
          const position = getPosition(index);
          const isCenter = position === "center";
          const isPrev = position === "prev";
          const isNext = position === "next";
          const isHidden = position === "hidden";

          const targetX = isCenter ? "0%" : isPrev ? "-54%" : isNext ? "54%" : "0%";
          const targetScale = isCenter ? 1 : isHidden ? 0.78 : 0.88;
          const targetOpacity = isCenter ? 1 : isHidden ? 0 : 0.52;

          return (
            <motion.div
              key={item.id}
              data-depth-position={position}
              aria-hidden={!isCenter}
              inert={!isCenter}
              onClick={() => {
                if (!isCenter && !isHidden) {
                  setActiveIndex(index);
                }
              }}
              animate={{
                x: targetX,
                scale: targetScale,
                opacity: targetOpacity,
              }}
              transition={
                prefersReduced
                  ? { duration: 0 }
                  : { type: "spring", stiffness: 260, damping: 28 }
              }
              className={cn(
                "w-full max-w-xl transition-[filter] duration-300 motion-reduce:transition-none",
                isCenter ? "relative z-20 blur-none" : "absolute z-10 hidden md:block",
                !isCenter && !isHidden && "cursor-pointer blur-[3px] hover:blur-[1.5px]",
                isHidden && "pointer-events-none",
              )}
            >
              {item.content}
            </motion.div>
          );
        })}
      </div>

      {count > 1 ? (
        <div className="flex flex-wrap items-center justify-center gap-4">
          <Button
            type="button"
            variant="outline"
            size="icon"
            aria-label="Tarjeta anterior"
            onClick={goPrev}
          >
            <ChevronLeft />
          </Button>

          <div className="flex items-center" role="group" aria-label="Diapositivas">
            {items.map((item, index) => {
              const active = index === safeIndex;
              return (
                <button
                  key={item.id}
                  type="button"
                  aria-current={active ? "true" : undefined}
                  aria-label={item.label}
                  onClick={() => setActiveIndex(index)}
                  className="group inline-flex h-6 min-w-6 items-center justify-center rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <span
                    className={cn(
                      "h-2 rounded-full transition-all motion-reduce:transition-none",
                      active ? "w-6 bg-foreground" : "w-2 bg-input group-hover:bg-muted-foreground",
                    )}
                  />
                </button>
              );
            })}
          </div>

          <Button
            type="button"
            variant="outline"
            size="icon"
            aria-label="Tarjeta siguiente"
            onClick={goNext}
          >
            <ChevronRight />
          </Button>
        </div>
      ) : null}
    </div>
  );
}
