import { useLayoutEffect } from 'react';

/**
 * Keeps `--visible-top` and `--visible-height` on the part of the page the on-screen keyboard leaves
 * uncovered. Phones shrink and pan only the visual viewport for the keyboard, which CSS units ignore.
 */
export function trackVisibleArea(): void {
  const viewport = window.visualViewport;
  if (!viewport) return;
  const update = () => {
    // Zooming in also shrinks and pans the visual viewport, and must not reflow the page.
    const zoomed = viewport.scale > 1.01;
    const { style } = document.documentElement;
    style.setProperty('--visible-top', `${zoomed ? 0 : viewport.offsetTop}px`);
    style.setProperty('--visible-height', `${viewport.height * viewport.scale}px`);
  };
  viewport.addEventListener('resize', update);
  viewport.addEventListener('scroll', update);
  update();
}

/** While `locked`, returns the page to 1x and keeps it there: a game has no way to zoom back out. */
export function useZoomLock(locked: boolean): void {
  // A layout effect unlocks before the next screen focuses its field: Chrome keeps the limit if focus comes first.
  useLayoutEffect(() => {
    const meta = document.querySelector<HTMLMetaElement>('meta[name="viewport"]');
    if (!locked || !meta) return;
    const zoomable = meta.content;
    meta.content = `${zoomable}, maximum-scale=1`;
    return () => {
      meta.content = zoomable;
    };
  }, [locked]);
}
