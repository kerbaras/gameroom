import { describe, expect, it } from 'vitest';
import { AWAY_MS } from '@tapup/engine';
import type { ControlInput, PhoneView, SwipeDir } from '@tapup/engine';
import { playGame, type Played } from '@tapup/engine/testing';
import { BID_MS, REVEAL_MS, ROUNDS, STEP, TIP_SPREAD, WALLET, WORTH_MS, auctionHouse } from './logic';
import { LOTS } from './lots';
import { auctionHouseUi } from './ui';

type Game = Played<ControlInput, ReturnType<typeof auctionHouse.tvView>, PhoneView>;

const swipe = (g: Game, player: number, value: SwipeDir) => g.input(player, { control: 'bid', value, at: g.now(), turn: g.pad(player).turn });

/** Raises from nothing to `amount` a swipe at a time, and locks it in. */
function bid(g: Game, player: number, amount: number, lock = true): void {
  for (let at = 0; at < amount; at += STEP) swipe(g, player, 'up');
  if (lock) swipe(g, player, 'right');
}

const tipOf = (g: Game, player: number) => Number(/worth about \$(\d+)/.exec(g.pad(player).note!)![1]);

describe('auction house', () => {
  it('sells the lot to the highest bidder, who pays their own bid', () => {
    playGame(auctionHouse, ['Ann', 'Bob', 'Cleo'], (g) => {
      bid(g, 0, 30);
      bid(g, 1, 50);
      expect(g.tv().phase).toBe('bid');
      bid(g, 2, 20);
      const tv = g.tv();
      expect(tv.phase).toBe('reveal');
      expect(tv.bids).toEqual({ p1: 30, p2: 50, p3: 20 });
      expect(tv.sale).toMatchObject({ winner: 'p2', paid: 50 });
      expect(tv.cash).toEqual({ p1: WALLET, p2: WALLET - 50, p3: WALLET });
      expect(tv.won.p2).toEqual([tv.lot.art]);
      expect(tv.loot.p2).toBe(tv.sale!.worth);
      // The phones keep the price to themselves until the TV has shown it.
      expect(g.pad(1)).toMatchObject({ note: 'Eyes on the TV…', use: [] });
      expect(g.pad(1).big).toBeUndefined();
      g.advance(REVEAL_MS);
      expect(g.tv().phase).toBe('worth');
      expect(g.pad(1)).toMatchObject({ big: `$${tv.sale!.worth}`, note: expect.stringContaining('You paid $50') });
      expect(g.pad(0)).toMatchObject({ big: `$${tv.sale!.worth}`, note: 'Sold for $50' });
    });
  });

  it('keeps bids and the worth off the TV until the reveal', () => {
    playGame(auctionHouse, 3, (g) => {
      bid(g, 0, 40);
      bid(g, 1, 10, false);
      const tv = g.tv();
      expect(tv.bids).toBeNull();
      expect(tv.sale).toBeNull();
      expect(tv.locked).toEqual(['p1']);
      expect(JSON.stringify(tv)).not.toContain('"worth"');
      expect(JSON.stringify(tv)).not.toContain('"tip"');
    });
  });

  it('gives each player a private tip near the real worth and inside the range on the TV', () => {
    for (let seed = 1; seed <= 40; seed++) {
      playGame(
        auctionHouse,
        4,
        (g) => {
          const { lo, hi } = g.tv().lot;
          const tips = [0, 1, 2, 3].map((i) => tipOf(g, i));
          for (let i = 0; i < 4; i++) bid(g, i, 0);
          const worth = g.tv().sale!.worth;
          expect(worth).toBeGreaterThanOrEqual(lo);
          expect(worth).toBeLessThanOrEqual(hi);
          for (const tip of tips) {
            expect(Math.abs(tip - worth)).toBeLessThanOrEqual(TIP_SPREAD);
            expect(tip).toBeGreaterThanOrEqual(lo);
            expect(tip).toBeLessThanOrEqual(hi);
          }
        },
        { seed },
      );
    }
  });

  it('breaks a tie for the one who locked in first, and an unlocked bid loses to a locked one', () => {
    playGame(auctionHouse, 3, (g) => {
      bid(g, 2, 40, false);
      g.advance(1_000);
      bid(g, 1, 40);
      g.advance(1_000);
      bid(g, 0, 40);
      g.advance(BID_MS);
      expect(g.tv().sale).toMatchObject({ winner: 'p2', paid: 40 });
    });
  });

  it('closes the bidding on the clock and takes unlocked bids as they stand', () => {
    playGame(auctionHouse, 2, (g) => {
      bid(g, 0, 20, false);
      bid(g, 0, STEP, false);
      g.advance(BID_MS - 1);
      expect(g.tv().phase).toBe('bid');
      g.advance(1);
      expect(g.tv().sale).toMatchObject({ winner: 'p1', paid: 30 });
    });
  });

  it('leaves the lot unsold when nobody bids', () => {
    playGame(auctionHouse, 2, (g) => {
      g.advance(BID_MS);
      expect(g.tv().sale).toMatchObject({ winner: null, paid: 0 });
      expect(g.tv().cash).toEqual({ p1: WALLET, p2: WALLET });
    });
  });

  it('stays between nothing and the cash in hand, and ignores swipes after locking in', () => {
    playGame(auctionHouse, 2, (g) => {
      swipe(g, 0, 'down');
      expect(g.pad(0).big).toBe('Pass');
      bid(g, 0, WALLET + 3 * STEP, false);
      expect(g.pad(0).big).toBe(`$${WALLET}`);
      swipe(g, 0, 'down');
      swipe(g, 0, 'left');
      expect(g.pad(0)).toMatchObject({ big: `$${WALLET - STEP}`, use: ['bid'] });
      swipe(g, 0, 'right');
      swipe(g, 0, 'up');
      expect(g.pad(0)).toMatchObject({ big: `$${WALLET - STEP}`, note: 'Locked in', use: [] });
    });
  });

  it('moves the bid on the phone just as the server will', () => {
    playGame(auctionHouse, 2, (g) => {
      const dirs: SwipeDir[] = ['down', ...Array<SwipeDir>(WALLET / STEP + 2).fill('up'), 'left', 'down', 'right'];
      for (const dir of dirs) {
        const told = g.pad(0);
        swipe(g, 0, dir);
        expect(auctionHouseUi.ahead!(told, 'bid', dir).big).toBe(g.pad(0).big);
      }
    });
  });

  it('never lets a player bid more than the cash they have left', () => {
    playGame(auctionHouse, 2, (g) => {
      bid(g, 0, 80);
      bid(g, 1, 0);
      g.advance(REVEAL_MS + WORTH_MS);
      expect(g.pad(0).note).toContain('You have $20');
      bid(g, 0, 100);
      expect(g.pad(0).big).toBe('$20');
    });
  });

  it('counts down to the next lot without starting over when the worth shows', () => {
    playGame(auctionHouse, 2, (g) => {
      g.advance(BID_MS);
      const { deadline } = g.tv();
      expect(deadline).toBe(g.now() + REVEAL_MS + WORTH_MS);
      g.advance(REVEAL_MS);
      expect(g.tv()).toMatchObject({ phase: 'worth', deadline });
    });
  });

  it('plays every round and scores cash plus what the lots were really worth', () => {
    const game = playGame(auctionHouse, ['Ann', 'Bob'], (g) => {
      const seen = new Set<number>();
      let expected = WALLET;
      for (let round = 1; round <= ROUNDS; round++) {
        expect(g.tv().round).toBe(round);
        seen.add(g.tv().lot.art);
        bid(g, 0, 10);
        bid(g, 1, 0);
        expected += g.tv().sale!.worth - 10;
        g.advance(REVEAL_MS + WORTH_MS);
      }
      expect(seen.size).toBe(ROUNDS);
      expect(g.scores).toEqual({ p1: expected, p2: WALLET });
    });
    expect(game.scores).not.toBeNull();
  });

  it('goes on without a player who left, and ends when one is left', () => {
    playGame(auctionHouse, 3, (g) => {
      bid(g, 0, 10);
      bid(g, 1, 20);
      g.leave(2);
      expect(g.tv().sale).toMatchObject({ winner: 'p2' });
      expect(Object.keys(g.tv().cash)).toEqual(['p1', 'p2']);
      g.advance(REVEAL_MS + WORTH_MS);
      g.leave(1);
      expect(g.scores).toEqual({ p1: WALLET });
    });
  });

  it('has a sensible range on every lot', () => {
    expect(LOTS.length).toBeGreaterThanOrEqual(ROUNDS);
    for (const lot of LOTS) {
      expect(lot.lo % 5).toBe(0);
      expect(lot.hi % 5).toBe(0);
      expect(lot.lo).toBeGreaterThan(0);
      expect(lot.hi).toBeGreaterThan(lot.lo);
      expect(lot.hi).toBeLessThanOrEqual(WALLET);
    }
  });
});

describe('a phone that is gone', () => {
  it('closes the bidding without the bidder whose phone is gone, and counts the bid they left', () => {
    playGame(auctionHouse, 3, (g: Game) => {
      bid(g, 2, 40, false);
      g.connection(2, false);
      bid(g, 0, 20);
      bid(g, 1, 30);
      expect(g.tv().phase).toBe('bid');
      g.advance(AWAY_MS);
      expect(g.tv()).toMatchObject({ phase: 'reveal', sale: { winner: 'p3', paid: 40 } });
    });
  });

  it('waits again for a bidder who is back', () => {
    playGame(auctionHouse, 3, (g: Game) => {
      g.connection(2, false);
      g.advance(AWAY_MS);
      bid(g, 0, 20);
      g.connection(2, true);
      bid(g, 1, 30);
      expect(g.tv().phase).toBe('bid');
      bid(g, 2, 50);
      expect(g.tv()).toMatchObject({ phase: 'reveal', sale: { winner: 'p3', paid: 50 } });
    });
  });
});
