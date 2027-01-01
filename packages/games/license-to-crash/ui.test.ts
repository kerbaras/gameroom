// @vitest-environment happy-dom
import { createElement } from 'react';
import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';
import { describe, expect, it, vi } from 'vitest';
import { playGame } from '@tapup/engine/testing';
import { TICK_MS, licenseToCrash } from './logic';
import { TRACKS, TRAFFIC_R, WORLD_H, WORLD_W } from './track';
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

  it.each([[3, 3], [80, 3], [157, 3], [3, 45], [157, 45], [3, 87], [157, 87]])('keeps CRASH! on the screen for a car hit at %i, %i', (x, y) => {
    vi.stubGlobal('matchMedia', () => ({ matches: true }));
    playGame(licenseToCrash, 2, (g) => {
      g.advance(5_000);
      const view = g.tv();
      const car = { ...view.cars[0]!, x, y, hitAt: g.now() - view.startsAt };
      const stage = document.createElement('div');
      const root = createRoot(stage);
      flushSync(() => root.render(createElement(licenseToCrashUi.Tv, { view: { ...view, cars: [car] }, players: g.players, now: g.now })));
      // The label hangs from the nearest element that has a place on the circuit: the middle of its bottom edge.
      const { style } = stage.querySelector('.ltc__bang')!.closest<HTMLElement>('[style*="--x"]')!;
      const [labelX, labelY] = ['--x', '--y'].map((name) => Number(style.getPropertyValue(name))) as [number, number];
      root.unmount();
      // At the top of its pop, with its outline, the label is 14.4 wide and reaches from 4.3 above its place to 0.9 below.
      expect(labelX - 7.2).toBeGreaterThanOrEqual(0);
      expect(labelX + 7.2).toBeLessThanOrEqual(WORLD_W);
      expect(labelY - 4.3).toBeGreaterThanOrEqual(0);
      expect(labelY + 0.9).toBeLessThanOrEqual(WORLD_H);
    });
  });

  it.each([
    ['one CRASH! for two cars that ran into each other', [80, 13], [84.6, 13], 1],
    ['a CRASH! each for two cars that crashed apart', [40, 13], [120, 70], 2],
  ] as const)('shows %s', (_, one, other, labels) => {
    vi.stubGlobal('matchMedia', () => ({ matches: true }));
    playGame(licenseToCrash, 4, (g) => {
      g.advance(5_000);
      const view = g.tv();
      const hitAt = g.now() - view.startsAt;
      const cars = [one, other].map(([x, y], i) => ({ ...view.cars[i]!, x, y, hitAt }));
      const stage = document.createElement('div');
      const root = createRoot(stage);
      flushSync(() => root.render(createElement(licenseToCrashUi.Tv, { view: { ...view, cars }, players: g.players, now: g.now })));
      expect(stage.querySelectorAll('.ltc__bang')).toHaveLength(labels);
      const show = (x: number, y: number) => flushSync(() => root.render(createElement(licenseToCrashUi.Tv, { view: { ...view, cars: [cars[0]!, { ...cars[1]!, x, y }] }, players: g.players, now: g.now })));
      // Cars that come together share a label from then on: it does not come back as they part.
      show(one[0] + 3, one[1]);
      expect(stage.querySelectorAll('.ltc__bang')).toHaveLength(1);
      show(one[0], one[1] + 40);
      expect(stage.querySelectorAll('.ltc__bang')).toHaveLength(1);
      root.unmount();
    });
  });
});
