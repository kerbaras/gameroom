import { useEffect, useRef, useState } from 'react';
import { CELL } from '../avatar';

const rgb = (packed: number) => `rgb(${packed & 255},${(packed >> 8) & 255},${(packed >> 16) & 255})`;

/**
 * One sprite cell as SVG paths, with the cell's (`left`, `top`) at the origin: a path per colour, a run of pixels per
 * sub-path.
 */
export function pixelPaths(pixels: Uint32Array, left: number, top: number): Array<{ fill: string; d: string }> {
  const byColor = new Map<number, string>();
  for (let y = 0; y < CELL; y++) {
    for (let x = 0; x < CELL; ) {
      const color = pixels[y * CELL + x]!;
      let end = x + 1;
      while (end < CELL && pixels[y * CELL + end] === color) end++;
      if (color) byColor.set(color, `${byColor.get(color) ?? ''}M${x - left} ${y - top}h${end - x}v1H${x - left}Z`);
      x = end;
    }
  }
  return Array.from(byColor, ([color, d]) => ({ fill: rgb(color), d }));
}

/**
 * The frame of `clip` showing now: it advances on the clip's own timing while `play` is set and starts over when
 * `clip` changes, so pass a clip that keeps its identity between renders. `onFrame` is called as each frame is
 * entered, the first included, and `onEnd` when a clip that does not loop has shown its last frame for its full time.
 * `start` is the frame it plays from, for clips side by side that should not move as one.
 */
export function useClipFrame(
  clip: { loop: boolean; frames: { ms: number }[] },
  play: boolean,
  onFrame?: (frame: number) => void,
  onEnd?: () => void,
  start = 0,
): number {
  const [frame, setFrame] = useState(0);
  const heard = useRef({ onFrame, onEnd });
  // Set in an effect, not while rendering, so the callbacks change in the same pass that stops the clip's timer: a
  // timer that falls due while a new clip renders never reports its frame to that clip's callbacks.
  useEffect(() => {
    heard.current = { onFrame, onEnd };
  });
  useEffect(() => {
    setFrame(0);
    if (!play) return;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      if (!clip.loop) heard.current.onEnd?.();
      return;
    }
    const { frames, loop } = clip;
    let at = start;
    let timer: number;
    const next = () => {
      at += 1;
      if (at === frames.length) {
        if (!loop) return heard.current.onEnd?.();
        at = 0;
      }
      setFrame(at);
      heard.current.onFrame?.(at);
      timer = window.setTimeout(next, frames[at]!.ms);
    };
    setFrame(at);
    heard.current.onFrame?.(at);
    timer = window.setTimeout(next, frames[at]!.ms);
    return () => window.clearTimeout(timer);
  }, [clip, play, start]);
  return frame;
}

/** A cache of painted sprite cells, for games that draw on a canvas. */
export function cellCanvases(): (key: string, bytes: () => Uint8ClampedArray<ArrayBuffer>) => HTMLCanvasElement {
  const canvases = new Map<string, HTMLCanvasElement>();
  return (key, bytes) => {
    let canvas = canvases.get(key);
    if (!canvas) {
      canvas = document.createElement('canvas');
      canvas.width = canvas.height = CELL;
      canvas.getContext('2d')!.putImageData(new ImageData(bytes(), CELL, CELL), 0, 0);
      canvases.set(key, canvas);
    }
    return canvas;
  };
}
