/**
 * The music of Conductor, as plain data both halves of the game compute for themselves: the server to judge taps,
 * the TV to draw the falling notes and play them, each phone to know its own cues. Nothing here is random, so the
 * same song and line-up always give the same chart and none of it has to travel in a view.
 */

export const INSTRUMENTS = ['keys', 'guitar', 'bass', 'trumpet', 'sax', 'violin', 'drums', 'cowbell'] as const;
export type Instrument = (typeof INSTRUMENTS)[number];

export const INSTRUMENT_NAMES: Record<Instrument, string> = {
  keys: 'Keys',
  guitar: 'Guitar',
  bass: 'Bass',
  trumpet: 'Trumpet',
  sax: 'Sax',
  violin: 'Violin',
  drums: 'Drums',
  cowbell: 'Cowbell',
};

/** One tap a player owes: `t` is ms from the first beat of the song, `n` the MIDI note it sounds. */
export interface Cue {
  t: number;
  n: number;
}

export type SectionKind = 'warmup' | 'solo' | 'chorus' | 'finale' | 'finish';

export interface Section {
  kind: SectionKind;
  /** First bar and how many bars. */
  bar: number;
  bars: number;
  /** For a solo, the line-up slot in the spotlight. */
  solo?: number;
}

export interface Chart {
  song: Song;
  beatMs: number;
  barMs: number;
  bars: number;
  lengthMs: number;
  sections: Section[];
  /** The cues of each line-up slot, in time order. */
  parts: Cue[][];
}

interface Song {
  name: string;
  bpm: number;
  /** MIDI note of the key's tonic around middle C. */
  key: number;
  /** One triad per bar, as semitones above the tonic; the song loops over them. */
  chords: number[][];
}

const I = [0, 4, 7];
const IV = [5, 9, 12];
const V = [7, 11, 14];
const vi = [9, 12, 16];
const ii = [2, 5, 9];

export const SONGS: readonly Song[] = [
  { name: 'Sunset Shuffle', bpm: 100, key: 60, chords: [I, V, vi, IV] },
  { name: 'Boardwalk Bop', bpm: 108, key: 62, chords: [I, vi, IV, V] },
  { name: 'Midnight Encore', bpm: 96, key: 57, chords: [vi, IV, I, V] },
  { name: 'Lagoon Limbo', bpm: 104, key: 65, chords: [I, IV, ii, V] },
];

/** How the band plays a song tonight. The notes are its own; a level sets how fast they come and how many there are. */
export interface Arrangement {
  /** Times the song's own bpm. */
  tempo: number;
  /** Every section is played one difficulty up, where there is one. */
  busier: boolean;
}

export const AS_WRITTEN: Arrangement = { tempo: 1, busier: false };

const STEPS = 8;
const BEATS = 4;

/**
 * How one instrument plays: for each level of difficulty, the bars it cycles through (eight eighth-notes each, `x`
 * is a tap), which chord tone each tap in a bar sounds, and how far from the song's key it sits.
 */
interface Voice {
  octave: number;
  /** Index into the chord's tones (root, third, fifth, octave) for the nth tap of a bar. */
  line: number[];
  easy: string[];
  medium: string[];
  hard: string[];
}

const VOICES: Record<Instrument, Voice> = {
  keys: { octave: 0, line: [0, 2, 1, 3, 2, 1], easy: ['x...x...'], medium: ['x...x.x.', 'x..x..x.'], hard: ['x.x.x.xx', 'x.xxx.x.'] },
  guitar: { octave: -1, line: [0, 1, 2, 1, 3, 2], easy: ['x.....x.', 'x...x...'], medium: ['x.x...x.', 'x.x.x...'], hard: ['x.xx..xx', 'x.x.xxx.'] },
  bass: { octave: -2, line: [0, 0, 2, 0, 3, 2], easy: ['x...x...'], medium: ['x..xx...', 'x...x.x.'], hard: ['x.x.x.xx', 'x..xx.x.'] },
  trumpet: { octave: 1, line: [2, 3, 2, 1, 0, 1], easy: ['..x...x.', 'x...x...'], medium: ['x.x...x.', '..x.x.x.'], hard: ['xx..x.x.', 'x.x.xx.x'] },
  sax: { octave: 0, line: [1, 2, 3, 2, 1, 0], easy: ['x...x...', '..x...x.'], medium: ['x...x.x.', 'x.x.x...'], hard: ['x.xx.xx.', 'x.x.x.xx'] },
  violin: { octave: 1, line: [3, 2, 1, 2, 3, 1], easy: ['x.......', 'x...x...'], medium: ['x...x...', 'x.x...x.'], hard: ['x.x.x.x.', 'x.xxx.x.'] },
  drums: { octave: 0, line: [0, 1, 0, 1, 2, 3], easy: ['..x...x.'], medium: ['..x...xx', '..x.x.x.'], hard: ['x.x.xxx.', '..xxx.xx'] },
  cowbell: { octave: 0, line: [0, 0, 0, 0, 0, 0], easy: ['x...x...', 'x.x.x.x.'], medium: ['x.x.x.x.'], hard: ['x.x.x.xx', 'xxx.x.x.'] },
};

/** While somebody else solos, the rest of the band keeps one tap on the first beat of each bar. */
const COMP = ['x.......'];
const BUSY_COMP = ['x...x...'];
const LAST_NOTE = COMP;

const WARMUP_BARS = 4;
const CHORUS_BARS = 4;
const FINALE_BARS = 4;

/** Small bands get two bars each in the spotlight, big ones one, so a song stays close to a minute. */
export const soloBars = (players: number): number => (players <= 4 ? 2 : 1);

function arrange(players: number): Section[] {
  const sections: Section[] = [];
  let bar = 0;
  const add = (kind: SectionKind, bars: number, solo?: number) => {
    sections.push({ kind, bar, bars, ...(solo === undefined ? {} : { solo }) });
    bar += bars;
  };
  const order = Array.from({ length: players }, (_, slot) => slot);
  add('warmup', WARMUP_BARS);
  for (const slot of order) add('solo', soloBars(players), slot);
  add('chorus', CHORUS_BARS);
  for (const slot of [...order].reverse()) add('solo', soloBars(players), slot);
  add('finale', FINALE_BARS);
  add('finish', 1);
  return sections;
}

/** The bars `slot` cycles through in a section. */
function patternOf({ kind, solo }: Section, slot: number, voice: Voice, busier: boolean): string[] {
  switch (kind) {
    case 'warmup':
      return busier ? voice.medium : voice.easy;
    case 'solo':
      return solo === slot ? voice.hard : busier ? BUSY_COMP : COMP;
    case 'chorus':
      return busier ? voice.hard : voice.medium;
    case 'finale':
      return voice.hard;
    case 'finish':
      return LAST_NOTE;
  }
}

/** The chart of one song for a line-up: `instruments[slot]` is an index into `INSTRUMENTS`. */
export function buildChart(songIndex: number, instruments: readonly number[], { tempo, busier } = AS_WRITTEN): Chart {
  const song = SONGS[songIndex % SONGS.length]!;
  const beatMs = 60_000 / (song.bpm * tempo);
  const barMs = beatMs * BEATS;
  const stepMs = barMs / STEPS;
  const sections = arrange(instruments.length);
  const bars = sections.reduce((sum, s) => sum + s.bars, 0);

  const parts = instruments.map((index, slot) => {
    const instrument = INSTRUMENTS[index % INSTRUMENTS.length]!;
    const voice = VOICES[instrument];
    const cues: Cue[] = [];
    for (const section of sections) {
      for (let b = 0; b < section.bars; b++) {
        const bar = section.bar + b;
        const chord = song.chords[bar % song.chords.length]!;
        const tones = [...chord, chord[0]! + 12];
        const pattern = patternOf(section, slot, voice, busier);
        const steps = pattern[b % pattern.length]!;
        let tap = 0;
        for (let step = 0; step < STEPS; step++) {
          if (steps[step] !== 'x') continue;
          // The last tap of the song is the tonic for everybody: one big chord to land on.
          const tone = section.kind === 'finish' ? song.chords[0]![slot % 3]! : tones[voice.line[tap % voice.line.length]!]!;
          cues.push({ t: Math.round(bar * barMs + step * stepMs), n: song.key + voice.octave * 12 + tone });
          tap++;
        }
      }
    }
    return cues;
  });

  return { song, beatMs, barMs, bars, lengthMs: Math.round(bars * barMs), sections, parts };
}

/** The section playing at `t` ms into the song; before the first beat that is the warm-up. */
export function sectionAt(chart: Chart, t: number): Section {
  // Cue times are rounded to the millisecond, so one on a bar line may sit a hair before it.
  const bar = Math.floor((t + 1) / chart.barMs);
  return chart.sections.find((s) => bar < s.bar + s.bars) ?? chart.sections[chart.sections.length - 1]!;
}

/** The triad under bar `bar`, as MIDI notes, for the backing band. */
export function chordAt(chart: Chart, bar: number): number[] {
  return chart.song.chords[bar % chart.song.chords.length]!.map((tone) => chart.song.key + tone);
}
