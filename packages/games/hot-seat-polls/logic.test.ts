import { describe, expect, it } from 'vitest';
import { playGame } from '@tapup/engine/testing';
import { MIN_SEAT_VOTES, REVEAL_MS, ROUNDS, VOTE_MS, hotSeatPolls } from './logic';
import { PROMPTS } from './prompts';

type Game = Parameters<Parameters<typeof playGame<unknown, { vote: string }, TvView, PadView>>[2]>[0];
type TvView = ReturnType<typeof hotSeatPolls.tvView>;
type PadView = ReturnType<typeof hotSeatPolls.padView>;

/** Casts one vote per entry: `picks[voter] = index of the player voted for`, or null to abstain. */
function vote(g: Game, picks: Array<number | null>): void {
  picks.forEach((pick, voter) => {
    if (pick !== null) g.input(voter, { vote: g.players[pick]!.id });
  });
}

describe('Hot Seat Polls', () => {
  it('ships a prompt set with no duplicates, large enough for many games', () => {
    expect(new Set(PROMPTS).size).toBe(PROMPTS.length);
    expect(PROMPTS.length).toBeGreaterThanOrEqual(ROUNDS * 8);
  });

  it('opens on round 1 with a prompt, every player as a choice and nothing revealed', () => {
    playGame(hotSeatPolls, ['Ann', 'Bob', 'Cy'], (g) => {
      const tv = g.tv();
      expect(tv).toMatchObject({ round: 1, rounds: ROUNDS, phase: 'vote', voted: [], tally: null, seat: [] });
      expect(PROMPTS).toContain(tv.prompt);
      expect(tv.deadline).toBe(g.now() + VOTE_MS);
      expect(g.pad(1).choices.map((c) => c.name)).toEqual(['Ann', 'Bob', 'Cy']);
      expect(g.pad(1)).toMatchObject({ pick: null, waitingFor: 3, score: 0 });
    });
  });

  it('keeps votes secret from the TV and from other phones until the reveal', () => {
    playGame(hotSeatPolls, 3, (g) => {
      vote(g, [1, 1, null]);
      const tv = g.tv();
      expect(tv.voted).toEqual(['p1', 'p2']);
      expect(tv.tally).toBeNull();
      expect(JSON.stringify(tv)).not.toContain('"votes"');
      expect(g.pad(0).pick).toBe('p2');
      expect(g.pad(2)).toMatchObject({ pick: null, waitingFor: 1, seat: [] });
    });
  });

  it('reveals as soon as everyone has voted and scores the voters who picked the hot seat', () => {
    playGame(hotSeatPolls, 4, (g) => {
      vote(g, [1, 1, 1, 0]);
      const tv = g.tv();
      expect(tv.phase).toBe('reveal');
      expect(tv.tally).toEqual({ p1: 1, p2: 3, p3: 0, p4: 0 });
      expect(tv.seat.map((p) => p.id)).toEqual(['p2']);
      expect(tv.scores).toEqual({ p1: 1, p2: 1, p3: 1, p4: 0 });
      expect(tv.deadline).toBe(g.now() + REVEAL_MS);
      expect(g.pad(0)).toMatchObject({ scored: true, score: 1 });
      expect(g.pad(3)).toMatchObject({ scored: false, score: 0 });
      expect(g.fx).toContainEqual({ to: 'all', name: 'reveal', d: { seat: ['p2'] } });
    });
  });

  it('shares the hot seat on a tie and pays both sides', () => {
    playGame(hotSeatPolls, 4, (g) => {
      vote(g, [2, 2, 3, 3]);
      expect(g.tv().seat.map((p) => p.id)).toEqual(['p3', 'p4']);
      expect(g.tv().scores).toEqual({ p1: 1, p2: 1, p3: 1, p4: 1 });
    });
  });

  it('gives no seat and no points when nobody agrees', () => {
    expect(MIN_SEAT_VOTES).toBe(2);
    playGame(hotSeatPolls, 3, (g) => {
      vote(g, [1, 2, 0]);
      expect(g.tv()).toMatchObject({ phase: 'reveal', seat: [], scores: { p1: 0, p2: 0, p3: 0 } });
    });
  });

  it('locks a vote in: a second vote, a vote for a stranger and a malformed vote change nothing', () => {
    playGame(hotSeatPolls, 3, (g) => {
      g.input(0, { vote: 'p2' });
      g.input(0, { vote: 'p3' });
      g.input(1, { vote: 'nobody' });
      g.rawInput(1, { vote: 3 });
      g.rawInput(1, {});
      expect(g.pad(0).pick).toBe('p2');
      expect(g.tv().voted).toEqual(['p1']);
    });
  });

  it('closes the round on the timer when a phone never votes, and ignores votes during the reveal', () => {
    playGame(hotSeatPolls, 3, (g) => {
      vote(g, [2, 2, null]);
      g.advance(VOTE_MS - 1);
      expect(g.tv().phase).toBe('vote');
      g.advance(1);
      expect(g.tv()).toMatchObject({ phase: 'reveal', seat: [{ id: 'p3' }], scores: { p1: 1, p2: 1, p3: 0 } });
      g.input(2, { vote: 'p3' });
      expect(g.tv().scores.p3).toBe(0);
      expect(g.pad(2).pick).toBeNull();
    });
  });

  it('still moves on when nobody votes at all', () => {
    playGame(hotSeatPolls, 3, (g) => {
      g.advance(VOTE_MS);
      expect(g.tv()).toMatchObject({ phase: 'reveal', seat: [], tally: { p1: 0, p2: 0, p3: 0 } });
      g.advance(REVEAL_MS);
      expect(g.tv()).toMatchObject({ phase: 'vote', round: 2 });
    });
  });

  it('plays ROUNDS different prompts and ends with the totals', () => {
    const prompts: string[] = [];
    const game = playGame(hotSeatPolls, 3, (g) => {
      for (let round = 1; round <= ROUNDS; round++) {
        expect(g.tv()).toMatchObject({ round, phase: 'vote', voted: [] });
        prompts.push(g.tv().prompt);
        // Players 0 and 1 always agree on player 0; player 2 joins them on even rounds.
        vote(g, [0, 0, round % 2 === 0 ? 0 : 1]);
        expect(g.scores).toBeNull();
        g.advance(REVEAL_MS);
      }
    });
    expect(new Set(prompts).size).toBe(ROUNDS);
    expect(game.scores).toEqual({ p1: ROUNDS, p2: ROUNDS, p3: ROUNDS / 2 });
  });

  it('deals a different deck for a different seed', () => {
    const first = (seed: number) => playGame(hotSeatPolls, 3, () => {}, { seed }).tv().prompt;
    expect(first(1)).toBe(first(1));
    expect(new Set([1, 2, 3, 4, 5].map(first)).size).toBeGreaterThan(1);
  });

  it('hands votes back when the player they picked leaves, and drops the leaver from the choices', () => {
    playGame(hotSeatPolls, 4, (g) => {
      vote(g, [3, 1, null, null]);
      g.leave(3);
      expect(g.tv().voted).toEqual(['p2']);
      expect(g.pad(0)).toMatchObject({ pick: null, waitingFor: 2 });
      expect(g.pad(0).choices.map((c) => c.id)).toEqual(['p1', 'p2', 'p3']);
      expect(g.tv().scores).toEqual({ p1: 0, p2: 0, p3: 0 });
      g.input(0, { vote: 'p4' });
      expect(g.pad(0).pick).toBeNull();
      vote(g, [1, null, 1]);
      expect(g.tv()).toMatchObject({ phase: 'reveal', seat: [{ id: 'p2' }] });
    });
  });

  it('reveals at once when the only player still to vote leaves', () => {
    playGame(hotSeatPolls, 4, (g) => {
      vote(g, [1, 1, 1, null]);
      expect(g.tv().phase).toBe('vote');
      g.leave(3);
      expect(g.tv()).toMatchObject({ phase: 'reveal', seat: [{ id: 'p2' }], scores: { p1: 1, p2: 1, p3: 1 } });
    });
  });

  it('keeps the hot seat and the points when the seated player leaves mid-reveal, and ends the game when one player is left', () => {
    const game = playGame(hotSeatPolls, 3, (g) => {
      vote(g, [2, 2, 2]);
      g.leave(2);
      expect(g.tv()).toMatchObject({ phase: 'reveal', seat: [{ id: 'p3', name: 'P3' }], tally: { p1: 0, p2: 0 }, scores: { p1: 1, p2: 1 } });
      expect(g.pad(0)).toMatchObject({ scored: true, score: 1 });
      expect(g.tv().tally).not.toHaveProperty('p3');
      g.advance(REVEAL_MS);
      expect(g.tv()).toMatchObject({ phase: 'vote', round: 2 });
      g.leave(1);
    });
    expect(game.scores).toEqual({ p1: 1 });
  });
});
