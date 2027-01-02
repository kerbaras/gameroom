/**
 * Container units for a TV browser that has none (Chromium before 105, which is what older smart TVs run).
 *
 * A stylesheet rule that makes an element a container also declares the units it gives its descendants, and they
 * size themselves with those instead of writing `cqw` / `cqh`:
 *
 *   .stage { container-type: size; --cqw: 1cqw; --cqh: 1cqh; }
 *   .stage__hud { font-size: calc(3 * var(--cqw)); }
 *
 * The element takes `sizeContainer` (or `inlineSizeContainer` for `container-type: inline-size`, which declares
 * `--cqw` only) as its `ref`. Where the browser has container units the ref does nothing and the declarations above
 * are the real units; where it has none, the ref keeps `--cqw` / `--cqh` at one hundredth of the element's content
 * box, in pixels.
 *
 * As with the real units, a declaration on the container itself is not measured against that container: `var(--cqw)`
 * in a container's own rule is only for custom properties its descendants use.
 */
type Axes = 'size' | 'inline-size';

const native = typeof CSS !== 'undefined' && CSS.supports('width', '1cqw');
const watched = new WeakMap<Element, Axes>();
let watcher: ResizeObserver | undefined;

function put(el: HTMLElement, axes: Axes, width: number, height: number) {
  el.style.setProperty('--cqw', `${width / 100}px`);
  if (axes === 'size') el.style.setProperty('--cqh', `${height / 100}px`);
}

function watch(el: HTMLElement, axes: Axes) {
  watcher ??= new ResizeObserver((entries) => {
    for (const { target, contentRect } of entries) {
      const axes = watched.get(target);
      if (axes) put(target as HTMLElement, axes, contentRect.width, contentRect.height);
    }
  });
  // Measured now as well, so whatever lays itself out in this same commit (a text fit, say) already sees the units.
  const { paddingLeft, paddingRight, paddingTop, paddingBottom } = getComputedStyle(el);
  put(el, axes, el.clientWidth - parseFloat(paddingLeft) - parseFloat(paddingRight), el.clientHeight - parseFloat(paddingTop) - parseFloat(paddingBottom));
  watched.set(el, axes);
  watcher.observe(el);
  return () => {
    watched.delete(el);
    watcher?.unobserve(el);
  };
}

const container = (axes: Axes) => (el: HTMLElement | null) => (el && !native ? watch(el, axes) : undefined);

/** The `ref` of an element whose rule has `container-type: size; --cqw: 1cqw; --cqh: 1cqh`. */
export const sizeContainer = container('size');
/** The `ref` of an element whose rule has `container-type: inline-size; --cqw: 1cqw`. */
export const inlineSizeContainer = container('inline-size');
