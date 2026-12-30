import { describe, expect, it } from 'vitest';
import { playGame, type Played } from '@tapup/engine/testing';
import { CLUE_MS, DEAL_MS, GUESS_MS, POINTS, REVEAL_MS, ROUNDS, VOTE_MS, spyAmongUs } from './logic';
import { TOPICS } from './words';

type Game = Played<Parameters<typeof spyAmongUs.onInput>[3], ReturnType<typeof spyAmongUs.tvView>, ReturnType<typeof spyAmongUs.padView>>;

const seats = (g: Game) => g.players.map((_, i) => i);
const spyOf = (g: Game) => seats(g).find((i) => g.pad(i)?.role === 'spy')!;
const crewOf = (g: Game) => seats(g).filter((i) => g.pad(i)?.role === 'crew');
const wordOf = (g: Game) => g.pad(crewOf(g)[0]!).word!;

function toVote(g: Game) {
  for (const i of seats(g)) g.input(i, { act: 'seen' });
  while (g.tv().phase === 'clues') {
    const at = g.players.findIndex((p) => p.id === g.tv().speaker);
    g.input(at, { act: 'said', turn: g.pad(at).turn });
  }
}

/** Everyone votes for `suspect`; the suspect votes for someone else. */
function voteOut(g: Game, suspect: number) {
  const other = seats(g).find((i) => i !== suspect)!;
  for (const i of seats(g)) g.input(i, { act: 'vote', id: g.players[i === suspect ? other : suspect]!.id });
}

describe('spy among us', () => {
  it('deals one spy, the same word to everyone else, and keeps both off the TV', () => {
    playGame(spyAmongUs, 5, (g) => {
      const crew = crewOf(g);
      expect(crew).toHaveLength(4);
      const word = wordOf(g);
      expect(TOPICS.find((t) => t.name === g.tv().topic)!.words).toContain(word);
      for (const i of crew) expect(g.pad(i).word).toBe(word);
      expect(g.pad(spyOf(g)).word).toBeNull();
      expect(g.pad(spyOf(g)).topic).toBe(g.tv().topic);

      const hidden = () => {
        const tv = JSON.stringify(g.tv());
        expect(tv).not.toContain(word);
        expect(g.tv().spy).toBeNull();
        expect(g.tv().votes).toBeNull();
        expect(JSON.stringify(g.pad(spyOf(g)))).not.toContain(word);
        for (const i of crew) expect(g.pad(i).spy).toBeNull();
      };
      hidden();
      toVote(g);
      expect(g.tv().phase).toBe('vote');
      hidden();
      g.input(crew[0]!, { act: 'vote', id: g.players[crew[1]!]!.id });
      hidden();
    });
  });

  it('moves to the clues once everyone has looked, or when the deal times out', () => {
    playGame(spyAmongUs, 3, (g) => {
      g.input(0, { act: 'seen' });
      g.input(1, { act: 'seen' });
      expect(g.tv().phase).toBe('deal');
      expect(g.tv().players.map((p) => p.seen)).toEqual([true, true, false]);
      g.input(2, { act: 'seen' });
      expect(g.tv().phase).toBe('clues');
    });
    playGame(spyAmongUs, 3, (g) => {
      g.advance(DEAL_MS);
      expect(g.tv().phase).toBe('clues');
    });
  });

  it('gives every player one turn to speak; only the speaker ends it, and a late tap skips nobody', () => {
    playGame(spyAmongUs, 4, (g) => {
      for (const i of seats(g)) g.input(i, { act: 'seen' });
      const spoke: string[] = [];
      const first = g.players.findIndex((p) => p.id === g.tv().speaker);
      const bystander = (first + 2) % 4;
      g.input(bystander, { act: 'said', turn: 0 });
      expect(g.tv().speaker).toBe(g.players[first]!.id);
      g.input(first, { act: 'said', turn: 0 });
      spoke.push(g.players[first]!.id);
      const second = g.tv().speaker!;
      // The first speaker's tap sent twice over a slow link.
      g.input(first, { act: 'said', turn: 0 });
      expect(g.tv().speaker).toBe(second);
      // A speaker who never taps is moved on by the clock.
      g.advance(CLUE_MS);
      spoke.push(second);
      while (g.tv().phase === 'clues') {
        const at = g.players.findIndex((p) => p.id === g.tv().speaker);
        spoke.push(g.players[at]!.id);
        g.input(at, { act: 'said', turn: g.pad(at).turn });
      }
      expect(new Set(spoke).size).toBe(4);
      expect(g.tv().phase).toBe('vote');
    });
  });

  it('pays the crew who spotted a caught spy, and the spy for naming the word', () => {
    playGame(spyAmongUs, 4, (g) => {
      const spy = spyOf(g);
      const word = wordOf(g);
      toVote(g);
      voteOut(g, spy);
      expect(g.tv().phase).toBe('guess');
      expect(g.tv().spy).toBe(g.players[spy]!.id);
      expect(g.tv().word).toBeNull();
      expect(g.pad(spy).options).toContain(word);
      expect(g.pad(spy).options).toHaveLength(4);
      for (const i of crewOf(g)) expect(g.pad(i).options).toEqual([]);
      g.input(crewOf(g)[0]!, { act: 'guess', word });
      expect(g.tv().phase).toBe('guess');
      g.input(spy, { act: 'guess', word });
      expect(g.tv().phase).toBe('reveal');
      expect(g.tv().word).toBe(word);
      for (const p of g.tv().players) expect(p.gain).toBe(p.id === g.players[spy]!.id ? POINTS.stolen : POINTS.spotted);
    });
  });

  it('pays a caught spy nothing for a wrong guess or no guess', () => {
    playGame(spyAmongUs, 3, (g) => {
      const spy = spyOf(g);
      toVote(g);
      voteOut(g, spy);
      g.input(spy, { act: 'guess', word: g.pad(spy).options.find((w) => w !== wordOf(g))! });
      expect(g.pad(spy).gain).toBe(0);
    });
    playGame(spyAmongUs, 3, (g) => {
      const spy = spyOf(g);
      toVote(g);
      voteOut(g, spy);
      g.advance(GUESS_MS);
      expect(g.tv().phase).toBe('reveal');
      expect(g.pad(spy).gain).toBe(0);
    });
  });

  it('lets the spy escape on a tie or a wrong vote, and still pays whoever spotted them', () => {
    playGame(spyAmongUs, 4, (g) => {
      const spy = spyOf(g);
      const [a, b, c] = crewOf(g) as [number, number, number];
      toVote(g);
      g.input(a, { act: 'vote', id: g.players[spy]!.id });
      g.input(b, { act: 'vote', id: g.players[c]!.id });
      g.input(spy, { act: 'vote', id: g.players[c]!.id });
      // Nobody votes for themselves, and a vote is final.
      g.input(c, { act: 'vote', id: g.players[c]!.id });
      expect(g.tv().phase).toBe('vote');
      g.input(a, { act: 'vote', id: g.players[b]!.id });
      g.advance(VOTE_MS);
      expect(g.tv().phase).toBe('reveal');
      expect(g.tv().caught).toBe(false);
      expect(g.pad(spy).gain).toBe(POINTS.escaped);
      expect(g.pad(a).gain).toBe(POINTS.spotted);
      expect(g.pad(b).gain).toBe(0);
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
      for (const i of seats(g)) g.input(i, { act: 'seen' });
      const spy = spyOf(g);
      let speaker = g.players.findIndex((p) => p.id === g.tv().speaker);
      if (speaker === spy) {
        g.input(speaker, { act: 'said', turn: 0 });
        speaker = g.players.findIndex((p) => p.id === g.tv().speaker);
      }
      g.leave(speaker);
      expect(g.tv().phase).toBe('clues');
      expect(g.tv().speaker).not.toBe(g.players[speaker]!.id);
      while (g.tv().phase === 'clues') {
        const at = g.players.findIndex((p) => p.id === g.tv().speaker);
        g.input(at, { act: 'said', turn: g.pad(at).turn });
      }
      const left = seats(g).filter((i) => i !== speaker);
      const gone = left.find((i) => i !== spy)!;
      const voter = left.find((i) => i !== spy && i !== gone)!;
      g.input(voter, { act: 'vote', id: g.players[gone]!.id });
      expect(g.pad(voter).pick).toBe(g.players[gone]!.id);
      g.leave(gone);
      expect(g.pad(voter).pick).toBeNull();
      expect(g.tv().phase).toBe('vote');
    });
  });
});
