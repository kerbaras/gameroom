// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { fitCanvas, layCanvas } from './screen';

/** A canvas laid out at `w` by `h` CSS pixels. */
function shownAt(w: number, h: number) {
  const canvas = document.createElement('canvas');
  Object.defineProperties(canvas, { clientWidth: { value: w }, clientHeight: { value: h } });
  return canvas;
}

afterEach(() => vi.unstubAllGlobals());

describe('fitCanvas', () => {
  it('gives the canvas one pixel per CSS pixel, on a dense screen too', () => {
    vi.stubGlobal('devicePixelRatio', 2);
    const canvas = shownAt(1920, 1080);
    expect(fitCanvas(canvas)).toEqual({ w: 1920, h: 1080 });
    expect([canvas.width, canvas.height]).toEqual([1920, 1080]);
  });

  it('leaves a canvas that is not shown as it is', () => {
    const canvas = shownAt(0, 0);
    expect(fitCanvas(canvas)).toEqual({ w: 0, h: 0 });
    expect([canvas.width, canvas.height]).toEqual([300, 150]);
  });
});

describe('layCanvas', () => {
  it('keeps the pixels of the art and has the browser scale them up', () => {
    const layer = document.createElement('canvas');
    layCanvas(layer, 640, 360, 3, -4, 12);
    expect([layer.width, layer.height]).toEqual([640, 360]);
    expect([layer.style.width, layer.style.height]).toEqual(['1920px', '1080px']);
    expect(layer.style.transform).toBe('translate(-4px, 12px)');
  });

  it('does not set a size the layer already has, which would clear it', () => {
    const layer = document.createElement('canvas');
    layCanvas(layer, 640, 360, 3);
    const width = vi.spyOn(layer, 'width', 'set');
    const height = vi.spyOn(layer, 'height', 'set');
    layCanvas(layer, 640, 360, 2);
    expect(width).not.toHaveBeenCalled();
    expect(height).not.toHaveBeenCalled();
  });
});
