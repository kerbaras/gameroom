import { describe, expect, it } from 'vitest';
import { playGame } from '@tapup/engine/testing';
import { CLUE_MS, MAX_CLUE, PICK_MS, REVEAL_MS, SKIP_MS, VOTE_MS, cardsEach, daydream, handSize, turnsEach } from './logic';

type Input = Parameters<typeof daydream.onInput>[3];
type Game = Parameters<Parameters<typeof playGame<unknown, Input, ReturnType<typeof daydream.tvView>, ReturnType<typeof daydream.padView>>>[2]>[0];

/** Index of the storyteller among `g.players`. */
const teller = (g: Game): number => g.players.findIndex((p) => p.id === g.tv().teller);
const guessers = (g: Game): number[] => g.players.map((_, i) => i).filter((i) => i !== teller(g) && g.players[i]!.id in g.tv().scores);

/** The storyteller gives a clue for their first card; returns that card. */
function tell(g: Game, clue = 'a quiet storm'): number {
  const card = g.pad(teller(g)).hand[0]!;
  g.input(teller(g), { type: 'clue', card, clue });
  return card;
}

/** Every guesser plays the first cards of their hand. */
function playAll(g: Game): void {
  for (const i of guessers(g)) g.input(i, { type: 'play', cards: g.pad(i).hand.slice(0, g.tv().need) });
}

/** A card in the lineup that `player` did not play and that is not the story card. */
const decoyFor = (g: Game, player: number, story: number): number =>
  g.tv().lineup.map((l) => l.card).find((card) => card !== story && !g.pad(player).played.includes(card))!;

describe('Daydream', () => {
  it('deals private hands of distinct cards and starts with the first player as storyteller', () => {
    expect([3, 4, 5, 8].map(handSize)).toEqual([7, 6, 6, 6]);
    expect([3, 4, 5, 8].map(cardsEach)).toEqual([2, 1, 1, 1]);
    expect([3, 4, 5, 8].map(turnsEach)).toEqual([2, 2, 1, 1]);
    for (const players of [3, 4, 8]) {
      playGame(daydream, players, (g) => {
        const hands = g.players.map((_, i) => g.pad(i).hand);
        expect(hands.every((hand) => hand.length === handSize(players))).toBe(true);
        expect(new Set(hands.flat()).size).toBe(players * handSize(players));
        expect(g.tv()).toMatchObject({ round: 1, rounds: players * turnsEach(players), phase: 'clue', teller: 'p1', clue: null });
        expect(g.tv().waiting).toEqual(['p1']);
        expect(JSON.stringify(g.tv())).not.toContain(String(hands[0]![0]));
      });
    }
  });

  it('keeps the lineup anonymous until everyone voted, then reveals owners and votes', () => {
    playGame(daydream, 4, (g) => {
      const story = tell(g, '  a   quiet\nstorm ');
      expect(g.tv()).toMatchObject({ phase: 'pick', clue: 'a quiet storm', down: 1, lineup: [], storyCard: null });
      expect(g.pad(0).played).toEqual([story]);
      g.input(1, { type: 'play', cards: [g.pad(1).hand[0]!] });
      expect(g.tv()).toMatchObject({ down: 2, waiting: ['p3', 'p4'] });
      playAll(g);

      expect(g.tv().phase).toBe('vote');
      expect(g.tv().lineup).toHaveLength(4);
      expect(g.tv().lineup.every((l) => l.owner === null && l.voters.length === 0)).toBe(true);
      expect(g.tv().storyCard).toBeNull();
      expect(g.pad(1).storyCard).toBeNull();

      g.input(1, { type: 'vote', card: story });
      g.input(2, { type: 'vote', card: story });
      expect(g.tv()).toMatchObject({ phase: 'vote', waiting: ['p4'] });
      expect(g.tv().lineup.every((l) => l.voters.length === 0)).toBe(true);
      g.input(3, { type: 'vote', card: g.pad(1).played[0]! });

      expect(g.tv()).toMatchObject({ phase: 'reveal', storyCard: story });
      expect(g.tv().lineup.find((l) => l.card === story)).toEqual({ card: story, owner: 'p1', voters: ['p2', 'p3'] });
      expect(g.tv().lineup.find((l) => l.owner === 'p2')!.voters).toEqual(['p4']);
    });
  });

  it('scores 3 for the storyteller and each finder, plus 1 per vote a decoy collects', () => {
    playGame(daydream, 4, (g) => {
      const story = tell(g);
      playAll(g);
      g.input(1, { type: 'vote', card: story });
      g.input(2, { type: 'vote', card: g.pad(1).played[0]! });
      g.input(3, { type: 'vote', card: g.pad(1).played[0]! });
      expect(g.tv().gained).toEqual({ p1: 3, p2: 5, p3: 0, p4: 0 });
      expect(g.tv().scores).toEqual({ p1: 3, p2: 5, p3: 0, p4: 0 });
    });
  });

  it('gives the storyteller nothing when everybody or nobody finds the card', () => {
    playGame(daydream, 4, (g) => {
      const story = tell(g);
      playAll(g);
      for (const i of guessers(g)) g.input(i, { type: 'vote', card: story });
      expect(g.tv().gained).toEqual({ p1: 0, p2: 2, p3: 2, p4: 2 });
    });
    playGame(daydream, 4, (g) => {
      const story = tell(g);
      playAll(g);
      g.input(1, { type: 'vote', card: g.pad(2).played[0]! });
      g.input(2, { type: 'vote', card: g.pad(1).played[0]! });
      g.input(3, { type: 'vote', card: g.pad(1).played[0]! });
      expect(g.tv().lineup.find((l) => l.card === story)!.voters).toEqual([]);
      expect(g.tv().gained).toEqual({ p1: 0, p2: 4, p3: 3, p4: 2 });
    });
  });

  it('caps decoy points at 3 per round', () => {
    playGame(daydream, 6, (g) => {
      const story = tell(g);
      playAll(g);
      const decoy = g.pad(1).played[0]!;
      g.input(1, { type: 'vote', card: story });
      for (const i of [2, 3, 4, 5]) g.input(i, { type: 'vote', card: decoy });
      expect(g.tv().gained).toEqual({ p1: 3, p2: 6, p3: 0, p4: 0, p5: 0, p6: 0 });
    });
  });

  it('has each guesser play two cards with three players', () => {
    playGame(daydream, 3, (g) => {
      const story = tell(g);
      expect(g.tv().need).toBe(2);
      g.input(1, { type: 'play', cards: [g.pad(1).hand[0]!] });
      g.input(1, { type: 'play', cards: [g.pad(1).hand[0]!, g.pad(1).hand[0]!] });
      expect(g.pad(1).played).toEqual([]);
      playAll(g);
      expect(g.tv().lineup).toHaveLength(5);
      expect(g.pad(1).hand).toHaveLength(5);
      g.input(1, { type: 'vote', card: story });
      g.input(2, { type: 'vote', card: g.pad(1).played[1]! });
      expect(g.tv().gained).toEqual({ p1: 3, p2: 4, p3: 0 });
    });
  });

  it('ignores moves that are out of turn, not in hand, repeated or malformed', () => {
    playGame(daydream, 4, (g) => {
      const mine = g.pad(0).hand[0]!;
      g.input(1, { type: 'clue', card: g.pad(1).hand[0]!, clue: 'not my turn' });
      g.input(0, { type: 'clue', card: g.pad(1).hand[0]!, clue: 'not my card' });
      g.input(1, { type: 'play', cards: [g.pad(1).hand[0]!] });
      g.rawInput(0, { type: 'clue', card: mine });
      g.rawInput(0, { type: 'clue', card: -1, clue: 'x' });
      g.rawInput(0, 'clue');
      expect(g.tv().phase).toBe('clue');

      g.input(0, { type: 'clue', card: mine, clue: 'x'.repeat(MAX_CLUE + 20) });
      expect(g.tv().clue).toHaveLength(MAX_CLUE);
      g.input(0, { type: 'play', cards: [g.pad(0).hand[0]!] });
      g.input(1, { type: 'play', cards: [g.pad(2).hand[0]!] });
      expect(g.tv().down).toBe(1);
      const played = g.pad(1).hand[0]!;
      g.input(1, { type: 'play', cards: [played] });
      g.input(1, { type: 'play', cards: [g.pad(1).hand[0]!] });
      expect(g.pad(1).played).toEqual([played]);
      playAll(g);

      g.input(0, { type: 'vote', card: played });
      g.input(1, { type: 'vote', card: played }); // own card
      g.input(1, { type: 'vote', card: 123 }); // not in the lineup
      expect(g.pad(1).vote).toBeNull();
      g.input(1, { type: 'vote', card: mine });
      g.input(1, { type: 'vote', card: decoyFor(g, 1, mine) }); // no changing your mind
      expect(g.pad(1).vote).toBe(mine);
    });
  });

  it('never waits on an idle phone: skips a silent storyteller, plays and closes votes for the rest', () => {
    playGame(daydream, 4, (g) => {
      g.advance(CLUE_MS);
      expect(g.tv()).toMatchObject({ phase: 'skip', skipped: 'timeout', teller: 'p1' });
      g.advance(SKIP_MS);
      expect(g.tv()).toMatchObject({ round: 2, phase: 'clue', teller: 'p2' });

      const story = tell(g);
      g.input(0, { type: 'play', cards: [g.pad(0).hand[0]!] });
      g.advance(PICK_MS);
      expect(g.tv().phase).toBe('vote');
      expect(g.tv().lineup).toHaveLength(4);
      expect(g.pad(2).played).toHaveLength(1);
      expect(g.pad(2).hand).toHaveLength(5);

      g.input(0, { type: 'vote', card: story });
      g.advance(VOTE_MS);
      expect(g.tv()).toMatchObject({ phase: 'reveal', gained: { p1: 3, p2: 3, p3: 0, p4: 0 } });
      g.advance(REVEAL_MS);
      expect(g.tv()).toMatchObject({ round: 3, phase: 'clue', teller: 'p3' });
      expect(g.players.every((_, i) => g.pad(i).hand.length === 6)).toBe(true);
    });
  });

  it('plays every storyteller turn and ends with the totals', () => {
    for (const players of [3, 5, 8]) {
      const game = playGame(daydream, players, (g) => {
        const rounds = players * turnsEach(players);
        const seen = new Set<number>();
        for (let round = 1; round <= rounds; round++) {
          expect(g.tv()).toMatchObject({ round, rounds, phase: 'clue', teller: `p${((round - 1) % players) + 1}` });
          const story = tell(g);
          playAll(g);
          for (const { card } of g.tv().lineup) {
            expect(seen.has(card)).toBe(false);
            seen.add(card);
          }
          const [first, ...rest] = guessers(g);
          g.input(first!, { type: 'vote', card: story });
          for (const i of rest) g.input(i, { type: 'vote', card: decoyFor(g, i, story) });
          expect(g.scores).toBeNull();
          g.advance(REVEAL_MS);
        }
      });
      expect(game.scores).not.toBeNull();
      expect(Object.keys(game.scores!)).toHaveLength(players);
      expect(Object.values(game.scores!).every((n) => n >= 3)).toBe(true);
    }
  });

  it('drops the round when the storyteller leaves and carries on without them', () => {
    playGame(daydream, 4, (g) => {
      tell(g);
      g.input(1, { type: 'play', cards: [g.pad(1).hand[0]!] });
      g.leave(0);
      expect(g.tv()).toMatchObject({ phase: 'skip', skipped: 'left', scores: { p2: 0, p3: 0, p4: 0 } });
      g.advance(SKIP_MS);
      // Three are left: two cards each, a hand of seven, and p1's second turn is gone.
      expect(g.tv()).toMatchObject({ round: 2, rounds: 7, phase: 'clue', teller: 'p2' });
      expect(g.pad(1).hand).toHaveLength(7);
      tell(g);
      expect(g.tv().need).toBe(2);
    });
  });

  it('does not wait on a guesser who left, and keeps their card in the lineup', () => {
    playGame(daydream, 5, (g) => {
      const story = tell(g);
      for (const i of [1, 2, 3]) g.input(i, { type: 'play', cards: [g.pad(i).hand[0]!] });
      g.leave(4);
      expect(g.tv().phase).toBe('vote');
      expect(g.tv().lineup).toHaveLength(4);

      const gone = g.pad(3).played[0]!;
      g.input(1, { type: 'vote', card: story });
      g.input(2, { type: 'vote', card: gone });
      g.leave(3);
      expect(g.tv()).toMatchObject({ phase: 'reveal', gained: { p1: 3, p2: 3, p3: 0 } });
      expect(g.tv().lineup).toHaveLength(4);
      expect(g.tv().scores).toEqual({ p1: 3, p2: 3, p3: 0 });
    });
  });

  it('ends with the current scores when fewer than three players are left', () => {
    const game = playGame(daydream, 3, (g) => {
      const story = tell(g);
      playAll(g);
      g.input(1, { type: 'vote', card: story });
      g.input(2, { type: 'vote', card: g.pad(1).played[0]! });
      g.leave(2);
    });
    expect(game.scores).toEqual({ p1: 3, p2: 4 });
    expect(game.left).toEqual({ p3: 0 });
  });

  it('keeps a player who leaves in the results with the points they had', () => {
    const game = playGame(daydream, 3, (g) => {
      const story = tell(g);
      playAll(g);
      g.input(1, { type: 'vote', card: story });
      g.input(2, { type: 'vote', card: g.pad(1).played[0]! });
      expect(g.tv()).toMatchObject({ phase: 'reveal', scores: { p1: 3, p2: 4, p3: 0 } });
      g.leave(1);
    });
    expect(game.left).toEqual({ p2: 4 });
    expect(game.scores).toEqual({ p1: 3, p3: 0 });
  });
});
