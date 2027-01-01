import { describe, expect, it } from 'vitest';
import { frameMeter, wantsFps } from './fps';

describe('wantsFps', () => {
  it('is on only for fps=1', () => {
    expect(wantsFps('?fps=1')).toBe(true);
    expect(wantsFps('?transport=sse&fps=1')).toBe(true);
    expect(wantsFps('')).toBe(false);
    expect(wantsFps('?fps=0')).toBe(false);
    expect(wantsFps('?fps')).toBe(false);
  });
});

describe('frameMeter', () => {
  it('reports once a second: the average rate and the slowest frame', () => {
    const meter = frameMeter(0);
    const texts: (string | undefined)[] = [];
    // 29 frames 25 ms apart, then one that took 275 ms: 30 frames in a second.
    for (let i = 1; i <= 29; i++) texts.push(meter(i * 25));
    texts.push(meter(1000));
    expect(texts.slice(0, 29).every((t) => t === undefined)).toBe(true);
    expect(texts[29]).toBe('30 fps · slowest 275 ms');
  });

  it('starts each second from nothing', () => {
    const meter = frameMeter(0);
    meter(500);
    meter(1000);
    let text: string | undefined;
    for (let i = 1; i <= 60; i++) text = meter(1000 + (i * 1000) / 60);
    expect(text).toBe('60 fps · slowest 17 ms');
  });
});
