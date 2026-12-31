import { useEffect, useLayoutEffect, useRef, type CSSProperties } from 'react';
import type { GameUi, Player } from '@tapup/engine/game-sdk';
import type { Action } from '@tapup/engine/avatar';
import { AvatarSprite } from '@tapup/engine/client/avatar';
import { useTicker } from '@tapup/engine/client/clock';
import { COUNT_IN, SETTLE_MS, TEAM, WORD, ahead, spellAt, type Team, type tugOfWar } from './logic';
import './tug-of-war.css';

type Round = ReturnType<typeof tugOfWar.tvView>;
/** What the TV shows of a round: `won` once no more pulls can change it. */
type TvView = Round & { phase: 'ready' | 'pull' | 'won'; winner: Team | null };

function phaseOf(view: Round, t: number): TvView['phase'] {
  if (Math.abs(view.rope) === 1 || t >= view.endsAt + SETTLE_MS) return 'won';
  return t < view.startsAt ? 'ready' : 'pull';
}

/** The beat last rung at `t` (negative through the count-in) and how far into it `t` is, from 0 to 1. */
function pulse(view: Round, t: number): { beat: number; into: number } {
  const spell = spellAt(view, t - view.startsAt);
  const beats = (t - view.startsAt - spell.at) / spell.beatMs;
  return { beat: spell.beat + Math.floor(beats), into: beats - Math.floor(beats) };
}

/** How long before a new beat the TV warns of it, and how long after it says so. */
const WARN_MS = 1_440;
const TOLD_MS = 900;

/** Which way the beat is about to change at `t`, or just has. */
function turnOf({ spells = [], startsAt, endsAt }: Round, t: number): { way: 'faster' | 'slower'; now: boolean } | null {
  const at = spells.findIndex((spell) => spell.at > 0 && t >= startsAt + spell.at - WARN_MS && t < startsAt + spell.at + TOLD_MS);
  const [before, after] = [spells[at - 1], spells[at]];
  if (!before || !after || startsAt + after.at >= endsAt) return null;
  return { way: after.beatMs < before.beatMs ? 'faster' : 'slower', now: t >= startsAt + after.at };
}
const TURN = { faster: ['Speeding up…', 'Faster!'], slower: ['Slowing down…', 'Slower!'] } as const;

/** Runs `ring` once for every new beat while `on`. */
function useBeat(beat: number, on: boolean, ring: (beat: number) => void): void {
  const rung = useRef(beat);
  useEffect(() => {
    if (beat === rung.current) return;
    rung.current = beat;
    if (on) ring(beat);
  });
}

/** A drum for the TV: a short thump a beat, higher on the beat that opens the pulling. Silent where the browser holds audio back. */
function useDrum(): (accent: boolean) => void {
  const audio = useRef<AudioContext | null>(null);
  useEffect(() => () => void audio.current?.close(), []);
  return (accent) => {
    try {
      const ctx = (audio.current ??= new AudioContext());
      if (ctx.state !== 'running') return void ctx.resume();
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.frequency.setValueAtTime(accent ? 330 : 165, ctx.currentTime);
      osc.frequency.exponentialRampToValueAtTime(accent ? 165 : 70, ctx.currentTime + 0.12);
      gain.gain.setValueAtTime(0.5, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.16);
      osc.connect(gain).connect(ctx.destination);
      osc.start();
      osc.stop(ctx.currentTime + 0.18);
    } catch {
      // No audio on this screen: the bell and the lamps still show the beat.
    }
  };
}

/** A puller's name, never cut: one too wide for its tag is set smaller until it fits. */
function NameTag({ name }: { name: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const fit = () => {
      // Glyph widths round to whole pixels, so text does not shrink exactly with its size: measure again.
      let scale = 1;
      for (let pass = 0; pass < 3; pass++) {
        el.style.setProperty('--fit', String(scale));
        if (el.scrollWidth <= el.clientWidth) break;
        scale *= el.clientWidth / el.scrollWidth;
      }
    };
    // The tag's room follows its seat, which is sized by the TV; the name's width follows its font.
    const watcher = new ResizeObserver(fit);
    watcher.observe(el.parentElement!);
    document.fonts.addEventListener('loadingdone', fit);
    return () => {
      watcher.disconnect();
      document.fonts.removeEventListener('loadingdone', fit);
    };
  }, [name]);
  return (
    <span className="tug__name" data-testid="tug-name" ref={ref}>
      {name}
    </span>
  );
}

function Puller({ player, team, seat, view, beat }: { player: Player; team: Team; seat: number; view: TvView; beat: number }) {
  const last = view.last[player.id];
  const fresh = view.phase === 'pull' && !!last && beat - last.beat <= 1;
  const won = view.winner === team;
  const action: Action =
    view.phase === 'ready'
      ? 'ready'
      : view.phase === 'won'
        ? view.winner === null
          ? 'idle'
          : won
            ? 'win'
            : 'lose'
        : fresh && last.pull === 'slip'
          ? 'stun'
          : 'guard';
  const dunked = view.phase === 'won' && view.winner !== null && !won && seat === 0;
  return (
    <li
      className="tug__puller"
      style={{ '--player': player.color, '--seat': seat } as CSSProperties}
      data-testid="tug-puller"
      data-team={team}
      data-pull={fresh ? last.pull : undefined}
      data-dunked={dunked}
    >
      {/* Keyed by beat so each pull replays its heave. */}
      <span className="tug__body" key={fresh ? `heave${last.beat}` : 'still'}>
        <AvatarSprite className="tug__avatar" avatar={player.avatar} action={action} play label={player.name} />
      </span>
      {fresh && (
        <span className="tug__react" key={last.beat}>
          <i className={`tug__fx tug__fx--${last.pull === 'slip' ? 'stun' : last.pull === 'perfect' ? 'spark' : 'dust'}`} />
          <b className="tug__word">{WORD[last.pull]}</b>
        </span>
      )}
      {dunked && <i className="tug__fx tug__fx--splash" />}
      <NameTag name={player.name} />
    </li>
  );
}

export const tugOfWarUi: GameUi<never, Round> = {
  Tv({ view: round, players, now }) {
    useTicker(33);
    const t = now();
    const phase = phaseOf(round, t);
    const winner = phase === 'won' ? ahead(round.rope) : null;
    const wins = round.wins.map((n, team) => (winner === team ? n + 1 : n));
    const view: TvView = { ...round, phase, winner, wins };
    const { beat, into } = pulse(view, t);
    const drum = useDrum();
    // The higher note opens the pulling, and every new beat.
    useBeat(beat, view.phase !== 'won', (b) => drum(b === 0 || !!view.spells?.some((spell) => spell.beat === b)));
    const turn = view.phase === 'pull' ? turnOf(view, t) : null;
    const sides = ([0, 1] as const).map((team) => players.filter((p) => view.teams[p.id] === team));
    const headline =
      view.phase === 'ready'
        ? beat < -1
          ? `Round ${view.round}: feel the beat…`
          : 'Ready…'
        : view.phase === 'pull'
          ? turn
            ? TURN[turn.way][turn.now ? 1 : 0]
            : 'Tap on the beat!'
          : view.winner === null
            ? 'Dead level!'
            : `Team ${TEAM[view.winner]} takes round ${view.round}!`;
    return (
      <div
        className={`tug tug--${view.look}`}
        data-phase={view.phase}
        data-turn={turn ? `${turn.way}${turn.now ? '-now' : ''}` : undefined}
        data-testid="tug"
        data-rope={view.rope.toFixed(3)}
      >
        <header className="tug__top">
          {([0, 1] as const).map((team) => (
            <p className="tug__team" data-team={team} data-testid="tug-wins" data-wins={view.wins[team]} key={team}>
              <span className="tug__teamname">Team {TEAM[team]}</span>
              <span className="tug__pips">
                {[0, 1].map((n) => (
                  <i className="tug__pip" data-on={n < view.wins[team]!} key={n} />
                ))}
              </span>
            </p>
          ))}
          <div className="tug__beat" style={{ '--into': into } as CSSProperties} data-testid="tug-beat" data-beat={beat}>
            <i className="tug__ring" />
            <i className="tug__bell" key={beat} />
            {view.phase === 'ready' && beat < 0 && <b className="tug__count">{-beat}</b>}
          </div>
        </header>
        <p className="tug__headline" data-testid="tug-headline" key={turn?.now ? 'turn' : 'line'}>
          {headline}
        </p>
        {view.phase === 'pull' && (
          <p className="tug__clock">{Math.max(0, Math.ceil((view.endsAt - t) / 1000))}</p>
        )}
        <div className="tug__scene">
          {view.look === 'volcano' && turn?.now && <i className="tug__glow" />}
          <i className="tug__prop tug__prop--oak" />
          <i className="tug__prop tug__prop--bush" />
          <i className="tug__prop tug__prop--lamp tug__prop--lampl" key={`l${beat}`} />
          <i className="tug__prop tug__prop--lamp tug__prop--lampr" key={`r${beat}`} />
          <i className="tug__prop tug__prop--flower" />
          <div className="tug__ground" />
          <i className="tug__prop tug__prop--pennant tug__prop--pennantl" />
          <i className="tug__prop tug__prop--pennant tug__prop--pennantr" />
          <div
            className="tug__line"
            style={{ '--rope': view.rope, '--n': Math.max(1, ...sides.map((side) => side.length)) } as CSSProperties}
          >
            <i className="tug__rope" />
            <i className="tug__knot" />
            {sides.map((side, team) => (
              <ul className="tug__side" data-team={team} key={team}>
                {side.map((p, i) => (
                  <Puller player={p} team={team as Team} seat={i} view={view} beat={beat} key={p.id} />
                ))}
              </ul>
            ))}
          </div>
          {view.phase === 'won' && view.winner !== null && (
            <>
              <i className="tug__fx tug__fx--confetti tug__burst" data-team={view.winner} />
              <i className="tug__trophy" data-team={view.winner} />
            </>
          )}
        </div>
      </div>
    );
  },
};
