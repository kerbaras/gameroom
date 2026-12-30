import { useLayoutEffect, useRef, type RefObject } from 'react';

/**
 * Keeps a line of text whole in a box too narrow for it. Put the ref on the box: it gets `--fit`, the share of its
 * font size at which `text` just fits, measured again whenever the box's room or the font changes. The stylesheet
 * multiplies the box's font size by `var(--fit, 1)`, keeps the line on one row with the overflow hidden, and gives
 * the box a width that does not come from its own text.
 */
export function useFit<T extends HTMLElement>(text: string): RefObject<T | null> {
  const ref = useRef<T>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const fit = () => {
      const { paddingLeft, paddingRight } = getComputedStyle(el);
      const padding = parseFloat(paddingLeft) + parseFloat(paddingRight);
      // Glyph widths round to whole pixels, so text does not shrink exactly with its size: measure again.
      let scale = 1;
      for (let pass = 0; pass < 4; pass++) {
        el.style.setProperty('--fit', String(scale));
        if (el.scrollWidth <= el.clientWidth) break;
        scale *= (0.99 * (el.clientWidth - padding)) / (el.scrollWidth - padding);
      }
    };
    fit();
    const watcher = new ResizeObserver(fit);
    watcher.observe(el);
    if (el.parentElement) watcher.observe(el.parentElement);
    document.fonts.addEventListener('loadingdone', fit);
    return () => {
      watcher.disconnect();
      document.fonts.removeEventListener('loadingdone', fit);
    };
  }, [text]);
  return ref;
}
