import { describe, expect, it } from 'vitest';
import { playGame } from '@tapup/engine/testing';
import { BID_MS, REVEAL_MS, ROUNDS, STEP, TIP_SPREAD, WALLET, auctionHouse } from './logic';
import { LOTS } from './lots';

const bid = (amount: number, lock = true) => ({ bid: amount, lock });

describe('auction house', () => {
  it('sells the lot to the highest bidder, who pays their own bid', () => {
    playGame(auctionHouse, ['Ann', 'Bob', 'Cleo'], (g) => {
      g.input(0, bid(30));
      g.input(1, bid(50));
      expect(g.tv().phase).toBe('bid');
      g.input(2, bid(20));
      const tv = g.tv();
      expect(tv.phase).toBe('reveal');
      expect(tv.bids).toEqual({ p1: 30, p2: 50, p3: 20 });
      expect(tv.sale).toMatchObject({ winner: 'p2', paid: 50 });
      expect(tv.cash).toEqual({ p1: WALLET, p2: WALLET - 50, p3: WALLET });
      expect(tv.won.p2).toEqual([tv.lot.art]);
      expect(tv.loot.p2).toBe(tv.sale!.worth);
      expect(g.pad(1).sale).toMatchObject({ mine: true });
      expect(g.pad(0).sale).toMatchObject({ mine: false });
    });
  });

  it('keeps bids and the worth off the TV until the reveal', () => {
    playGame(auctionHouse, 3, (g) => {
      g.input(0, bid(40));
      g.input(1, bid(10, false));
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
          const tips = [0, 1, 2, 3].map((i) => g.pad(i).tip);
          for (let i = 0; i < 4; i++) g.input(i, bid(0));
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
      g.input(2, bid(40, false));
      g.advance(1_000);
      g.input(1, bid(40));
      g.advance(1_000);
      g.input(0, bid(40));
      g.advance(BID_MS);
      expect(g.tv().sale).toMatchObject({ winner: 'p2', paid: 40 });
    });
  });

  it('closes the bidding on the clock and takes unlocked bids as they stand', () => {
    playGame(auctionHouse, 2, (g) => {
      g.input(0, bid(20, false));
      g.input(0, bid(30, false));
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

  it('ignores a bid after locking in, a repeated message, and anything off the grid', () => {
    playGame(auctionHouse, 2, (g) => {
      g.input(0, bid(20, false));
      g.input(0, bid(20, false));
      expect(g.pad(0)).toMatchObject({ bid: 20, locked: false });
      g.rawInput(0, { bid: 25, lock: false });
      g.rawInput(0, { bid: WALLET + STEP, lock: true });
      g.rawInput(0, { bid: -STEP, lock: true });
      expect(g.pad(0)).toMatchObject({ bid: 20, locked: false });
      g.input(0, bid(20));
      g.input(0, bid(90, false));
      expect(g.pad(0)).toMatchObject({ bid: 20, locked: true });
    });
  });

  it('never lets a player bid more than the cash they have left', () => {
    playGame(auctionHouse, 2, (g) => {
      g.input(0, bid(80));
      g.input(1, bid(0));
      g.advance(REVEAL_MS);
      expect(g.pad(0).cash).toBe(20);
      g.input(0, bid(100));
      expect(g.pad(0).bid).toBe(20);
    });
  });

  it('plays every round and scores cash plus what the lots were really worth', () => {
    const game = playGame(auctionHouse, ['Ann', 'Bob'], (g) => {
      const seen = new Set<number>();
      let expected = WALLET;
      for (let round = 1; round <= ROUNDS; round++) {
        expect(g.tv().round).toBe(round);
        seen.add(g.tv().lot.art);
        g.input(0, bid(10));
        g.input(1, bid(0));
        expected += g.tv().sale!.worth - 10;
        g.advance(REVEAL_MS);
      }
      expect(seen.size).toBe(ROUNDS);
      expect(g.scores).toEqual({ p1: expected, p2: WALLET });
    });
    expect(game.scores).not.toBeNull();
  });

  it('goes on without a player who left, and ends when one is left', () => {
    playGame(auctionHouse, 3, (g) => {
      g.input(0, bid(10));
      g.input(1, bid(20));
      g.leave(2);
      expect(g.tv().sale).toMatchObject({ winner: 'p2' });
      expect(Object.keys(g.tv().cash)).toEqual(['p1', 'p2']);
      g.advance(REVEAL_MS);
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
