'use client';

import { useEffect } from 'react';

/**
 * Tracks the visual viewport so the shell follows the on-screen keyboard on iOS
 * and Android instead of hiding the composer behind it.
 */
export function ViewportSync() {
  useEffect(() => {
    const root = document.documentElement;
    const viewport = window.visualViewport;
    let frame = 0;

    const apply = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const height = viewport ? Math.round(viewport.height) : window.innerHeight;
        root.style.setProperty('--ae-viewport-height', `${height}px`);

        if (!viewport) return;
        const inset = Math.round(window.innerHeight - viewport.height - viewport.offsetTop);
        root.style.setProperty('--ae-keyboard-inset', inset > 80 ? `${inset}px` : '0px');
      });
    };

    apply();
    viewport?.addEventListener('resize', apply);
    viewport?.addEventListener('scroll', apply);
    window.addEventListener('resize', apply);
    window.addEventListener('orientationchange', apply);

    return () => {
      cancelAnimationFrame(frame);
      viewport?.removeEventListener('resize', apply);
      viewport?.removeEventListener('scroll', apply);
      window.removeEventListener('resize', apply);
      window.removeEventListener('orientationchange', apply);
    };
  }, []);

  return null;
}
