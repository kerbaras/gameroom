import { describe, expect, it } from 'vitest';
import { AWAY_MS } from '@tapup/engine';
import type { ControlInput, PhoneView } from '@tapup/engine';
import { playGame, type Played } from '@tapup/engine/testing';
import { CLUE_MS, MAX_CLUE, PICK_MS, REVEAL_MS, SKIP_MS, VOTE_MS, cardsEach, daydream, handSize, turnsEach } from './logic';

type Game = Played<ControlInput, ReturnType<typeof daydream.tvView>, PhoneView>;

const send = (g: Game, player: number, control: string, value: ControlInput['value']) => g.input(player, { control, value, at: g.now(), turn: g.pad(player).turn });
/** What a phone shows to choose from, or to look at. */
const cards = (g: Game, player: number): number[] => (g.pad(player).options ?? []).map(({ id }) => Number(id));
/** The card a phone keeps on show once it is put down or voted for. */
const chosen = (g: Game, player: number): number | null => (g.pad(player).chosen === undefined ? null : Number(g.pad(player).chosen));
const playCard = (g: Game, player: number, card = cards(g, player)[0]!) => send(g, player, 'card', String(card));
const vote = (g: Game, player: number, card: number) => send(g, player, 'vote', String(card));

/** Index of the storyteller among `g.players`. */
const teller = (g: Game): number => g.players.findIndex((p) => p.id === g.tv().teller);
const guessers = (g: Game): number[] => g.players.map((_, i) => i).filter((i) => i !== teller(g) && g.players[i]!.id in g.tv().scores);

/** The storyteller types a clue and tells it with their first card; returns that card. */
function tell(g: Game, clue = 'a quiet storm'): number {
  const card = cards(g, teller(g))[0]!;
  send(g, teller(g), 'clue', { text: clue, done: false });
  send(g, teller(g), 'story', String(card));
  return card;
}

/** Every guesser who still has to plays the first cards of their hand. Returns what each played. */
function playAll(g: Game): Record<number, number[]> {
  const waiting = guessers(g).filter((i) => g.tv().waiting.includes(g.players[i]!.id));
  return Object.fromEntries(waiting.map((i) => {
    const played = cards(g, i).slice(0, g.tv().need);
    for (const card of played) playCard(g, i, card);
    return [i, played];
  }));
}

/** A card `player` may vote for that is not the story card. */
const decoyFor = (g: Game, player: number, story: number): number => cards(g, player).find((card) => card !== story)!;

describe('Daydream', () => {
  it('deals private hands of distinct cards and starts with the first player as storyteller', () => {
    expect([3, 4, 5, 8].map(handSize)).toEqual([7, 6, 6, 6]);
    expect([3, 4, 5, 8].map(cardsEach)).toEqual([2, 1, 1, 1]);
    expect([3, 4, 5, 8].map(turnsEach)).toEqual([2, 2, 1, 1]);
    for (const players of [3, 4, 8]) {
      playGame(daydream, players, (g) => {
        const hands = g.players.map((_, i) => cards(g, i));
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
      expect(chosen(g, 0)).toBe(story);
      const bluff = cards(g, 1)[0]!;
      playCard(g, 1);
      expect(g.tv()).toMatchObject({ down: 2, waiting: ['p3', 'p4'] });
      playAll(g);

      expect(g.tv().phase).toBe('vote');
      expect(g.tv().lineup).toHaveLength(4);
      expect(g.tv().lineup.every((l) => l.owner === null && l.voters.length === 0)).toBe(true);
      expect(g.tv().storyCard).toBeNull();
      // A phone offers every card but its player's own, by the number it has on the TV.
      expect(cards(g, 1)).toEqual(g.tv().lineup.map((l) => l.card).filter((card) => card !== bluff));
      expect(g.pad(1).options!.map((o) => o.label)).toEqual(g.tv().lineup.flatMap((l, i) => (l.card === bluff ? [] : [`Number ${i + 1}`])));

      vote(g, 1, story);
      vote(g, 2, story);
      expect(g.tv()).toMatchObject({ phase: 'vote', waiting: ['p4'] });
      expect(g.tv().lineup.every((l) => l.voters.length === 0)).toBe(true);
      vote(g, 3, bluff);

      expect(g.tv()).toMatchObject({ phase: 'reveal', storyCard: story });
      expect(g.tv().lineup.find((l) => l.card === story)).toEqual({ card: story, owner: 'p1', voters: ['p2', 'p3'] });
      expect(g.tv().lineup.find((l) => l.owner === 'p2')!.voters).toEqual(['p4']);
    });
  });

  it('scores 3 for the storyteller and each finder, plus 1 per vote a decoy collects', () => {
    playGame(daydream, 4, (g) => {
      const story = tell(g);
      const played = playAll(g);
      vote(g, 1, story);
      vote(g, 2, played[1]![0]!);
      vote(g, 3, played[1]![0]!);
      expect(g.tv().gained).toEqual({ p1: 3, p2: 5, p3: 0, p4: 0 });
      expect(g.tv().scores).toEqual({ p1: 3, p2: 5, p3: 0, p4: 0 });
    });
  });

  it('gives the storyteller nothing when everybody or nobody finds the card', () => {
    playGame(daydream, 4, (g) => {
      const story = tell(g);
      const played = playAll(g);
      for (const i of guessers(g)) vote(g, i, story);
      expect(g.tv().gained).toEqual({ p1: 0, p2: 2, p3: 2, p4: 2 });
    });
    playGame(daydream, 4, (g) => {
      const story = tell(g);
      const played = playAll(g);
      vote(g, 1, played[2]![0]!);
      vote(g, 2, played[1]![0]!);
      vote(g, 3, played[1]![0]!);
      expect(g.tv().lineup.find((l) => l.card === story)!.voters).toEqual([]);
      expect(g.tv().gained).toEqual({ p1: 0, p2: 4, p3: 3, p4: 2 });
    });
  });

  it('gives nothing to a guesser who cast no vote, even when nobody found the card', () => {
    playGame(daydream, 4, (g) => {
      tell(g);
      const played = playAll(g);
      vote(g, 1, played[2]![0]!);
      g.advance(VOTE_MS);
      expect(g.tv()).toMatchObject({ phase: 'reveal', gained: { p1: 0, p2: 2, p3: 1, p4: 0 } });
    });
    playGame(daydream, 4, (g) => {
      tell(g);
      playAll(g);
      g.advance(VOTE_MS);
      expect(g.tv()).toMatchObject({ phase: 'reveal', gained: { p1: 0, p2: 0, p3: 0, p4: 0 } });
    });
  });

  it('keeps the count of who found the card as it was scored when a player leaves during the reveal', () => {
    playGame(daydream, 4, (g) => {
      const story = tell(g);
      const played = playAll(g);
      vote(g, 1, story);
      vote(g, 2, story);
      vote(g, 3, played[1]![0]!);
      expect(g.tv()).toMatchObject({ phase: 'reveal', found: { count: 2, of: 3 } });
      g.leave(3);
      expect(g.tv()).toMatchObject({ phase: 'reveal', found: { count: 2, of: 3 } });
    });
    playGame(daydream, 4, (g) => {
      tell(g);
      expect(g.tv().found).toBeNull();
    });
  });

  it('caps decoy points at 3 per round', () => {
    playGame(daydream, 6, (g) => {
      const story = tell(g);
      const played = playAll(g);
      const decoy = played[1]![0]!;
      vote(g, 1, story);
      for (const i of [2, 3, 4, 5]) vote(g, i, decoy);
      expect(g.tv().gained).toEqual({ p1: 3, p2: 6, p3: 0, p4: 0, p5: 0, p6: 0 });
    });
  });

  it('has each guesser play two cards with three players, one after the other', () => {
    playGame(daydream, 3, (g) => {
      const story = tell(g);
      expect(g.tv().need).toBe(2);
      const [first, second] = cards(g, 1) as [number, number];
      playCard(g, 1, first);
      playCard(g, 1, first); // already on the table
      expect(g.tv()).toMatchObject({ down: 2, waiting: ['p2', 'p3'] });
      expect(cards(g, 1)).not.toContain(first);
      playCard(g, 1, second);
      expect(g.tv()).toMatchObject({ down: 3, waiting: ['p3'] });
      playAll(g);
      expect(g.tv().lineup).toHaveLength(5);
      expect(cards(g, 1)).toHaveLength(3);
      vote(g, 1, story);
      vote(g, 2, second);
      expect(g.tv().gained).toEqual({ p1: 3, p2: 4, p3: 0 });
    });
  });

  it('takes the clue as it was last typed or sent, and none for one said out loud', () => {
    const told = (type: (g: Game) => void) => {
      let clue: string | null = null;
      playGame(daydream, 3, (g) => {
        type(g);
        send(g, 0, 'story', String(cards(g, 0)[0]!));
        ({ clue } = g.tv());
      });
      return clue;
    };
    const draft = (text: string) => (g: Game) => send(g, 0, 'clue', { text, done: false });
    const sent = (text: string) => (g: Game) => send(g, 0, 'clue', { text, done: true });
    expect(told(() => {})).toBe('');
    expect(told(draft('half a th'))).toBe('half a th');
    // The field empties as a clue is sent, and says so.
    expect(told((g) => { sent('a storm')(g); draft('')(g); })).toBe('a storm');
    expect(told((g) => { sent('a storm')(g); draft('a calm')(g); })).toBe('a calm');
  });

  it('ignores moves that are out of turn, not in hand, repeated or malformed', () => {
    playGame(daydream, 4, (g) => {
      const mine = cards(g, 0)[0]!;
      send(g, 1, 'clue', { text: 'not my turn', done: true });
      send(g, 1, 'story', String(cards(g, 1)[0]!));
      send(g, 0, 'story', String(cards(g, 1)[0]!)); // not my card
      playCard(g, 1);
      g.rawInput(0, { control: 'clue', value: { text: 'x'.repeat(MAX_CLUE + 1), done: true }, at: g.now(), turn: g.pad(0).turn });
      g.rawInput(0, 'clue');
      expect(g.tv().phase).toBe('clue');

      expect(tell(g, 'x'.repeat(MAX_CLUE))).toBe(mine);
      expect(g.tv().clue).toHaveLength(MAX_CLUE);
      playCard(g, 0, mine);
      playCard(g, 1, cards(g, 2)[0]!);
      expect(g.tv().down).toBe(1);
      const [played, other] = cards(g, 1) as [number, number];
      playCard(g, 1, played);
      playCard(g, 1, other);
      expect(chosen(g, 1)).toBe(played);
      expect(g.tv().down).toBe(2);
      playAll(g);

      vote(g, 0, played);
      vote(g, 1, played); // own card
      vote(g, 1, 123); // not in the lineup
      expect(chosen(g, 1)).toBeNull();
      expect(g.tv().waiting).toEqual(['p2', 'p3', 'p4']);
      vote(g, 1, mine);
      vote(g, 1, decoyFor(g, 1, mine)); // no changing your mind
      expect(chosen(g, 1)).toBe(mine);
    });
  });

  it('never waits on an idle phone: skips a silent storyteller, plays and closes votes for the rest', () => {
    playGame(daydream, 4, (g) => {
      g.advance(CLUE_MS);
      expect(g.tv()).toMatchObject({ phase: 'skip', skipped: 'timeout', teller: 'p1' });
      g.advance(SKIP_MS);
      expect(g.tv()).toMatchObject({ round: 2, phase: 'clue', teller: 'p2' });

      const story = tell(g);
      playCard(g, 0);
      g.advance(PICK_MS);
      expect(g.tv().phase).toBe('vote');
      expect(g.tv().lineup).toHaveLength(4);
      // Everyone put one card down, and so cannot vote for it.
      expect(cards(g, 2)).toHaveLength(3);

      vote(g, 0, story);
      g.advance(VOTE_MS);
      expect(g.tv()).toMatchObject({ phase: 'reveal', gained: { p1: 3, p2: 3, p3: 0, p4: 0 } });
      g.advance(REVEAL_MS);
      expect(g.tv()).toMatchObject({ round: 3, phase: 'clue', teller: 'p3' });
      expect(g.players.every((_, i) => cards(g, i).length === 6)).toBe(true);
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
          vote(g, first!, story);
          for (const i of rest) vote(g, i, decoyFor(g, i, story));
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
      playCard(g, 1);
      g.leave(0);
      expect(g.tv()).toMatchObject({ phase: 'skip', skipped: 'left', scores: { p2: 0, p3: 0, p4: 0 } });
      g.advance(SKIP_MS);
      // Three are left: two cards each, a hand of seven, and p1's second turn is gone.
      expect(g.tv()).toMatchObject({ round: 2, rounds: 7, phase: 'clue', teller: 'p2' });
      expect(cards(g, 1)).toHaveLength(7);
      tell(g);
      expect(g.tv().need).toBe(2);
    });
  });

  it('does not wait on a guesser who left, and keeps their card in the lineup', () => {
    playGame(daydream, 5, (g) => {
      const story = tell(g);
      for (const i of [1, 2, 3]) playCard(g, i);
      const gone = chosen(g, 3)!;
      g.leave(4);
      expect(g.tv().phase).toBe('vote');
      expect(g.tv().lineup).toHaveLength(4);

      vote(g, 1, story);
      vote(g, 2, gone);
      g.leave(3);
      expect(g.tv()).toMatchObject({ phase: 'reveal', gained: { p1: 3, p2: 3, p3: 0 } });
      expect(g.tv().lineup).toHaveLength(4);
      expect(g.tv().scores).toEqual({ p1: 3, p2: 3, p3: 0 });
    });
  });

  it('ends with the current scores when fewer than three players are left', () => {
    const game = playGame(daydream, 3, (g) => {
      const story = tell(g);
      const played = playAll(g);
      vote(g, 1, story);
      vote(g, 2, played[1]![0]!);
      g.leave(2);
    });
    expect(game.scores).toEqual({ p1: 3, p2: 4 });
  });

  it('ranks a player who left with the points they had', () => {
    const game = playGame(daydream, 3, (g) => {
      const story = tell(g);
      playAll(g);
      vote(g, 1, story);
      vote(g, 2, decoyFor(g, 2, story));
      expect(g.tv()).toMatchObject({ phase: 'reveal', scores: { p1: 3, p2: 4, p3: 0 } });
      g.leave(1);
    });
    expect(game.scores).toEqual({ p1: 3, p3: 0 });
    expect(game.left).toEqual({ p2: 4 });
  });
});

describe('a phone that is gone', () => {
  it('does not wait for a guesser whose phone is gone to play or to vote', () => {
    playGame(daydream, 4, (g: Game) => {
      const story = tell(g);
      const [gone, ...here] = guessers(g) as [number, number, number];
      g.connection(gone, false);
      for (const i of here) playCard(g, i);
      expect(g.tv().phase).toBe('pick');
      g.advance(AWAY_MS);
      // A card is played for them, as when the time runs out.
      expect(g.tv()).toMatchObject({ phase: 'vote' });
      expect(g.tv().lineup).toHaveLength(4);
      for (const i of here) vote(g, i, story);
      expect(g.tv().phase).toBe('reveal');
      expect(g.tv().found).toEqual({ count: 2, of: 3 });
    });
  });

  it('puts a storyteller whose phone is gone behind the next one who is here, without counting a round', () => {
    playGame(daydream, 3, (g: Game) => {
      const gone = teller(g);
      const { round, rounds } = g.tv();
      g.connection(gone, false);
      g.advance(AWAY_MS);
      expect(g.tv()).toMatchObject({ phase: 'clue', round, rounds, skipped: null });
      expect(teller(g)).not.toBe(gone);
      g.connection(gone, true);
      g.advance(CLUE_MS + SKIP_MS);
      expect(teller(g)).toBe(gone);
      tell(g);
      expect(g.tv().phase).toBe('pick');
    });
  });
});
