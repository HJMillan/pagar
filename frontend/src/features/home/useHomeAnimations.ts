import { type RefObject, useEffect, useLayoutEffect } from "react";
import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";

let scrollTriggerRegistered = false;

export function useHomeAnimations(
  containerRef: RefObject<HTMLElement | null>,
  refreshKey?: string | null,
) {
  // Before the first paint, so the finished ticket never flashes ahead of its own animation.
  useLayoutEffect(() => {
    const root = containerRef.current;
    if (
      !root ||
      typeof window === "undefined" ||
      typeof window.matchMedia !== "function"
    ) {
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
      const print = (stretch: Element, delay = 0) =>
        gsap.to(stretch, {
          clipPath: "inset(0% 0% 0% 0%)",
          duration: 1.1,
          delay,
          ease: "power2.out",
          clearProps: "clipPath",
        });
      gsap.set(stretches, { clipPath: "inset(0% 0% 100% 0%)" });
      const [first, ...rest] = stretches;
      if (first) {
        print(first, 0.15);
      }
      ScrollTrigger.batch(rest, {
        start: "top 88%",
        once: true,
        onEnter: (batch) => batch.forEach((stretch) => print(stretch)),
      });
    }, root);

    return () => {
      mm.revert();
    };
  }, [containerRef]);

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
