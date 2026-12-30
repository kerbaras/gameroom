import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from 'react';
import type { GameUi, Player } from '@tapup/engine/game-sdk';
import type { Action } from '@tapup/engine/avatar';
import { AvatarSprite } from '@tapup/engine/client/avatar';
import { useTicker } from '@tapup/engine/client/clock';
import { GestureSurface } from '@tapup/engine/client/gestures';
import { COUNT_IN, GOOD_MS, beatAt, judge, type Pull, type Team } from './logic';
import './tug-of-war.css';

type Phase = 'ready' | 'pull' | 'won';
interface Beat {
  phase: Phase;
  round: number;
  startsAt: number;
  beatMs: number;
  endsAt: number;
}
interface TvView extends Beat {
  rope: number;
  wins: [number, number];
  roundWinner: Team | null;
  teams: Record<string, Team>;
  last: Record<string, { beat: number; pull: Pull }>;
}
interface PadView extends Beat {
  team: Team;
  lead: number;
  won: boolean | null;
  last: { beat: number; pull: Pull } | null;
}
type Input = { beat: number; off: number };

const TEAM = ['Sun', 'Moon'] as const;
const WORD: Record<Pull, string> = { perfect: 'Perfect!', good: 'Good!', slip: 'Slip!' };
/** How long a pull's reaction stays on a screen. */
const REACT_MS = 450;

/** The beat last rung at `t` (negative through the count-in) and how far into it `t` is, from 0 to 1. */
function pulse(view: Beat, t: number): { beat: number; into: number } {
  const beats = (t - view.startsAt) / view.beatMs;
  return { beat: Math.floor(beats), into: beats - Math.floor(beats) };
}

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
  const fresh = view.phase === 'pull' && last !== undefined && beat - last.beat <= 1;
  const won = view.roundWinner === team;
  const action: Action =
    view.phase === 'ready'
      ? 'ready'
      : view.phase === 'won'
        ? view.roundWinner === null
          ? 'idle'
          : won
            ? 'win'
            : 'lose'
        : fresh && last.pull === 'slip'
          ? 'stun'
          : 'guard';
  const dunked = view.phase === 'won' && view.roundWinner !== null && !won && seat === 0;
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

export const tugOfWarUi: GameUi<Input, TvView, PadView> = {
  Tv({ view, players, now }) {
    useTicker(33);
    const t = now();
    const { beat, into } = pulse(view, t);
    const drum = useDrum();
    useBeat(beat, view.phase !== 'won', (b) => drum(b === 0));
    const sides = ([0, 1] as const).map((team) => players.filter((p) => view.teams[p.id] === team));
    const headline =
      view.phase === 'ready'
        ? beat < -1
          ? `Round ${view.round}: feel the beat…`
          : 'Ready…'
        : view.phase === 'pull'
          ? 'Tap on the beat!'
          : view.roundWinner === null
            ? 'Dead level!'
            : `Team ${TEAM[view.roundWinner]} takes round ${view.round}!`;
    return (
      <div className="tug" data-phase={view.phase} data-testid="tug" data-rope={view.rope.toFixed(3)}>
        <header className="tug__top">
          {([0, 1] as const).map((team) => (
            <p className="tug__team" data-team={team} data-testid="tug-wins" data-wins={view.wins[team]} key={team}>
              <span className="tug__teamname">Team {TEAM[team]}</span>
              <span className="tug__pips">
                {[0, 1].map((n) => (
                  <i className="tug__pip" data-on={n < view.wins[team]} key={n} />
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
        <p className="tug__headline" data-testid="tug-headline">
          {headline}
        </p>
        {view.phase === 'pull' && (
          <p className="tug__clock">{Math.max(0, Math.ceil((view.endsAt - t) / 1000))}</p>
        )}
        <div className="tug__scene">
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
          {view.phase === 'won' && view.roundWinner !== null && (
            <>
              <i className="tug__fx tug__fx--confetti tug__burst" data-team={view.roundWinner} />
              <i className="tug__trophy" data-team={view.roundWinner} />
            </>
          )}
        </div>
      </div>
    );
  },

  Pad({ view, send, now }) {
    useTicker(33);
    const t = now();
    const { beat, into } = pulse(view, t);
    // Open a touch before the opening beat, so a tap on it is not lost waiting for the server to say go.
    const pulling = view.phase !== 'won' && t >= view.startsAt - GOOD_MS && t < view.endsAt;
    // Judged here the moment the thumb lands, so a slow link never changes what the player feels.
    const [mine, setMine] = useState<{ round: number; beat: number; pull: Pull; at: number } | null>(null);
    // A tick in the hand on every beat: the phone can stay face up in the palm, eyes on the TV.
    useBeat(beat, view.phase !== 'won', () => navigator.vibrate?.(12));
    const tap = () => {
      const at = beatAt(now(), view.startsAt, view.beatMs);
      if (at.beat < 0) return;
      const again = mine?.round === view.round && mine.beat === at.beat;
      const pull = again ? 'slip' : judge(at.off);
      setMine({ round: view.round, beat: at.beat, pull, at: now() });
      send(at);
      navigator.vibrate?.(pull === 'slip' ? [30, 40, 30] : 25);
    };
    const shown = pulling && mine?.round === view.round && t - mine.at < REACT_MS ? mine.pull : undefined;
    const big =
      view.phase === 'ready'
        ? beat < 0
          ? String(-beat)
          : 'Pull!'
        : view.phase === 'won'
          ? view.won === null
            ? 'Level!'
            : view.won
              ? 'Round won!'
              : 'Splash!'
          : shown
            ? WORD[shown]
            : 'Tap!';
    return (
      <GestureSurface
        className={`tug-pad${shown ? ` tug-pad--${shown}` : ''}`}
        aria-label="Tap on the beat to pull"
        data-state={view.phase}
        data-testid="tug-pad"
        disabled={!pulling}
        onPress={tap}
        style={{ '--into': into } as CSSProperties}
      >
        <span className="tug-pad__team">Team {TEAM[view.team]}</span>
        <span className="tug-pad__drum">
          <i className="tug-pad__ring" />
          <i className="tug-pad__cue" />
        </span>
        <span className="tug-pad__big" data-testid="tug-pad-big">
          {big}
        </span>
        <span className="tug-pad__hint">
          {view.phase === 'won' ? 'Catch your breath…' : 'Tap anywhere, right on the beat. Off the beat you slip.'}
        </span>
        <span className="tug-pad__track" data-testid="tug-pad-lead" data-lead={view.lead.toFixed(3)}>
          <span className="tug-pad__fill" style={{ width: `${(view.lead + 1) * 50}%` }} />
        </span>
      </GestureSurface>
    );
  },
};
