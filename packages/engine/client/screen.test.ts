// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createLabels, fitCanvas, layCanvas } from './screen';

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

describe('createLabels', () => {
  /** What was painted, in order: the DOM here has no canvas of its own. */
  function setUp() {
    const painted: string[] = [];
    const context = { measureText: (text: string) => ({ width: text.length * 10 }), strokeText() {}, fillText: (text: string) => void painted.push(text) };
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(context as never);
    const font = { in: true };
    vi.stubGlobal('document', Object.assign(document, { fonts: { check: () => font.in } }));
    const host = document.createElement('div');
    const shown = () => [...host.querySelectorAll('canvas')].filter((canvas) => !canvas.hidden).map((canvas) => canvas.dataset.label);
    return { labels: createLabels(host), host, painted, font, shown };
  }

  afterEach(() => vi.restoreAllMocks());

  it('paints a label once and only moves it after that', () => {
    const { labels, host, painted } = setUp();
    labels.draw('Ann', 100, 50, 20, '#fff');
    labels.end();
    const before = host.querySelector('canvas')!.style.transform;
    labels.draw('Ann', 130, 50, 20, '#fff');
    labels.end();
    expect(painted).toEqual(['Ann']);
    expect(host.querySelector('canvas')!.style.transform).not.toBe(before);
  });

  it('hides a label the frame did not draw, and uses its canvas for the next one', () => {
    const { labels, host, shown } = setUp();
    labels.draw('Ann', 0, 0, 20, '#fff');
    labels.draw('+1', 0, 0, 20, '#fff');
    labels.end();
    labels.draw('Ann', 0, 0, 20, '#fff');
    labels.end();
    expect(shown()).toEqual(['Ann']);
    labels.draw('Ann', 0, 0, 20, '#fff');
    labels.draw('Bonk!', 0, 0, 20, '#fff');
    labels.end();
    expect(shown()).toEqual(['Ann', 'Bonk!']);
    expect(host.children).toHaveLength(2);
  });

  it('paints a label again once its font has loaded', () => {
    const { labels, painted, font } = setUp();
    font.in = false;
    labels.draw('Ann', 0, 0, 20, '#fff');
    labels.end();
    font.in = true;
    labels.draw('Ann', 0, 0, 20, '#fff');
    expect(painted).toEqual(['Ann', 'Ann']);
  });
});
