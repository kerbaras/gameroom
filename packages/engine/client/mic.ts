import { useCallback, useEffect, useRef, useState } from 'react';

/**
 * Hears blowing through the phone's microphone. Nothing is recorded or sent: each moment's sound is
 * boiled down to one number, how hard someone is blowing, and thrown away.
 */

export type MicAccess = 'off' | 'asking' | 'on' | 'denied' | 'unsupported';

/** Breath on a microphone is a rumble: loud, low and without a pitch. This is the band it fills. */
const BAND_HZ = [80, 600] as const;
const SILENCE_DB = -100;
/** A blow counts from this far over the room's own noise, and is as hard as it gets this far over. */
const HEARD_DB = 12;
const FULL_DB = 30;
/** The room's noise is followed down at once and up slowly, so a long blow does not become the room. */
const QUIETER_MS = 300;
const LOUDER_MS = 30_000;
/** A microphone just turned on reads as silence until it has heard a moment of the room. */
const SETTLE_MS = 500;

/**
 * How loud the breath band is, in dB. Averaging the dB of each bin, not their power, keeps a voice
 * low: a voice is a few loud pitches with quiet between them, a breath is loud all the way across.
 */
export function bandDb(spectrum: ArrayLike<number>, hzPerBin: number): number {
  const from = Math.max(1, Math.round(BAND_HZ[0] / hzPerBin));
  const to = Math.min(spectrum.length - 1, Math.round(BAND_HZ[1] / hzPerBin));
  let sum = 0;
  for (let bin = from; bin <= to; bin++) sum += Math.max(SILENCE_DB, spectrum[bin]!);
  return to >= from ? sum / (to - from + 1) : SILENCE_DB;
}

/**
 * The room's noise after `ms` more of hearing `db`, `heardMs` after the microphone came on. Until it has
 * settled the room is whatever is heard, or that first silence would stay as the room and count its hum as a blow.
 */
export function roomDb(room: number, db: number, ms: number, heardMs = SETTLE_MS): number {
  if (heardMs < SETTLE_MS) return db;
  return room + (db - room) * (1 - Math.exp(-ms / (db < room ? QUIETER_MS : LOUDER_MS)));
}

/** How hard a sound of `db` is being blown in a room of `room`, 0 to 1. */
export function blowStrength(db: number, room: number): number {
  return Math.max(0, Math.min(1, (db - room - HEARD_DB) / (FULL_DB - HEARD_DB)));
}

interface Mic {
  stream: MediaStream;
  audio: AudioContext;
  analyser: AnalyserNode;
}

/**
 * `start` asks for the microphone; call it from a tap, which is the only time a phone will ask.
 * While `listening` and allowed, `onBlow` gets how hard the player blew (0 to 1, zero included) over
 * the last `ms`. A player who refuses, or a page that is not on HTTPS, simply never gets a call.
 */
export function useBlow(onBlow: (strength: number, ms: number) => void, listening: boolean) {
  const cb = useRef(onBlow);
  cb.current = onBlow;
  const mic = useRef<Mic | null>(null);
  const asked = useRef(false);
  const [access, setAccess] = useState<MicAccess>(() =>
    // A page that is not on HTTPS has no `mediaDevices` at all.
    typeof navigator !== 'undefined' && navigator.mediaDevices && typeof AudioContext !== 'undefined' ? 'off' : 'unsupported',
  );

  const start = useCallback(() => {
    if (asked.current || access !== 'off') return;
    asked.current = true;
    setAccess('asking');
    // Made inside the tap, or an iPhone leaves it suspended.
    const audio = new AudioContext();
    navigator.mediaDevices
      // The phone's own clean-up would file a breath under noise and remove it.
      .getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } })
      .then(async (stream) => {
        const analyser = audio.createAnalyser();
        analyser.fftSize = 2048;
        analyser.smoothingTimeConstant = 0.5;
        audio.createMediaStreamSource(stream).connect(analyser);
        await audio.resume();
        if (asked.current) {
          mic.current = { stream, audio, analyser };
          setAccess('on');
        } else {
          stream.getTracks().forEach((track) => track.stop());
          void audio.close();
        }
      })
      .catch(() => {
        void audio.close();
        setAccess('denied');
      });
  }, [access]);

  // The microphone is let go with the game, so the phone stops showing that it is in use.
  useEffect(
    () => () => {
      asked.current = false;
      mic.current?.stream.getTracks().forEach((track) => track.stop());
      void mic.current?.audio.close();
      mic.current = null;
    },
    [],
  );

  useEffect(() => {
    const heard = mic.current;
    if (access !== 'on' || !listening || !heard) return;
    const spectrum = new Float32Array(heard.analyser.frequencyBinCount);
    const hzPerBin = heard.audio.sampleRate / heard.analyser.fftSize;
    let room = SILENCE_DB;
    let heardMs = 0;
    let last = performance.now();
    let frame = requestAnimationFrame(function listen(at) {
      frame = requestAnimationFrame(listen);
      const ms = Math.min(250, Math.max(0, at - last));
      last = at;
      heard.analyser.getFloatFrequencyData(spectrum);
      const db = bandDb(spectrum, hzPerBin);
      room = roomDb(room, db, ms, heardMs);
      heardMs += ms;
      cb.current(blowStrength(db, room), ms);
    });
    return () => cancelAnimationFrame(frame);
  }, [access, listening]);

  return { access, start };
}
