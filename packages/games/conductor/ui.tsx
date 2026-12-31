import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import type { ControlInput, PhoneView } from '@tapup/engine';
import type { GameUi, SceneProps } from '@tapup/engine/game-sdk';
import type { Player } from '@tapup/shared/protocol';
import { AvatarSprite } from '@tapup/engine/client/avatar';
import { CueSprite, EffectSprite, PropSprite } from '@tapup/engine/client/sprites';
import { Pixels } from './art';
import { Band } from './audio';
import { MAX_SCORE, OK_MS, cueFor, gradeOf, type Grade, type Part, type TvView } from './logic';
import { INSTRUMENTS, INSTRUMENT_NAMES, buildChart, chordAt, sectionAt, type Chart, type Cue, type Instrument, type Section } from './song';
import './conductor.css';

/** How long a cue is on screen before it reaches the line. */
const LOOK_MS = 1_600;
/** A cue stays drawn this long past the line, so a late one is seen to slip by. */
const PAST_MS = 320;
/** On the dark stage a cue starts to fade this long before its beat, and is gone at half the lane. */
const FADE_FROM_MS = LOOK_MS * 0.65;
const FADE_TO_MS = LOOK_MS * 0.5;
/** How far ahead of the clock the TV hands notes to the audio clock. */
const SCHEDULE_MS = 250;
/** A player the TV has not heard from for this long after a cue is taken to have missed it. */
const QUIET_MS = 900;
const CALLS: Record<Grade, string> = { p: 'Perfect!', g: 'Good!', o: 'OK', m: 'Miss' };

/** Milliseconds into the song, refreshed every frame; negative during the count-in. */
function useSongTime(startsAt: number, now: () => number): number {
  const [t, setT] = useState(() => now() - startsAt);
  useEffect(() => {
    let id = requestAnimationFrame(function frame() {
      setT(now() - startsAt);
      id = requestAnimationFrame(frame);
    });
    return () => cancelAnimationFrame(id);
  }, [startsAt, now]);
  return t;
}

/** What the count-in shows: 4, 3, 2, 1 on the bar before the first beat, nothing before that. */
const countIn = (chart: Chart, t: number): number => {
  const beats = Math.ceil(-t / chart.beatMs);
  return t < 0 && beats <= 4 ? beats : 0;
};

const lastJudged = (grades: string): number => {
  for (let i = grades.length - 1; i >= 0; i--) if (grades[i] !== '.') return i;
  return -1;
};

/** One instrument's cues falling to the line. `grades` has a letter per cue; open ones are `.`. */
function Lane({ cues, grades, t, dark }: { cues: Cue[]; grades: string; t: number; dark: boolean }) {
  const notes = [];
  for (let i = 0; i < cues.length; i++) {
    const ahead = cues[i]!.t - t;
    if (ahead > LOOK_MS) break;
    const grade = grades[i] ?? '.';
    // A cue that was hit is gone; a miss drifts on past the line.
    if (ahead < -PAST_MS || (grade !== '.' && grade !== 'm')) continue;
    const late = ahead < -OK_MS || grade === 'm';
    const opacity = dark && !late ? Math.min(1, Math.max(0, (ahead - FADE_TO_MS) / (FADE_FROM_MS - FADE_TO_MS))) : undefined;
    notes.push(<i key={i} className="cnd-note" data-late={late || undefined} style={{ top: `${(1 - ahead / LOOK_MS) * 100}%`, opacity }} />);
  }
  return (
    <div className="cnd-lane">
      <div className="cnd-lane__run">
        <i className="cnd-lane__line" />
        {notes}
      </div>
    </div>
  );
}

/** The kit has a bell and no other instrument, so the cowbell is the kit's and the rest are this game's own. */
function InstrumentArt({ instrument, play, className }: { instrument: Instrument; play?: boolean; className?: string }) {
  return instrument === 'cowbell' ? <PropSprite name="bell" play={play} className={className} /> : <Pixels art={instrument} className={className} />;
}

const headline = (section: Section, count: number, who: (slot: number) => string): string =>
  count
    ? String(count)
    : section.kind === 'warmup'
      ? 'Warm-up'
      : section.kind === 'solo'
        ? `${who(section.solo!)} solo!`
        : section.kind === 'chorus'
          ? 'Everybody!'
          : section.kind === 'finale'
            ? 'Big finale!'
            : 'Last note!';

/**
 * The TV is the band's speaker. The backing plays whatever happens; each player's part plays on its beat while
 * they are keeping up, and drops out of the mix when they are not, so the song sounds as good as the band is.
 */
function useBandSound(view: TvView, chart: Chart, now: () => number): boolean {
  const [muted, setMuted] = useState(true);
  const latest = useRef(view);
  latest.current = view;
  useEffect(() => {
    const band = new Band();
    const heard = () => setMuted(band.muted);
    const wake = () => void band.ctx.resume();
    band.ctx.addEventListener('statechange', heard);
    window.addEventListener('pointerdown', wake);
    window.addEventListener('keydown', wake);
    heard();

    const stepMs = chart.barMs / 8;
    let done = now() - latest.current.startsAt;
    const next = chart.parts.map(() => 0);
    const id = window.setInterval(() => {
      const { startsAt, lineup, grades } = latest.current;
      const t = now() - startsAt;
      const from = Math.max(done, t);
      const to = t + SCHEDULE_MS;
      done = to;
      const sound = !band.muted;
      for (let k = Math.ceil(from / stepMs); k * stepMs < to; k++) {
        if (!sound) break;
        const when = band.at(k * stepMs - t);
        const step = ((k % 8) + 8) % 8;
        const bar = Math.floor(k / 8);
        if (k < 0) {
          if (k >= -8 && step % 2 === 0) band.click(when, step === 6);
        } else if (bar < chart.bars - 1) {
          if (step === 0) band.pad(chordAt(chart, bar), when, chart.barMs / 1000);
          if (step % 4 === 0) band.kick(when);
          band.hat(when, step % 2 === 0);
        } else if (bar === chart.bars - 1 && step === 0) {
          band.pad(chordAt(chart, 0), when, chart.barMs / 1000);
          band.kick(when);
        }
      }
      chart.parts.forEach((cues, slot) => {
        const seat = lineup[slot]!;
        const mine = (seat.id && grades[seat.id]) ?? '';
        for (; next[slot]! < cues.length && cues[next[slot]!]!.t < to; next[slot]!++) {
          const i = next[slot]!;
          const cue = cues[i]!;
          if (!sound || !seat.id || cue.t < from) continue;
          // The last two cues the TV should have heard about by now: both dropped means the player has lost the beat.
          let j = i - 1;
          while (j >= 0 && cues[j]!.t > t - QUIET_MS) j--;
          const dropped = (at: number) => mine[at] === 'm' || mine[at] === '.';
          if (j >= 1 && dropped(j) && dropped(j - 1)) continue;
          band.note(INSTRUMENTS[seat.instrument]!, cue.n, band.at(cue.t - t));
        }
      });
    }, 50);
    return () => {
      clearInterval(id);
      band.ctx.removeEventListener('statechange', heard);
      window.removeEventListener('pointerdown', wake);
      window.removeEventListener('keydown', wake);
      band.close();
    };
  }, [chart, now]);
  return muted;
}

function Tv({ view, players, now }: { view: TvView; players: Player[]; now: () => number }) {
  const { tempo, busier } = view.arrangement;
  const chart = useMemo(
    () => buildChart(view.song, view.lineup.map((seat) => seat.instrument), { tempo, busier }),
    [view.song, view.lineup.length, tempo, busier],
  );
  const t = useSongTime(view.startsAt, now);
  const muted = useBandSound(view, chart, now);
  const encore = view.startsAt + t >= view.finishAt;
  const section = sectionAt(chart, Math.max(0, t));
  const count = countIn(chart, t);
  const byId = new Map(players.map((p) => [p.id, p]));
  const who = (slot: number) => {
    const name = byId.get(view.lineup[slot]!.id ?? '')?.name ?? INSTRUMENT_NAMES[INSTRUMENTS[view.lineup[slot]!.instrument]!];
    return `${name}${name.endsWith('s') ? '’' : '’s'}`;
  };
  const scores = Object.values(view.scores);
  const average = scores.length ? scores.reduce((sum, score) => sum + score, 0) / scores.length / MAX_SCORE : 0;
  const verdict = average >= 0.8 ? 'Standing ovation!' : average >= 0.5 ? 'What a gig!' : 'Tough crowd…';
  const beat = t >= 0 && !encore ? Math.floor(t / chart.beatMs) : -1;
  const stars = Math.round(view.hype * 5);

  const title = encore ? verdict : t < 0 && !count ? 'Get ready!' : headline(section, count, who);
  return (
    <div
      className="cnd"
      data-stage={view.stage}
      data-phase={encore ? 'encore' : t < 0 ? 'ready' : 'play'}
      data-section={section.kind}
      data-beat={beat >= 0 ? beat % 2 : undefined}
      data-crowded={view.lineup.length > 5 || undefined}
      style={{ '--cnd-beat': `${chart.beatMs}ms` } as CSSProperties}
    >
      <header className="cnd__top">
        <p className="cnd__song">
          <small data-muted={muted || undefined}>{muted ? 'Press a key for sound' : 'Now playing'}</small>
          {chart.song.name}
        </p>
        <h2 className="cnd__headline" key={encore ? 'encore' : count || `${section.kind}${section.solo ?? ''}`} data-count={count > 0 || undefined} data-long={title.length > 13 || undefined}>
          {title}
        </h2>
        <div className="cnd__crowd" aria-label={`Crowd: ${stars} of 5 stars`}>
          <small>Crowd</small>
          <span>
            {[0, 1, 2, 3, 4].map((i) => (
              <PropSprite key={i} name="sunStar" play={i < stars} className={i < stars ? 'cnd-star cnd-star--on' : 'cnd-star'} />
            ))}
          </span>
        </div>
      </header>

      <div className="cnd__stage" style={{ '--cnd-lanes': view.lineup.length } as CSSProperties}>
        {view.lineup.map((seat, slot) => {
          const id = seat.id ?? '';
          const player = byId.get(id);
          const instrument = INSTRUMENTS[seat.instrument]!;
          const grades = view.grades[id] ?? '';
          const last = lastJudged(grades);
          const grade = last >= 0 ? (grades[last] as Grade) : null;
          const streak = view.streak[id] ?? 0;
          const solo = !encore && t >= 0 && section.kind === 'solo' && section.solo === slot;
          const backing = !encore && t >= 0 && section.kind === 'solo' && section.solo !== slot;
          const away = !player;
          return (
            <section
              key={slot}
              className="cnd-seat"
              data-solo={solo || undefined}
              data-backing={backing || undefined}
              data-away={away || undefined}
              data-lit={encore || streak > 0 || undefined}
              data-testid={`seat-${slot}`}
              style={{ color: player?.color }}
            >
              <Lane cues={encore ? [] : chart.parts[slot]!} grades={grades} t={t} dark={view.stage === 'dark'} />
              <div className="cnd-seat__calls">
                {grade && !encore && !away && (
                  <b key={last} className="cnd-seat__call" data-grade={grade}>
                    {CALLS[grade]}
                  </b>
                )}
                {grade && grade !== 'm' && !encore && !away && <EffectSprite key={`fx${last}`} name={grade === 'p' ? 'spark' : 'pop'} className="cnd-seat__hit" />}
              </div>
              {encore && !away && <EffectSprite key={`confetti${Math.floor(t / 900)}`} name="confetti" className="cnd-seat__confetti" />}
              <div className="cnd-seat__player" data-beat={beat >= 0 ? beat % 2 : undefined}>
                {player && (
                  <AvatarSprite
                    avatar={player.avatar}
                    action={encore ? 'win' : streak >= 4 ? 'dance' : 'idle'}
                    play={encore || streak >= 4}
                    label={player.name}
                    className="cnd-seat__avatar"
                  />
                )}
                <InstrumentArt instrument={instrument} play={streak >= 4} className="cnd-seat__instrument" />
                {solo && <EffectSprite name="star" className="cnd-seat__spot" />}
              </div>
              <p className="cnd-seat__name">
                <span>{player?.name ?? '—'}</span>
                <small>{encore ? `${Math.round((view.scores[id] ?? 0) / 10)}%` : streak >= 4 ? `${streak} in a row` : INSTRUMENT_NAMES[instrument]}</small>
              </p>
            </section>
          );
        })}
      </div>

      <div className="cnd__progress" aria-hidden>
        <i style={{ width: `${Math.min(100, Math.max(0, (t / chart.lengthMs) * 100))}%` }} />
      </div>
    </div>
  );
}

/** The instrument, which answers a thumb at once: a phone cannot wait for the server to play its note. */
function Scene({ scene, now, press }: SceneProps<Part>) {
  const { cues, instrument, lengthMs } = useMemo(() => {
    const chart = buildChart(scene.song, scene.instruments, scene.arrangement);
    return { cues: chart.parts[scene.slot]!, instrument: INSTRUMENTS[scene.instruments[scene.slot]!]!, lengthMs: chart.lengthMs };
  }, [scene.song, scene.slot, scene.instruments.length, scene.arrangement?.tempo, scene.arrangement?.busier]);
  // Taps this phone has judged that the server may not have shown back yet.
  const mine = useRef<Record<number, Grade>>({});
  const [call, setCall] = useState<{ at: number; grade: Grade | 'stray' } | null>(null);
  const band = useRef<Band | null>(null);
  useEffect(() => () => band.current?.close(), []);

  useEffect(() => {
    if (!press) return;
    // The phone's speaker stays silent until a finger has touched the page, so the first tap wakes it.
    band.current ??= new Band();
    void band.current.ctx.resume();
    const at = press.at - scene.startsAt;
    if (at < -OK_MS || at > lengthMs + OK_MS) return;
    const i = cueFor(cues, [...scene.grades].map((grade, i) => (grade === '.' ? (mine.current[i] ?? '.') : grade)).join(''), at);
    if (i === undefined) {
      setCall({ at, grade: 'stray' });
      band.current.tick(false);
      navigator.vibrate?.([30, 40, 30]);
      return;
    }
    const grade = gradeOf(at - cues[i]!.t)!;
    mine.current[i] = grade;
    setCall({ at, grade });
    band.current.note(instrument, cues[i]!.n, band.current.at(0));
    navigator.vibrate?.(grade === 'p' ? 25 : 12);
  }, [press]);

  return (
    <div className="cnd-pad" role="img" aria-label={INSTRUMENT_NAMES[instrument]}>
      <InstrumentArt instrument={instrument} className="cnd-pad__instrument" />
      {now() < scene.startsAt && <CueSprite name="tap" className="cnd-pad__cue" />}
      {call && <i key={call.at} className="cnd-pad__flash" data-grade={call.grade} />}
    </div>
  );
}

export const conductorUi: GameUi<ControlInput, TvView, PhoneView> = { Tv, Scene };
