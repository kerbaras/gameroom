import { describe, expect, it } from 'vitest';
import { CELL } from '../avatar';
import { cues, effect, effectClips, effects, item, itemClip, props } from '.';

const painted = (pixels: Uint32Array) => pixels.reduce((n, p) => n + (p ? 1 : 0), 0);

describe('effects', () => {
  it('has the kit\'s 24, each with ten timed frames', () => {
    expect(effects).toHaveLength(24);
    for (const name of effects) {
      expect(effectClips[name].frames).toHaveLength(10);
      for (const { ms } of effectClips[name].frames) expect(ms).toBeGreaterThan(0);
    }
  });

  it('draws every effect inside the cell, changing over its frames', () => {
    for (const name of effects) {
      const frames = effectClips[name].frames.map((_, i) => effect(name, i).pixels);
      for (const pixels of frames) expect(pixels).toHaveLength(CELL * CELL);
      expect(frames.some((pixels) => painted(pixels) > 0)).toBe(true);
      expect(new Set(frames.map((pixels) => pixels.join())).size).toBeGreaterThan(1);
    }
  });

  it('loops the states a player stays in and plays the rest once', () => {
    expect(effects.filter((name) => effectClips[name].loop).sort()).toEqual(['boost', 'portal', 'shield', 'sleep', 'star', 'stun']);
  });
});

describe('props and cues', () => {
  it('has the kit\'s 24 props and 12 cues, each drawn in all eight frames', () => {
    expect(props).toHaveLength(24);
    expect(cues).toHaveLength(12);
    for (const name of [...props, ...cues]) {
      const clip = itemClip(name);
      expect(clip.loop).toBe(true);
      expect(clip.frames).toHaveLength(8);
      for (let i = 0; i < 8; i++) expect(painted(item(name, i).pixels)).toBeGreaterThan(0);
    }
  });

  it('paints a prop in the colour of the player it belongs to', () => {
    expect(item('balloon', 0, 0).pixels).not.toEqual(item('balloon', 0, 3).pixels);
  });
});
