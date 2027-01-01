import { game, pick, write, type PickOption } from '@tapup/engine';

/** Every phase has a deadline, so a pocketed phone never stalls the room. */
export const CLUE_MS = 90_000;
export const PICK_MS = 60_000;
export const VOTE_MS = 60_000;
export const REVEAL_MS = 14_000;
/** How long the TV says why a round was dropped. */
export const SKIP_MS = 4_000;

export const MAX_CLUE = 40;
export const MIN_PLAYERS = 3;
/** A card is a seed its picture is drawn from (`art.tsx`), so the deck never runs out. */
export const CARD_SPACE = 1_000_000_000;

/** With three players the lineup would be too short to hide in, so each guesser plays two cards. */
export const cardsEach = (players: number): number => (players === 3 ? 2 : 1);
export const handSize = (players: number): number => (players === 3 ? 7 : 6);
/** Small groups go around the table twice. */
export const turnsEach = (players: number): number => (players <= 4 ? 2 : 1);

export const STORY_POINTS = 3;
/** What the guessers get when the clue was too easy or too hard. */
export const CONSOLATION_POINTS = 2;
/** One point per vote a decoy collects, up to this many. */
export const MAX_DECOY_POINTS = 3;

interface Table {
  /** Player ids still in the game, in seat order. */
  order: string[];
  names: Record<string, string>;
  scores: Record<string, number>;
  hands: Record<string, number[]>;
  dealt: Set<number>;
  /** Storytellers still to come. */
  queue: string[];
  round: number;
  teller: string;
  /** The clue as last sent, and as it stands in the field. Both empty when the storyteller says it out loud. */
  said: string;
  typing: string;
  storyCard: number | null;
  /** Cards each guesser plays this round. */
  need: number;
  /** What each player has put down, the storyteller included. */
  plays: Record<string, number[]>;
  /** Shuffled once every guesser has played. */
  lineup: Array<{ card: number; owner: string }>;
  /** Guesser id to the card they voted for. */
  votes: Record<string, number>;
  /** Points won in the round being revealed. */
  gained: Record<string, number>;
  /** How many guessers found the story card out of how many, once the round is scored. */
  found: { count: number; of: number } | null;
  skipped: 'timeout' | 'left' | null;
  /** The storyteller's phone went before they told a story: their turn waits behind the next storyteller who is here. */
  putOff?: boolean;
}

const guessers = (t: Table): string[] => t.order.filter((id) => id !== t.teller);
const tellerIsHere = (t: Table): boolean => t.order.includes(t.teller);
const playsOf = (t: Table, id: string): number[] => t.plays[id] ?? [];
const clueOf = (t: Table): string => t.typing || t.said;
const pickers = (t: Table): string[] => guessers(t).filter((id) => playsOf(t, id).length < t.need);
const voters = (t: Table): string[] => guessers(t).filter((id) => !(id in t.votes));
const here = (ids: string[], away: string[]): string[] => ids.filter((id) => !away.includes(id));
/** Whether the storyteller's turn is put off: their phone is `away` and another storyteller still to come is here. */
const putOff = (t: Table, away: string[]): boolean => away.includes(t.teller) && here(t.queue, away).length > 0;

function shuffle<T>(items: T[], rng: () => number): void {
  for (let i = items.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [items[i], items[j]] = [items[j]!, items[i]!];
  }
}

function drawCard(t: Table, rng: () => number): number {
  for (;;) {
    const card = Math.floor(rng() * CARD_SPACE);
    if (t.dealt.has(card)) continue;
    t.dealt.add(card);
    return card;
  }
}

function play(t: Table, id: string, card: number): void {
  const hand = t.hands[id]!;
  hand.splice(hand.indexOf(card), 1);
  (t.plays[id] ??= []).push(card);
}

function score(t: Table): void {
  const players = guessers(t);
  const correct = players.filter((id) => t.votes[id] === t.storyCard);
  const gained: Record<string, number> = Object.fromEntries(t.order.map((id) => [id, 0]));
  if (correct.length === 0 || correct.length === players.length) {
    // Only for a guess: a phone left in a pocket earns nothing.
    for (const id of players) if (id in t.votes) gained[id]! += CONSOLATION_POINTS;
  } else {
    for (const id of [t.teller, ...correct]) gained[id]! += STORY_POINTS;
  }
  for (const owner of players) {
    const fooled = players.filter((id) => playsOf(t, owner).includes(t.votes[id]!)).length;
    gained[owner]! += Math.min(fooled, MAX_DECOY_POINTS);
  }
  for (const id of t.order) t.scores[id]! += gained[id]!;
  t.gained = gained;
  t.found = { count: correct.length, of: players.length };
}

const handOf = (t: Table, id: string): PickOption[] => {
  const hand = t.hands[id]!;
  return hand.map((card, i) => ({ id: String(card), label: `${i + 1} of ${hand.length}` }));
};
/** The one card a player has put down, kept on show. */
const laid = (card: number, label: string) => ({ options: [{ id: String(card), label }], chosen: String(card) });

export const daydream = game({
  id: 'daydream',
  name: 'Daydream',
  blurb: 'Give a clue for one of your dream cards. Everyone else bluffs with theirs, then votes.',
  players: [MIN_PLAYERS, 8],
})
  .table<Table>({
    fewest: MIN_PLAYERS,
    deal(players) {
      const order = players.map((p) => p.id);
      return {
        order,
        names: Object.fromEntries(players.map((p) => [p.id, p.name])),
        scores: Object.fromEntries(order.map((id) => [id, 0])),
        hands: Object.fromEntries(order.map((id) => [id, []])),
        dealt: new Set(),
        queue: Array.from({ length: turnsEach(order.length) }, () => order).flat(),
        round: 0,
        teller: '',
        said: '',
        typing: '',
        storyCard: null,
        need: 1,
        plays: {},
        lineup: [],
        votes: {},
        gained: {},
        found: null,
        skipped: null,
      };
    },
    score: (t, id) => t.scores[id]!,
    leave(t, playerId, phase) {
      t.order = t.order.filter((id) => id !== playerId);
      t.queue = t.queue.filter((id) => id !== playerId);
      for (const record of [t.scores, t.names, t.hands, t.gained]) delete record[playerId];
      // Cards already in the lineup stay: someone may have voted for them.
      if (phase === 'pick') delete t.plays[playerId];
      if (phase !== 'reveal') delete t.votes[playerId];
    },
  })
  .phases({
    clue: {
      ms: CLUE_MS,
      controls: ['clue', 'story'],
      start(t, { rng, away }) {
        // A storyteller whose phone is gone keeps their place in the queue for when they are back.
        const next = t.queue.findIndex((id) => !away.includes(id));
        const [teller] = t.queue.splice(Math.max(next, 0), 1) as [string];
        Object.assign(t, {
          round: t.round + 1, teller, said: '', typing: '', storyCard: null,
          plays: {}, lineup: [], votes: {}, gained: {}, found: null, skipped: null, putOff: false,
        } satisfies Partial<Table>);
        for (const id of t.order) {
          const hand = t.hands[id]!;
          while (hand.length < handSize(t.order.length)) hand.push(drawCard(t, rng));
        }
      },
      acts: (t, _, away) => (tellerIsHere(t) && t.storyCard === null && !putOff(t, away) ? [t.teller] : []),
      end(t, { away }) {
        // Gone before a story was told: the turn goes back to the front of the queue, and is not counted yet.
        if (!tellerIsHere(t) || t.storyCard !== null || !putOff(t, away)) return;
        t.queue.unshift(t.teller);
        t.round--;
        t.putOff = true;
      },
      next: (t) => (tellerIsHere(t) && t.storyCard !== null ? 'pick' : t.putOff ? 'clue' : 'skip'),
    },
    pick: {
      ms: PICK_MS,
      controls: ['card'],
      start: (t) => void (t.need = cardsEach(t.order.length)),
      acts: (t, _, away) => (tellerIsHere(t) ? here(pickers(t), away) : []),
      end(t, { rng }) {
        if (!tellerIsHere(t)) return;
        // Whoever did not pick gets cards played for them, so the lineup keeps its size.
        for (const id of pickers(t)) {
          shuffle(t.hands[id]!, rng);
          while (playsOf(t, id).length < t.need) play(t, id, t.hands[id]![0]!);
        }
        t.lineup = Object.entries(t.plays).flatMap(([owner, cards]) => cards.map((card) => ({ card, owner })));
        shuffle(t.lineup, rng);
      },
      next: (t) => (tellerIsHere(t) ? 'vote' : 'skip'),
    },
    vote: {
      ms: VOTE_MS,
      controls: ['vote'],
      acts: (t, _, away) => (tellerIsHere(t) ? here(voters(t), away) : []),
      end: (t) => tellerIsHere(t) && score(t),
      next: (t) => (tellerIsHere(t) ? 'reveal' : 'skip'),
    },
    reveal: { ms: REVEAL_MS, next: ({ queue }) => (queue.length ? 'clue' : 'results') },
    skip: {
      ms: SKIP_MS,
      start: (t) => void (t.skipped = tellerIsHere(t) ? 'timeout' : 'left'),
      next: ({ queue }) => (queue.length ? 'clue' : 'results'),
    },
  })
  .control('clue', write('Type a clue or say it', { max: MAX_CLUE, share: true }), (t, _, { text, done }) => {
    const clue = text.replace(/\s+/g, ' ').trim();
    t.typing = done ? '' : clue;
    if (done) t.said = clue;
  })
  .control('story', pick('Swipe up to tell it', { pictures: true }), (t, playerId, card) => {
    play(t, playerId, Number(card));
    t.storyCard = Number(card);
  })
  .control('card', pick('Swipe up to play it', { pictures: true }), (t, playerId, card) => play(t, playerId, Number(card)))
  .control('vote', pick('Swipe up to vote', { pictures: true }), (t, playerId, card) => {
    t.votes[playerId] = Number(card);
  })
  .build({
    tv(t, { phase, deadline }) {
      const shown = phase === 'reveal';
      const players = guessers(t);
      return {
        round: t.round,
        rounds: t.round + t.queue.length,
        phase,
        deadline,
        teller: t.teller,
        /** Null until the storyteller has given it; empty when it is said out loud. */
        clue: phase === 'clue' || phase === 'skip' ? null : clueOf(t),
        need: t.need,
        /** Who the room is waiting for. */
        waiting: phase === 'clue' ? [t.teller] : phase === 'pick' ? pickers(t) : phase === 'vote' ? voters(t) : [],
        /** Cards lying face down while the guessers pick. */
        down: phase === 'pick' ? Object.values(t.plays).flat().length : 0,
        /** Owners and voters stay hidden until the reveal. */
        lineup: t.lineup.map(({ card, owner }) => ({
          card,
          owner: shown ? owner : null,
          voters: shown ? players.filter((id) => t.votes[id] === card) : [],
        })),
        storyCard: shown ? t.storyCard : null,
        /** How many of the guessers found the story card, as counted when the round was scored. */
        found: shown ? t.found : null,
        skipped: t.skipped,
        scores: t.scores,
        gained: t.gained,
        names: t.names,
      };
    },
    phone(t, playerId, { phase }) {
      const telling = playerId === t.teller;
      const teller = t.names[t.teller] ?? 'The storyteller';
      if (phase === 'clue') {
        if (!telling) return { use: ['story'], note: `${teller} is dreaming up a clue. Look through your cards`, options: handOf(t, playerId) };
        return {
          note: t.said ? `“${t.said}” it is. Now swipe up its card` : 'Give a clue for one of your cards',
          buzz: true,
          options: handOf(t, playerId),
        };
      }
      if (phase === 'skip' || phase === 'reveal') return { note: 'Watch the TV' };
      const clue = clueOf(t) ? `“${clueOf(t)}”` : `Listen to ${teller}`;
      if (telling) return { note: phase === 'pick' ? `${clue}. The others are picking` : 'They are voting. Keep a straight face', ...laid(t.storyCard!, 'Your card') };
      if (phase === 'pick') {
        const mine = playsOf(t, playerId);
        if (mine.length === t.need) return { note: clue, ...laid(mine[0]!, 'Played') };
        const more = t.need === 1 ? 'Bluff with the card that fits' : `Bluff with ${t.need} cards that fit (${mine.length} of ${t.need})`;
        return { note: `${clue}. ${more}`, options: handOf(t, playerId) };
      }
      const vote = t.votes[playerId];
      return {
        note: vote === undefined ? `${clue}. Which card is ${teller}’s?` : 'Voted! Watch the TV',
        // The numbers are the ones on the TV. Nobody can vote for a card of their own.
        options: t.lineup.flatMap(({ card, owner }, i) => (owner === playerId ? [] : [{ id: String(card), label: `Number ${i + 1}` }])),
        chosen: vote === undefined ? undefined : String(vote),
      };
    },
  });
