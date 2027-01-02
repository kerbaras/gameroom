// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';

/** A browser with or without container units, and the resize observer the module made in it. */
async function browser(hasUnits: boolean) {
  vi.resetModules();
  vi.stubGlobal('CSS', { supports: (property: string, value: string) => hasUnits && property === 'width' && value === '1cqw' });
  const seen: Element[] = [];
  let resized: ResizeObserverCallback = () => {};
  vi.stubGlobal(
    'ResizeObserver',
    class {
      constructor(callback: ResizeObserverCallback) {
        resized = callback;
      }
      observe(el: Element) {
        seen.push(el);
      }
      unobserve(el: Element) {
        seen.splice(seen.indexOf(el), 1);
      }
    },
  );
  const { inlineSizeContainer, sizeContainer } = await import('./container');
  return {
    inlineSizeContainer,
    sizeContainer,
    seen,
    resize: (target: Element, width: number, height: number) => resized([{ target, contentRect: { width, height } } as ResizeObserverEntry], {} as ResizeObserver),
  };
}

/** An element whose padding box is `width` by `height`, with `padding` on every side. */
function box(width: number, height: number, padding = 0) {
  const el = document.createElement('div');
  el.style.padding = `${padding}px`;
  Object.defineProperties(el, { clientWidth: { value: width }, clientHeight: { value: height } });
  document.body.append(el);
  return el;
}

const units = (el: HTMLElement) => [el.style.getPropertyValue('--cqw'), el.style.getPropertyValue('--cqh')];

describe('container units', () => {
  afterEach(() => void vi.unstubAllGlobals());

  it('leaves the element alone where the browser has the units', async () => {
    const { sizeContainer, seen } = await browser(true);
    const el = box(1920, 1080);
    expect(sizeContainer(el)).toBeUndefined();
    expect(units(el)).toEqual(['', '']);
    expect(seen).toEqual([]);
  });

  it('gives a size container a hundredth of its content box, at once and after each resize', async () => {
    const { sizeContainer, resize } = await browser(false);
    const el = box(1920, 1080, 10);
    sizeContainer(el);
    expect(units(el)).toEqual(['19px', '10.6px']);
    resize(el, 1280, 720);
    expect(units(el)).toEqual(['12.8px', '7.2px']);
  });

  it('gives an inline-size container its width only, so the height still comes from the container around it', async () => {
    const { inlineSizeContainer, resize } = await browser(false);
    const el = box(400, 300);
    inlineSizeContainer(el);
    resize(el, 200, 150);
    expect(units(el)).toEqual(['2px', '']);
  });

  it('stops watching an element that is gone', async () => {
    const { sizeContainer, seen, resize } = await browser(false);
    const el = box(800, 600);
    const gone = sizeContainer(el);
    expect(seen).toEqual([el]);
    gone?.();
    expect(seen).toEqual([]);
    resize(el, 400, 300);
    expect(units(el)).toEqual(['8px', '6px']);
  });
});
