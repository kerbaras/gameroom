// @vitest-environment happy-dom
import { createElement } from 'react';
import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';
import { describe, expect, it, vi } from 'vitest';
import { playGame } from '@tapup/engine/testing';
import { TICK_MS, licenseToCrash } from './logic';
import { TRACKS, TRAFFIC_R } from './track';
import { licenseToCrashUi } from './ui';

describe('License to Crash on the TV', () => {
  it.each(TRACKS)('shows CRASH! over a car that has just hit a truck on $name, and takes it down again', (track) => {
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
      const trucks = () => Array.from({ length: track.trafficCount }, (_, i) => track.trafficAt(i, g.now() - g.tv().startsAt));
      const away = (truck: { x: number; y: number }) => Math.hypot(truck.x - car().x, truck.y - car().y);
      g.advance(4_000);
      expect(tv()).not.toContain('CRASH!');

      // Chase the nearest truck until the car runs into it.
      g.input(1, { control: 'gas', value: true, at: g.now() });
      for (let ms = 0; ms < 60_000 && !car().hitAt; ms += TICK_MS) {
        const truck = trucks().reduce((near, next) => (away(next) < away(near) ? next : near));
        const turn = Math.atan2(truck.y - car().y, truck.x - car().x) - car().a;
        g.input(0, { control: 'steer', value: Math.sign(Math.sin(turn)), at: g.now() });
        g.advance(TICK_MS);
      }

      expect(car().hitAt).toBeGreaterThan(0);
      expect(trucks().some((truck) => away(truck) < TRAFFIC_R * 2)).toBe(true);
      expect(tv()).toContain('CRASH!');
      expect(tv(g.now() + 2_000)).not.toContain('CRASH!');
    }, { level: track.id });
  });
});
