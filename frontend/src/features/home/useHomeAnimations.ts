import { type RefObject, useEffect, useLayoutEffect } from "react";
import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";

let scrollTriggerRegistered = false;

export function useHomeAnimations(
  containerRef: RefObject<HTMLElement | null>,
  refreshKey: string | null,
  /** Gets `true` once the first stretch is printed and its total is on screen. Must be stable. */
  onTotalReady: (ready: boolean) => void,
) {
  // Before the first paint, so the finished ticket never flashes ahead of its own animation.
  useLayoutEffect(() => {
    const root = containerRef.current;
    if (
      !root ||
      typeof window === "undefined" ||
      typeof window.matchMedia !== "function"
    ) {
      onTotalReady(true);
      return;
    }

    if (!scrollTriggerRegistered) {
      gsap.registerPlugin(ScrollTrigger);
      scrollTriggerRegistered = true;
    }

    const mm = gsap.matchMedia();

    mm.add("(prefers-reduced-motion: no-preference)", () => {
      const heroItems = root.querySelectorAll<HTMLElement>("[data-hero-reveal]");
      if (heroItems.length > 0) {
        gsap.fromTo(
          heroItems,
          { opacity: 0, y: 22 },
          {
            opacity: 1,
            y: 0,
            duration: 0.72,
            stagger: 0.08,
            ease: "power3.out",
            clearProps: "transform,opacity",
          },
        );
      }

      // The ticket prints itself: the first stretch on load, the rest as they scroll in.
      const stretches = Array.from(root.querySelectorAll<HTMLElement>("[data-ticket-print]"));
      const print = (stretch: Element, delay = 0, onComplete?: () => void) =>
        gsap.to(stretch, {
          clipPath: "inset(0% 0% 0% 0%)",
          duration: 1.1,
          delay,
          ease: "power2.out",
          clearProps: "clipPath",
          onComplete,
        });
      gsap.set(stretches, { clipPath: "inset(0% 0% 100% 0%)" });
      const [first, ...rest] = stretches;
      const total = first?.querySelector("[data-ticket-total]");
      if (first && total) {
        // On a phone the total is below the fold: wait until it is both printed and visible.
        let printed = false;
        let visible = false;
        const announce = () => {
          if (printed && visible) onTotalReady(true);
        };
        print(first, 0.15, () => {
          printed = true;
          announce();
        });
        ScrollTrigger.create({
          trigger: total,
          start: "top 92%",
          once: true,
          onEnter: () => {
            visible = true;
            announce();
          },
        });
      }
      ScrollTrigger.batch(rest, {
        start: "top 88%",
        once: true,
        onEnter: (batch) => batch.forEach((stretch) => print(stretch)),
      });
    }, root);
    mm.add("(prefers-reduced-motion: reduce)", () => onTotalReady(true), root);

    return () => {
      mm.revert();
    };
  }, [containerRef, onTotalReady]);

  useEffect(() => {
    if (!scrollTriggerRegistered || refreshKey === undefined) {
      return;
    }
    const rafId = window.requestAnimationFrame(() => {
      ScrollTrigger.refresh();
    });
    return () => window.cancelAnimationFrame(rafId);
  }, [refreshKey]);
}
