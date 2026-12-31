import { type RefObject, useEffect } from "react";
import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";

let scrollTriggerRegistered = false;

export function useHomeAnimations(
  containerRef: RefObject<HTMLElement | null>,
  refreshKey?: string | null,
) {
  useEffect(() => {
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

      const showcase = root.querySelector<HTMLElement>("[data-hero-showcase]");
      if (showcase) {
        gsap.fromTo(
          showcase,
          { opacity: 0, y: 28, scale: 0.98 },
          {
            opacity: 1,
            y: 0,
            scale: 1,
            duration: 0.85,
            delay: 0.16,
            ease: "power3.out",
            clearProps: "transform,opacity",
          },
        );
      }

      const scrollItems = root.querySelectorAll<HTMLElement>("[data-scroll-reveal]");
      if (scrollItems.length > 0) {
        gsap.set(scrollItems, { opacity: 0, y: 24 });
        ScrollTrigger.batch(scrollItems, {
          start: "top 86%",
          once: true,
          onEnter: (batch) => {
            gsap.to(batch, {
              opacity: 1,
              y: 0,
              duration: 0.65,
              stagger: 0.08,
              ease: "power2.out",
              clearProps: "transform,opacity",
            });
          },
        });
      }

      const parallaxOrb = root.querySelector<HTMLElement>("[data-parallax-orb]");
      if (parallaxOrb) {
        gsap.to(parallaxOrb, {
          y: 72,
          ease: "none",
          scrollTrigger: {
            trigger: root,
            start: "top top",
            end: "bottom bottom",
            scrub: 1,
          },
        });
      }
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
