import { describe, expect, it } from 'vitest';
import { aim, game, MAX_POWER, MIN_POWER } from '.';
import { DEAD_PX, readDrag } from './Aim';
import { playGame } from './testing';

describe('aim', () => {
  it('points the way the finger went, with its length as the power', () => {
    expect(readDrag(0, 100, 200)).toEqual({ angle: 90, power: 50 });
    expect(readDrag(100, 100, 200)!.angle).toBe(45);
    expect(readDrag(-100, 0, 200)).toEqual({ angle: 180, power: 50 });
  });

  it('stays inside what a game accepts', () => {
    expect(readDrag(0, 900, 200)!.power).toBe(MAX_POWER);
    expect(readDrag(0, DEAD_PX, 2000)!.power).toBe(MIN_POWER);
    // A drag below the horizon aims flat, not into the ground.
    expect(readDrag(80, -60, 200)!.angle).toBe(0);
    expect(readDrag(-80, -60, 200)!.angle).toBe(180);
  });

  it('is nothing until the finger has travelled, so a tap fires nothing', () => {
    expect(readDrag(0, 0, 200)).toBeNull();
    expect(readDrag(DEAD_PX - 8, 5, 200)).toBeNull();
  });

  it('reaches the game only when a drag could have made it', () => {
    const seen: number[] = [];
    const cannon = game({ id: 'cannon', name: 'Cannon', blurb: '', players: [2, 2] })
      .table({ deal: () => ({}), score: () => 0 })
      .phases({ aim: { ms: 1_000, controls: ['aim'], acts: (_, players) => players, next: () => 'results' } })
      .control('aim', aim('Drag'), (_, __, { angle }) => void seen.push(angle))
      .build({ tv: () => null, phone: () => ({}) });
    playGame(cannon, 2, (g) => {
      const send = (value: unknown) => g.rawInput(0, { control: 'aim', value, at: g.now(), turn: g.pad(0).turn });
      for (const bad of [{ angle: 181, power: 50, fire: true }, { angle: 45, power: 101, fire: true }, { angle: 45.5, power: 50, fire: true }, { angle: 45, power: 5, fire: true }, { angle: 45 }]) send(bad);
      expect(seen).toEqual([]);
      send({ angle: 45, power: 50, fire: true });
      expect(seen).toEqual([45]);
    });
  });
});
