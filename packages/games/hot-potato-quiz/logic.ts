import { game, swipe, tap, type World } from '@tapup/engine';
import { QUESTIONS } from './questions';

export const ROUNDS = 12;
const READY_MS = 4_000;
/** The question is on the TV alone for this long, so everyone reads it before the first choice is shouted. */
export const READ_MS = 2_800;
/** A choice stays up at least this long before the next one, or the throw: time to shout it. */
export const SHOUT_MS = 800;
/** How far in the past a phone may say it acted, and how long the game waits for what is still on its way. */
export const LAG_MS = 450;
export const REVEAL_MS = 5_000;
const DONE_MS = 3_500;
/** A potato burns this long in all, only while somebody is shouting. */
const FUSE_MIN_MS = 16_000;
const FUSE_MAX_MS = 34_000;
/** Whoever catches a nearly spent potato still has this long, enough for a quick shouter to get rid of it. */
export const FUSE_LEFT_MIN_MS = 8_000;
export const BOOM_POINTS = 2;
/** Phones may date an input this far back, so one meant for the choice before never counts for the next, however slow the link. */
const STALE_MS = 5_000;
const STEP_MS = 10;

/** The three choices sit on three swipes. This is also the order they are shouted in. */
export const DIRS = ['left', 'up', 'right'] as const;
export type Dir = (typeof DIRS)[number];
export const NTH: Record<Dir, string> = { left: '1st', up: '2nd', right: '3rd' };
/** How hot the potato looks: 0 warm, 1 steaming, 2 about to blow. */
export type Heat = 0 | 1 | 2;
type Phase = 'ready' | 'read' | 'shout' | 'toss' | 'swell' | 'reveal' | 'done';

interface Answer {
  dir: Dir;
  at: number;
  /** The answer this one changed, which counts again if the change turns out to be too late. */
  was?: Answer;
}

interface Body {
  name: string;
  score: number;
  /** Has the potato, or gets it next once a question is over. */
  has: boolean;
  /** How often they have held the potato, so it goes around. */
  holds: number;
  /** Their phone is away: they are not waited for, and get the potato only if nobody else can. */
  away: boolean;
  /** Secret until the reveal. */
  answer?: Answer;
}

interface Result {
  /** How the question ended: the holder threw it, it blew up, or the holder left or lost their connection. */
  how: 'thrown' | 'boom' | 'lost';
  holder: string;
  holderName: string;
  /** Points won or lost on this question. */
  gains: Record<string, number>;
}

/** The question and the potato. Times are in ms since the first question was asked. */
interface Quiz {
  /** Who starts with the potato, by their place in the row. */
  first: number;
  phase: Phase;
  /** When the current phase ends, for the phases that end by themselves. */
  until: number;
  asked: number;
  /** Questions still to ask, as indexes into `QUESTIONS`; the next one is last. */
  deck: number[];
  question: string;
  /** Secret: on the holder's phone while they shout, on the TV once it is over. */
  choices: string[];
  /** Secret until the reveal. */
  right: Dir;
  /** How many choices the holder has been shown. A choice can be answered from then on. */
  shown: number;
  shownAt: number;
  /** When this question's first choice came out: no answer to it can be older. */
  openAt: number;
  /** The holder acted before `SHOUT_MS` was over; done as soon as it is. */
  queued: boolean;
  /** When the holder let go or the fuse ran out: answers made later do not count. */
  closedAt: number;
  /** Secret: what is left to burn when the shouting starts, and out of how much; nothing until the next question lights a new potato. */
  fuseLeft: number;
  fuseTotal: number;
  /** When the fuse runs out, while it burns. */
  blowAt: number;
  heat: Heat;
  result: Result | null;
}

type Room = World<Quiz, Body>;

function shuffled<T>(items: readonly T[], rng: () => number): T[] {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [out[i], out[j]] = [out[j]!, out[i]!];
  }
  return out;
}

/** How hot a potato looks with this much of its fuse left. */
const heatOf = (left: number, total: number): Heat => (left <= total * 0.25 ? 2 : left <= total * 0.55 ? 1 : 0);
const holderOf = ({ bodies }: Room) => Object.keys(bodies).find((id) => bodies[id]!.has) ?? null;

function ask({ map, bodies }: Room, at: number, rng: () => number): void {
  const [question, right, ...wrong] = QUESTIONS[map.deck.pop()!]!;
  if (!map.fuseTotal) map.fuseLeft = map.fuseTotal = Math.round(FUSE_MIN_MS + rng() * (FUSE_MAX_MS - FUSE_MIN_MS));
  const choices = shuffled([right, ...wrong], rng);
  const fuseLeft = Math.max(map.fuseLeft, FUSE_LEFT_MIN_MS);
  Object.assign(map, {
    phase: 'read', until: at + READ_MS, asked: map.asked + 1, question, choices, right: DIRS[choices.indexOf(right)]!,
    shown: 0, queued: false, result: null, fuseLeft, heat: heatOf(fuseLeft, map.fuseTotal),
  });
  for (const body of Object.values(bodies)) {
    delete body.answer;
    if (body.has) body.holds++;
  }
}

function show(map: Quiz, at: number): void {
  Object.assign(map, { shown: map.shown + 1, shownAt: at, queued: false });
}

/** `last` and this answer in the order they were made: one swipe can overtake another on its way. */
function insert(last: Answer | undefined, dir: Dir, at: number): Answer {
  if (last && at < last.at) return { ...last, was: insert(last.was, dir, at) };
  return { dir, at, was: last };
}

/** When they settled on this answer: swiping the same way again changes nothing. */
const settledAt = ({ dir, at, was }: Answer): number => (was?.dir === dir ? settledAt(was) : at);

/** Thrown at `at`; the server knows at `now`. */
function toss({ map, bodies }: Room, at: number, now: number): void {
  // The throw may have been on its way while later answers came in.
  for (const body of Object.values(bodies)) while (body.answer && body.answer.at > at) body.answer = body.answer.was;
  // The potato hangs in the air while answers made before the throw are still on their way.
  Object.assign(map, { phase: 'toss', until: now + LAG_MS, queued: false, closedAt: at, fuseLeft: Math.max(0, map.blowAt - at) });
}

/** The holder is done with the choice that is up: on to the next one, or away with the potato. */
function act(world: Room, at: number, now: number): void {
  if (world.map.shown < DIRS.length) show(world.map, now);
  else toss(world, at, now);
}

/**
 * Who the potato lands on: somebody who got it wrong, else somebody who did not answer, else (all right) anyone.
 * Among those, whoever has held it least, then whoever answered last.
 */
export function catcher(others: Record<string, Pick<Body, 'holds' | 'away' | 'answer'>>, right: Dir): string {
  const seated = Object.entries(others);
  const here = seated.filter(([, { away }]) => !away);
  const able = here.length ? here : seated;
  const wrong = able.filter(([, { answer }]) => answer && answer.dir !== right);
  const silent = able.filter(([, { answer }]) => !answer);
  const pool = wrong.length ? wrong : silent.length ? silent : able;
  return [...pool].sort(([, a], [, b]) => a.holds - b.holds || (b.answer ? settledAt(b.answer) : 0) - (a.answer ? settledAt(a.answer) : 0))[0]![0];
}

const othersOf = ({ bodies }: Room, holder: string) => Object.fromEntries(Object.entries(bodies).filter(([id]) => id !== holder));

function give({ bodies }: Room, to: string): void {
  for (const [id, body] of Object.entries(bodies)) body.has = id === to;
}

function judge(world: Room, how: Result['how'], holder: string, holderName: string, at: number): void {
  const { map, bodies } = world;
  const others = othersOf(world, holder);
  const right = Object.keys(others).filter((id) => others[id]!.answer?.dir === map.right);
  const gains: Record<string, number> = Object.fromEntries(right.map((id) => [id, 1]));
  const heard = Object.values(others).filter(({ answer, away }) => answer || !away);
  // The holder is paid for being understood: that is why they shout clearly, and do not lie.
  if (how === 'thrown' && right.length > 0 && right.length * 2 >= heard.length) gains[holder] = 1;
  if (how === 'boom') {
    gains[holder] = -Math.min(BOOM_POINTS, bodies[holder]!.score);
    Object.assign(map, { fuseTotal: 0, heat: 0 });
  }
  for (const [id, gain] of Object.entries(gains)) bodies[id]!.score += gain;
  Object.assign(map, { phase: 'reveal', until: at + REVEAL_MS, queued: false, result: { how, holder, holderName, gains } });
  give(world, catcher(others, map.right));
}

/** The holder is gone, for good or for now: somebody else takes the potato. */
function replaceHolder(world: Room, holder: string, name: string, at: number): void {
  const { map, bodies } = world;
  if (map.phase === 'ready' || map.phase === 'read' || map.phase === 'reveal') {
    const others = othersOf(world, holder);
    const next = catcher(Object.fromEntries(Object.entries(others).map(([id, { holds, away }]) => [id, { holds, away }])), map.right);
    give(world, next);
    // `ask` counts the hold of whoever has it by then; the question on the TV has been counted already.
    if (map.phase === 'read') bodies[next]!.holds++;
    return;
  }
  // They had begun to shout: the question is over, and what was answered counts.
  if (map.phase !== 'toss') map.fuseLeft = Math.max(0, map.blowAt - at);
  judge(world, 'lost', holder, name, at);
}

/** Goes on to what comes after a phase that has ended by itself. */
function next(world: Room, rng: () => number): void {
  const { map, bodies } = world;
  const at = map.until;
  const holder = holderOf(world)!;
  switch (map.phase) {
    case 'ready':
    case 'reveal':
      if (map.deck.length) ask(world, at, rng);
      else map.phase = 'done';
      return;
    case 'read':
      show(map, at);
      Object.assign(map, { phase: 'shout', openAt: at, blowAt: at + map.fuseLeft, until: Infinity });
      return;
    case 'swell':
      return judge(world, 'boom', holder, bodies[holder]!.name, at);
    case 'toss':
      return judge(world, 'thrown', holder, bodies[holder]!.name, at);
  }
}

function burn(world: Room, now: number): void {
  const { map } = world;
  const free = map.shownAt + SHOUT_MS;
  if (map.queued && free <= now && free < map.blowAt) act(world, free, free);
  if (map.phase !== 'shout') return;
  map.heat = heatOf(map.blowAt - now, map.fuseTotal);
  // A throw still queued came too late: the last choice was not out long enough when the fuse ended.
  if (now >= map.blowAt) Object.assign(map, { phase: 'swell', until: map.blowAt + LAG_MS, queued: false, closedAt: map.blowAt });
}

/** Never further back than a slow link explains. */
const actedAt = ({ t, madeAt }: { t: number; madeAt: number }) => Math.max(madeAt, t - LAG_MS);

export const hotPotatoQuiz = game({
  id: 'hot-potato-quiz',
  name: 'Hot Potato Quiz',
  blurb: 'One phone has the answers. Shout them out, then throw the potato before it blows.',
  players: [2, 8],
})
  .world<Quiz, Body>({
    map: (rng, players) => ({
      first: Math.floor(rng() * players), phase: 'ready', until: 0, asked: 0, deck: shuffled([...QUESTIONS.keys()], rng).slice(0, ROUNDS),
      question: '', choices: [], right: 'left', shown: 0, shownAt: 0, openAt: 0, queued: false, closedAt: 0,
      fuseLeft: 0, fuseTotal: 0, blowAt: 0, heat: 0, result: null,
    }),
    spawn: (index, _count, { first }, _before, { name, connected }) => ({ name, score: 0, has: index === first, holds: 0, away: !connected }),
    leave(world, playerId, { t }) {
      const { map, bodies } = world;
      const { has, name } = bodies[playerId]!;
      delete bodies[playerId];
      if (map.phase === 'done') return;
      if (Object.keys(bodies).length < 2) map.phase = 'done';
      else if (has) replaceHolder(world, playerId, name, t);
    },
    away(body, world, { t }) {
      const { map, bodies } = world;
      body.away = true;
      const othersHere = Object.values(bodies).some(({ away }) => !away);
      // A potato already thrown lands as it would have.
      if (body.has && othersHere && map.phase !== 'toss' && map.phase !== 'done') replaceHolder(world, holderOf(world)!, body.name, t);
    },
    back(body) {
      body.away = false;
    },
    physics: {
      stepMs: STEP_MS,
      viewMs: 50,
      step(world, t, rng) {
        const { map } = world;
        const now = t + STEP_MS;
        if (map.phase === 'done') return;
        if (map.phase === 'shout') burn(world, now);
        else if (now >= map.until) next(world, rng);
      },
    },
  })
  .round({
    readyMs: READY_MS,
    // Longer than every question can take; the last one ends the game.
    playMs: ROUNDS * (READ_MS + FUSE_MAX_MS + LAG_MS + REVEAL_MS),
    outroMs: DONE_MS,
    lateMs: STALE_MS,
    score: ({ score }) => score,
    over: ({ map }) => map.phase === 'done',
  })
  .control('next', tap('Tap for the next answer'), (body, _tap, { map }, { t, madeAt }) => {
    if (!body.has || map.phase !== 'shout' || map.shown === DIRS.length || madeAt <= map.shownAt) return;
    if (t < map.shownAt + SHOUT_MS) map.queued = true;
    else show(map, t);
  })
  .control('throw', swipe('Swipe to throw', ['up']), (body, _dir, world, ctx) => {
    const { map } = world;
    if (!body.has || map.shown < DIRS.length || ctx.madeAt <= map.shownAt) return;
    const at = actedAt(ctx);
    const free = map.shownAt + SHOUT_MS;
    // The fuse is out. Only a throw made before that, by a holder who was free to throw, still goes.
    if (map.phase === 'swell' && at <= map.blowAt && free <= at) toss(world, at, ctx.t);
    else if (map.phase !== 'shout') return;
    else if (ctx.t < free) map.queued = true;
    else toss(world, Math.max(at, free), ctx.t); // An early swipe goes when it would have gone from the queue.
  })
  .control('answer', swipe('Swipe left for the 1st, up for the 2nd, right for the 3rd', DIRS), (body, dir, { map }, ctx) => {
    if (dir === 'down' || body.has || ctx.madeAt < map.openAt) return;
    const at = actedAt(ctx);
    const open = map.phase === 'shout' || ((map.phase === 'toss' || map.phase === 'swell') && at <= map.closedAt);
    // Nobody can pick a choice that has not been shouted yet.
    if (open && DIRS.indexOf(dir) < map.shown) body.answer = insert(body.answer, dir, at);
  })
  .seats({ shout: ['next'], throw: ['throw'], answer: ['answer'], watch: [] })
  .build({
    tv(world, _clock, scores) {
      const { map, bodies } = world;
      const seats = Object.keys(bodies);
      const { phase, asked, question, shown, heat, result, choices, right } = map;
      const answered = seats.filter((id) => bodies[id]!.answer);
      return {
        phase,
        round: asked,
        rounds: ROUNDS,
        seats,
        scores,
        question,
        holder: phase === 'done' ? null : holderOf(world),
        shown,
        /** Who has answered; what they answered stays secret until the reveal. */
        answered,
        heat,
        reveal: phase === 'reveal' && result ? { ...result, choices, answer: right, picks: Object.fromEntries(answered.map((id) => [id, bodies[id]!.answer!.dir])) } : null,
      };
    },
    phone(body, world) {
      const { map, bodies } = world;
      const { phase, shown } = map;
      const id = Object.keys(bodies).find((id) => bodies[id] === body)!;
      const { name } = bodies[holderOf(world) ?? ''] ?? { name: 'Someone' };
      const held = map.result?.holder === id ? map.result.how : null;
      const said = map.choices.slice(0, shown).map((choice, i) => `${NTH[DIRS[i]!]} ${choice}`.replaceAll(' ', '\u00a0')).join(' · ');
      const allIn = Object.values(othersOf(world, id)).every(({ answer, away }) => answer || away);
      const pick = body.answer && `${NTH[body.answer.dir]} it is`;
      const text = (): [big: string, note: string] => {
        if (phase === 'reveal') {
          const gain = map.result!.gains[id] ?? 0;
          const big =
            held === 'boom' ? 'Kaboom!'
            : held === 'lost' ? 'You’re back!'
            : held ? (gain > 0 ? 'Well shouted!' : 'Shout louder!')
            : !body.answer ? 'Too slow!'
            : body.answer.dir === map.right ? 'Right!'
            : 'Wrong!';
          return [big, `${gain > 0 ? `+${gain}. ` : gain ? `−${-gain}. ` : ''}${body.has ? 'The potato is yours next!' : `${name} has the potato next.`}`];
        }
        if (phase === 'shout') {
          if (!body.has) return pick ? [pick, 'Swipe again to change it'] : ['Listen!', `${name} is shouting`];
          return [map.choices[shown - 1]!, shown === 1 ? 'Shout it!' : shown === DIRS.length && allIn ? `Everyone is in! ${said}` : said];
        }
        if (phase === 'toss' || phase === 'swell') return [body.has ? (phase === 'toss' ? 'Thrown!' : 'Uh-oh!') : (pick ?? 'Too slow!'), 'Look at the TV'];
        return body.has ? ['Hot potato!', 'Get ready to shout the answers'] : ['Read the TV', `${name} is about to shout`];
      };
      const [big, note] = text();
      return {
        big,
        note,
        outcome: `${body.score} ${body.score === 1 ? 'point' : 'points'}`,
        outcomeNote: 'Look at the TV',
        seat: phase !== 'shout' ? 'watch' : !body.has ? 'answer' : shown < DIRS.length ? 'shout' : 'throw',
        // The potato has arrived, or it blew up in these hands.
        buzz: phase === 'reveal' || phase === 'read' || phase === 'ready' ? body.has || held === 'boom' : false,
      };
    },
  });
