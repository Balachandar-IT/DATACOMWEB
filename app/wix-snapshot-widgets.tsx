"use client";

import { useEffect } from "react";

const DEFAULT_AUTO_ADVANCE_MS = 2000;

export function WixSnapshotWidgets({ slug }: { slug: string }) {
  useEffect(() => {
    const cleanups: Array<() => void> = [];
    const hosts = document.querySelectorAll<HTMLElement>(
      `.wix-original-snapshot[data-wix-snapshot-slug="${slug}"]`,
    );

    hosts.forEach((host) => {
      const root = host.shadowRoot;
      const carousels = root
        ? Array.from(root.querySelectorAll<HTMLElement>("[data-migrated-carousel]"))
        : [];

      carousels.forEach((carousel) => {
        const track = carousel.querySelector<HTMLElement>("[data-carousel-track]");
        const slides = Array.from(
          carousel.querySelectorAll<HTMLElement>("[data-carousel-slide]"),
        );
        const previous = carousel.querySelector<HTMLButtonElement>(
          '[data-carousel-button="previous"]',
        );
        const next = carousel.querySelector<HTMLButtonElement>(
          '[data-carousel-button="next"]',
        );
        const counter = carousel.querySelector<HTMLOutputElement>("[data-carousel-counter]");

        if (!track || slides.length < 2 || !previous || !next) return;

        const configuredInterval = Number.parseInt(carousel.dataset.carouselInterval || "", 10);
        const autoAdvanceMs = Number.isFinite(configuredInterval)
          ? Math.max(1000, configuredInterval)
          : DEFAULT_AUTO_ADVANCE_MS;

        let activeIndex = 0;
        let timer: number | undefined;
        let pointerStartX: number | null = null;
        const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");

        const render = () => {
          track.style.transform = `translate3d(-${activeIndex * 100}%, 0, 0)`;
          slides.forEach((slide, index) => {
            slide.setAttribute("aria-hidden", index === activeIndex ? "false" : "true");
            slide.toggleAttribute("data-active", index === activeIndex);
          });
          if (counter) {
            counter.value = `${activeIndex + 1} / ${slides.length}`;
            counter.textContent = counter.value;
          }
        };

        const stopTimer = () => {
          if (timer !== undefined) window.clearInterval(timer);
          timer = undefined;
        };

        const startTimer = () => {
          stopTimer();
          if (reducedMotion.matches) return;
          timer = window.setInterval(() => {
            activeIndex = (activeIndex + 1) % slides.length;
            render();
          }, autoAdvanceMs);
        };

        const showPrevious = () => {
          activeIndex = (activeIndex - 1 + slides.length) % slides.length;
          render();
          startTimer();
        };

        const showNext = () => {
          activeIndex = (activeIndex + 1) % slides.length;
          render();
          startTimer();
        };

        const onKeyDown = (event: KeyboardEvent) => {
          if (event.key === "ArrowLeft") {
            event.preventDefault();
            showPrevious();
          } else if (event.key === "ArrowRight") {
            event.preventDefault();
            showNext();
          }
        };

        const onPointerDown = (event: PointerEvent) => {
          pointerStartX = event.clientX;
          stopTimer();
        };

        const onPointerUp = (event: PointerEvent) => {
          if (pointerStartX === null) return;
          const distance = event.clientX - pointerStartX;
          pointerStartX = null;
          if (Math.abs(distance) >= 42) {
            if (distance > 0) showPrevious();
            else showNext();
            return;
          }
          startTimer();
        };

        const onPointerCancel = () => {
          pointerStartX = null;
          startTimer();
        };

        previous.addEventListener("click", showPrevious);
        next.addEventListener("click", showNext);
        carousel.addEventListener("keydown", onKeyDown);
        carousel.addEventListener("mouseenter", stopTimer);
        carousel.addEventListener("mouseleave", startTimer);
        carousel.addEventListener("focusin", stopTimer);
        carousel.addEventListener("focusout", startTimer);
        carousel.addEventListener("pointerdown", onPointerDown);
        carousel.addEventListener("pointerup", onPointerUp);
        carousel.addEventListener("pointercancel", onPointerCancel);
        reducedMotion.addEventListener("change", startTimer);

        render();
        startTimer();

        cleanups.push(() => {
          stopTimer();
          previous.removeEventListener("click", showPrevious);
          next.removeEventListener("click", showNext);
          carousel.removeEventListener("keydown", onKeyDown);
          carousel.removeEventListener("mouseenter", stopTimer);
          carousel.removeEventListener("mouseleave", startTimer);
          carousel.removeEventListener("focusin", stopTimer);
          carousel.removeEventListener("focusout", startTimer);
          carousel.removeEventListener("pointerdown", onPointerDown);
          carousel.removeEventListener("pointerup", onPointerUp);
          carousel.removeEventListener("pointercancel", onPointerCancel);
          reducedMotion.removeEventListener("change", startTimer);
        });
      });
    });

    return () => cleanups.forEach((cleanup) => cleanup());
  }, [slug]);

  return null;
}
