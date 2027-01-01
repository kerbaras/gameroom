import type { Player } from '@tapup/engine/game-sdk';
import type { Avatar } from '@tapup/engine/avatar';
import { game, pick } from '@tapup/engine';
import { PROMPTS } from './prompts';

export const ROUNDS = 6;
/** A round closes after this long even if someone has not voted, so a pocketed phone never stalls the room. */
export const VOTE_MS = 30_000;
/** How long the result of a round stays on the TV. */
export const REVEAL_MS = 8_000;
/** A hot seat takes at least this many votes: when nobody agrees there is no seat and no points. */
export const MIN_SEAT_VOTES = 2;
const MIN_PLAYERS = 3;

interface Candidate {
  id: string;
  name: string;
  color: string;
  avatar: Avatar;
}

interface Table {
  /** The players on the stage, in seat order: those still in the game, and until the reveal is over those in `left`. */
  players: Candidate[];
  /** Ids of the players who left during this reveal. They stay on the stage, with their votes and points, until it is over. */
  left: string[];
  /** Indexes into PROMPTS, one per round. */
  deck: number[];
  /** From 1. */
  round: number;
  /** Voter id to the id of the player they picked. Secret until the reveal. */
  votes: Record<string, string>;
  /** Who the room put in the hot seat this round: more than one on a tie, none on a split. Set at the reveal and kept even if they leave before the next round. */
  seat: Candidate[];
  /** Points: one for each round a player voted for someone who ended in the hot seat. */
  scores: Record<string, number>;
}

function tally({ players, votes }: Table): Record<string, number> {
  const counts = Object.fromEntries(players.map((p) => [p.id, 0]));
  for (const choice of Object.values(votes)) if (choice in counts) counts[choice]! += 1;
  return counts;
}

const isSeated = (table: Table, id: string): boolean => table.seat.some((p) => p.id === id);

export const hotSeatPolls = game({
  id: 'hot-seat-polls',
  name: 'Hot Seat Polls',
  blurb: 'Who in the room is most likely to…? Vote in secret, score when the room agrees with you.',
  players: [MIN_PLAYERS, 8],
})
  .table({
    deal(players: Player[], rng): Table {
      const deck = PROMPTS.map((_, i) => i);
      for (let i = deck.length - 1; i > 0; i--) {
        const j = Math.floor(rng() * (i + 1));
        [deck[i], deck[j]] = [deck[j]!, deck[i]!];
      }
      return {
        players: players.map(({ id, name, color, avatar }) => ({ id, name, color, avatar })),
        left: [],
        deck: deck.slice(0, ROUNDS),
        round: 0,
        votes: {},
        seat: [],
        scores: Object.fromEntries(players.map((p) => [p.id, 0])),
      };
    },
    score: ({ scores }, playerId) => scores[playerId]!,
    // The game is a poll: with two players left there is no room to agree or disagree with.
    fewest: MIN_PLAYERS,
    leave(table, playerId, phase) {
      if (phase === 'reveal') {
        table.left.push(playerId);
        return;
      }
      table.players = table.players.filter((p) => p.id !== playerId);
      delete table.scores[playerId];
      // Votes for the player who left are handed back, so those voters can pick again.
      delete table.votes[playerId];
      for (const [voter, choice] of Object.entries(table.votes)) if (choice === playerId) delete table.votes[voter];
    },
  })
  .phases({
    vote: {
      ms: VOTE_MS,
      controls: ['vote'],
      acts: ({ votes }, players, away) => players.filter((id) => !(id in votes) && !away.includes(id)),
      start(table) {
        table.players = table.players.filter((p) => !table.left.includes(p.id));
        for (const id of table.left) delete table.scores[id];
        table.left = [];
        table.round += 1;
        table.votes = {};
        table.seat = [];
      },
      end(table, ctx) {
        const counts = tally(table);
        const most = Math.max(...Object.values(counts));
        table.seat = most < MIN_SEAT_VOTES ? [] : table.players.filter((p) => counts[p.id] === most);
        for (const [voter, choice] of Object.entries(table.votes)) if (isSeated(table, choice)) table.scores[voter]! += 1;
        ctx.fx('all', 'reveal', { seat: table.seat.map((p) => p.id) });
      },
      next: () => 'reveal',
    },
    reveal: { ms: REVEAL_MS, next: ({ round, deck }) => (round < deck.length ? 'vote' : 'results') },
  })
  .control('vote', pick('Swipe up to vote'), ({ votes }, playerId, choice) => {
    votes[playerId] = choice;
  })
  .build({
    tv: (table, { phase, deadline }) => ({
      round: table.round,
      rounds: table.deck.length,
      prompt: PROMPTS[table.deck[table.round - 1]!]!,
      phase,
      deadline,
      /** Who stands on the stage, in seat order. */
      stage: table.players,
      /** Who has voted, never for whom. */
      voted: table.players.filter((p) => p.id in table.votes).map((p) => p.id),
      /** Votes received by player id; null until the reveal. */
      tally: phase === 'reveal' ? tally(table) : null,
      seat: table.seat,
      scores: table.scores,
    }),
    phone(table, playerId, { phase }) {
      const chosen = table.votes[playerId];
      if (phase === 'reveal') {
        const scored = chosen !== undefined && isSeated(table, chosen);
        return { big: scored ? '+1' : '0', note: scored ? 'The room agrees' : chosen === undefined ? 'You did not vote' : 'No point' };
      }
      // Everyone starts on the player after themselves, so the room does not all start on one name.
      const me = table.players.findIndex((p) => p.id === playerId);
      const options = [...table.players.slice(me + 1), ...table.players.slice(0, me + 1)].map(({ id, name, avatar }) => ({
        id,
        label: id === playerId ? 'Me' : name,
        avatar,
      }));
      return { options, chosen };
    },
  });
