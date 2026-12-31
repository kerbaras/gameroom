// @vitest-environment happy-dom
import { createElement } from 'react';
import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';
import { describe, expect, it, vi } from 'vitest';
import { playGame } from '@tapup/engine/testing';
import { TICK_MS, licenseToCrash } from './logic';
import { TRAFFIC_COUNT, TRAFFIC_R, trafficAt } from './track';
import { licenseToCrashUi } from './ui';

describe('License to Crash on the TV', () => {
  it('shows CRASH! over a car that has just hit a truck, and takes it down again', () => {
    vi.stubGlobal('matchMedia', () => ({ matches: true }));
    playGame(licenseToCrash, 2, (g) => {
      /** What the TV writes on the screen at `now`. */
      const tv = (now = g.now()) => {
        const stage = document.createElement('div');
        const root = createRoot(stage);
        flushSync(() => root.render(createElement(licenseToCrashUi.Tv, { view: g.tv(), players: g.players, now: () => now })));
        const text = stage.textContent;
        root.unmount();
        return text;
      };
      const car = () => g.tv().cars[0]!;
      g.advance(4_000);
      // Out into the lane the traffic keeps to, and across the path of a truck.
      g.input(1, { control: 'gas', value: true, at: g.now() });
      g.input(0, { control: 'steer', value: 1, at: g.now() });
      g.advance(1_000);
      g.input(0, { control: 'steer', value: -1, at: g.now() });
      g.advance(3_000);
      g.input(0, { control: 'steer', value: 0, at: g.now() });
      expect(tv()).not.toContain('CRASH!');
      for (let ms = 0; ms < 5_000 && !car().hitAt; ms += TICK_MS) g.advance(TICK_MS);

      const { x, y, hitAt } = car();
      const trucks = Array.from({ length: TRAFFIC_COUNT }, (_, i) => trafficAt(i, hitAt));
      expect(trucks.some((truck) => Math.hypot(truck.x - x, truck.y - y) < TRAFFIC_R * 2)).toBe(true);
      expect(tv()).toContain('CRASH!');
      expect(tv(g.now() + 2_000)).not.toContain('CRASH!');
    });
  });
});
