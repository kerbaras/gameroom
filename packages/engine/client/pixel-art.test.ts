// @vitest-environment happy-dom
import { createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { describe, expect, it, vi } from 'vitest';
import { useClipFrame } from './pixel-art';

type Clip = { name: string; loop: boolean; frames: { ms: number }[] };

const wait = (ms: number) => new Promise((done) => setTimeout(done, ms));

/** Holds the thread as a slow render does, so timers fall due before React gets to its effects. */
function stall(ms: number) {
  const until = performance.now() + ms;
  while (performance.now() < until);
}

describe('useClipFrame', () => {
  it('never reports a frame of the clip it has left to the callback of the clip it has moved to', async () => {
    vi.stubGlobal('matchMedia', () => ({ matches: false }));
    const run: Clip = { name: 'run', loop: true, frames: Array.from({ length: 4 }, () => ({ ms: 30 })) };
    const stun: Clip = { name: 'stun', loop: true, frames: [{ ms: 1000 }] };
    const heard: string[] = [];
    function Sprite({ clip, slow }: { clip: Clip; slow?: boolean }) {
      if (slow) stall(40);
      useClipFrame(clip, true, (frame) => heard.push(`${clip.name} ${frame}`));
      return null;
    }
    const root = createRoot(document.createElement('div'));
    root.render(createElement(Sprite, { clip: run }));
    await vi.waitFor(() => expect(heard).toContain('run 1'));

    // The change of pose arrives in a render slow enough for the run clip's next frame to fall due during it.
    root.render(createElement(Sprite, { clip: stun, slow: true }));
    await wait(100);
    root.unmount();

    expect(heard.filter((entry) => entry.startsWith('stun'))).toEqual(['stun 0']);
  });

  it('plays from the frame it is given, and round to the first', async () => {
    vi.stubGlobal('matchMedia', () => ({ matches: false }));
    const idle: Clip = { name: 'idle', loop: true, frames: Array.from({ length: 3 }, () => ({ ms: 20 })) };
    const heard: number[] = [];
    function Sprite() {
      useClipFrame(idle, true, (frame) => heard.push(frame), undefined, 2);
      return null;
    }
    const root = createRoot(document.createElement('div'));
    root.render(createElement(Sprite));
    await vi.waitFor(() => expect(heard.length).toBeGreaterThan(3));
    root.unmount();
    expect(heard.slice(0, 4)).toEqual([2, 0, 1, 2]);
  });
});
