import { describe, expect, it } from 'vitest';
import { AWAY_MS } from '@tapup/engine';
import type { ControlInput, PhoneView } from '@tapup/engine';
import { playGame, type Played } from '@tapup/engine/testing';
import { CLUE_MS, DEAL_MS, GUESS_MS, POINTS, REVEAL_MS, ROUNDS, VOTE_MS, spyAmongUs } from './logic';
import { TOPICS } from './words';

type Game = Played<ControlInput, ReturnType<typeof spyAmongUs.tvView>, PhoneView>;

const send = (g: Game, i: number, control: string, value: string | true = true, turn = g.pad(i).turn) => g.input(i, { control, value, at: g.now(), turn });
const peek = (g: Game, i: number) => send(g, i, 'card');
const said = (g: Game, i: number, turn?: number) => send(g, i, 'said', true, turn);
const vote = (g: Game, i: number, suspect: number) => send(g, i, 'vote', g.players[suspect]!.id);

const seats = (g: Game) => g.players.map((_, i) => i);
const cardOf = (g: Game, i: number) => g.pad(i)?.secret?.word;
const spyOf = (g: Game) => seats(g).find((i) => cardOf(g, i) === 'SPY')!;
const crewOf = (g: Game) => seats(g).filter((i) => cardOf(g, i) && cardOf(g, i) !== 'SPY');
const wordOf = (g: Game) => cardOf(g, crewOf(g)[0]!)!;
const speakerOf = (g: Game) => g.players.findIndex((p) => p.id === g.tv().speaker);
const gainOf = (g: Game, i: number) => g.tv().players.find((p) => p.id === g.players[i]!.id)!.gain;

function toVote(g: Game) {
  for (const i of seats(g)) peek(g, i);
  while (g.tv().phase === 'clues') said(g, speakerOf(g));
}

/** Everyone votes for `suspect`; the suspect votes for someone else. */
function voteOut(g: Game, suspect: number) {
  const other = seats(g).find((i) => i !== suspect)!;
  for (const i of seats(g)) vote(g, i, i === suspect ? other : suspect);
}

describe('spy among us', () => {
  it('deals one spy, the same word to everyone else, and keeps both off the TV', () => {
    playGame(spyAmongUs, 5, (g) => {
      const crew = crewOf(g);
      expect(crew).toHaveLength(4);
      const word = wordOf(g);
      expect(TOPICS.find((t) => t.name === g.tv().topic)!.words).toContain(word);
      for (const i of crew) expect(cardOf(g, i)).toBe(word);
      const spy = spyOf(g);
      expect(g.pad(spy).secret!.under).toContain(g.tv().topic);

      const hidden = () => {
        const tv = JSON.stringify(g.tv());
        expect(tv).not.toContain(word);
        expect(g.tv().spy).toBeNull();
        expect(g.tv().votes).toBeNull();
        expect(JSON.stringify(g.pad(spy))).not.toContain(word);
      };
      hidden();
      toVote(g);
      expect(g.tv().phase).toBe('vote');
      hidden();
      vote(g, crew[0]!, crew[1]!);
      hidden();
    });
  });

  it('moves to the clues once everyone has looked, or when the deal times out', () => {
    playGame(spyAmongUs, 3, (g) => {
      peek(g, 0);
      peek(g, 1);
      expect(g.tv().phase).toBe('deal');
      expect(g.tv().players.map((p) => p.seen)).toEqual([true, true, false]);
      peek(g, 2);
      expect(g.tv().phase).toBe('clues');
    });
    playGame(spyAmongUs, 3, (g) => {
      g.advance(DEAL_MS);
      expect(g.tv().phase).toBe('clues');
    });
  });

  it('gives every player one turn to speak; only the speaker ends it, and a late tap skips nobody', () => {
    playGame(spyAmongUs, 4, (g) => {
      for (const i of seats(g)) peek(g, i);
      const spoke: string[] = [];
      const first = speakerOf(g);
      const bystander = (first + 2) % 4;
      said(g, bystander);
      expect(g.tv().speaker).toBe(g.players[first]!.id);
      const { turn } = g.pad(first);
      said(g, first);
      spoke.push(g.players[first]!.id);
      const second = g.tv().speaker!;
      // The first speaker's tap sent twice over a slow link.
      said(g, first, turn);
      expect(g.tv().speaker).toBe(second);
      // A speaker who never taps is moved on by the clock.
      g.advance(CLUE_MS);
      spoke.push(second);
      while (g.tv().phase === 'clues') {
        spoke.push(g.tv().speaker!);
        said(g, speakerOf(g));
      }
      expect(new Set(spoke).size).toBe(4);
      expect(g.tv().phase).toBe('vote');
    });
  });

  it('pays the crew who spotted a caught spy, and the spy for naming the word', () => {
    playGame(spyAmongUs, 4, (g) => {
      const spy = spyOf(g);
      const crew = crewOf(g);
      const word = wordOf(g);
      toVote(g);
      voteOut(g, spy);
      expect(g.tv().phase).toBe('guess');
      expect(g.tv().spy).toBe(g.players[spy]!.id);
      expect(g.tv().word).toBeNull();
      expect(g.pad(spy).options!.map(({ id }) => id)).toContain(word);
      expect(g.pad(spy).options).toHaveLength(4);
      for (const i of crew) expect(g.pad(i).options).toBeUndefined();
      send(g, crew[0]!, 'guess', word);
      expect(g.tv().phase).toBe('guess');
      send(g, spy, 'guess', word);
      expect(g.tv().phase).toBe('reveal');
      expect(g.tv().word).toBe(word);
      for (const p of g.tv().players) expect(p.gain).toBe(p.id === g.players[spy]!.id ? POINTS.stolen : POINTS.spotted);
    });
  });

  it('pays a caught spy nothing for a wrong guess or no guess', () => {
    playGame(spyAmongUs, 3, (g) => {
      const spy = spyOf(g);
      const word = wordOf(g);
      toVote(g);
      voteOut(g, spy);
      send(g, spy, 'guess', g.pad(spy).options!.find(({ id }) => id !== word)!.id);
      expect(gainOf(g, spy)).toBe(0);
    });
    playGame(spyAmongUs, 3, (g) => {
      const spy = spyOf(g);
      toVote(g);
      voteOut(g, spy);
      g.advance(GUESS_MS);
      expect(g.tv().phase).toBe('reveal');
      expect(gainOf(g, spy)).toBe(0);
    });
  });

  it('lets the spy escape on a tie or a wrong vote, and still pays whoever spotted them', () => {
    playGame(spyAmongUs, 4, (g) => {
      const spy = spyOf(g);
      const [a, b, c] = crewOf(g) as [number, number, number];
      toVote(g);
      vote(g, a, spy);
      vote(g, b, c);
      vote(g, spy, c);
      // Nobody votes for themselves, and a vote is final.
      vote(g, c, c);
      expect(g.tv().phase).toBe('vote');
      vote(g, a, b);
      g.advance(VOTE_MS);
      expect(g.tv().phase).toBe('reveal');
      expect(g.tv().caught).toBe(false);
      expect(gainOf(g, spy)).toBe(POINTS.escaped);
      expect(gainOf(g, a)).toBe(POINTS.spotted);
      expect(gainOf(g, b)).toBe(0);
    });
  });

  it('plays three rounds with a new spy each time, then ends with the scores', () => {
    const g = playGame(spyAmongUs, 3, (g) => {
      let last = -1;
      const topics = new Set<string>();
      for (let round = 1; round <= ROUNDS; round++) {
        expect(g.tv().round).toBe(round);
        const spy = spyOf(g);
        expect(spy).not.toBe(last);
        last = spy;
        topics.add(g.tv().topic);
        toVote(g);
        g.advance(VOTE_MS);
        g.advance(REVEAL_MS);
      }
      expect(topics.size).toBe(ROUNDS);
    });
    expect(g.scores).not.toBeNull();
    expect(Object.values(g.scores!).reduce((a, b) => a + b, 0)).toBe(ROUNDS * POINTS.escaped);
  });

  it('deals the round again when the spy leaves, and ends when too few are left', () => {
    const g = playGame(spyAmongUs, 4, (g) => {
      const spy = spyOf(g);
      toVote(g);
      g.leave(spy);
      expect(g.tv().phase).toBe('deal');
      expect(g.tv().round).toBe(1);
      expect(g.tv().players).toHaveLength(3);
      expect(g.tv().players.filter((p) => p.seen)).toHaveLength(0);
      expect(g.scores).toBeNull();
      g.leave(g.players.findIndex((p) => p.id === g.tv().players[0]!.id));
    });
    expect(g.scores).not.toBeNull();
  });

  it('skips a speaker who leaves and hands back votes for a player who leaves', () => {
    playGame(spyAmongUs, 5, (g) => {
      for (const i of seats(g)) peek(g, i);
      const spy = spyOf(g);
      let speaker = speakerOf(g);
      if (speaker === spy) {
        said(g, speaker);
        speaker = speakerOf(g);
      }
      g.leave(speaker);
      expect(g.tv().phase).toBe('clues');
      expect(g.tv().speaker).not.toBe(g.players[speaker]!.id);
      while (g.tv().phase === 'clues') {
        said(g, speakerOf(g));
      }
      const left = seats(g).filter((i) => i !== speaker);
      const gone = left.find((i) => i !== spy)!;
      const voter = left.find((i) => i !== spy && i !== gone)!;
      vote(g, voter, gone);
      expect(g.pad(voter).chosen).toBe(g.players[gone]!.id);
      g.leave(gone);
      expect(g.pad(voter).chosen).toBeUndefined();
      expect(g.tv().phase).toBe('vote');
    });
  });
});

describe('a phone that is gone', () => {
  it('is not waited for to peek, to vote or to guess', () => {
    playGame(spyAmongUs, 4, (g: Game) => {
      const spy = spyOf(g);
      const crew = crewOf(g);
      const gone = crew[0]!;
      g.connection(gone, false);
      for (const i of seats(g)) if (i !== gone) peek(g, i);
      expect(g.tv().phase).toBe('deal');
      g.advance(AWAY_MS);
      expect(g.tv().phase).toBe('clues');
      while (g.tv().phase === 'clues') said(g, speakerOf(g));
      for (const i of seats(g)) if (i !== gone) vote(g, i, i === spy ? crew[1]! : spy);
      expect(g.tv()).toMatchObject({ phase: 'guess', caught: true });
      g.connection(spy, false);
      g.advance(AWAY_MS);
      expect(g.tv()).toMatchObject({ phase: 'reveal', guess: null });
      expect(gainOf(g, gone)).toBe(0);
    });
  });

  it('puts a speaker whose phone is gone behind those who are here, and hears them once they are back', () => {
    playGame(spyAmongUs, 3, (g: Game) => {
      for (const i of seats(g)) peek(g, i);
      const gone = speakerOf(g);
      g.connection(gone, false);
      g.advance(AWAY_MS);
      expect(g.tv().phase).toBe('clues');
      expect(speakerOf(g)).not.toBe(gone);
      expect(g.tv().players[gone]!.spoke).toBe(false);
      said(g, speakerOf(g));
      g.connection(gone, true);
      said(g, speakerOf(g));
      expect(speakerOf(g)).toBe(gone);
      said(g, gone);
      expect(g.tv().phase).toBe('vote');
    });
  });

  it('goes on to the vote when the only speakers left are gone', () => {
    playGame(spyAmongUs, 3, (g: Game) => {
      for (const i of seats(g)) peek(g, i);
      const gone = speakerOf(g);
      g.connection(gone, false);
      g.advance(AWAY_MS);
      said(g, speakerOf(g));
      said(g, speakerOf(g));
      expect(g.tv().phase).toBe('vote');
    });
  });
});
