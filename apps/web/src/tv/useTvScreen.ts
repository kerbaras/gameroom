import { useCallback, useEffect, useState } from 'react';

const IDLE_MS = 3_000;

/** Keeps the screen awake while the page is visible; browsers drop the lock when it is hidden. */
function useWakeLock() {
  useEffect(() => {
    if (!navigator.wakeLock) return;
    let sentinel: WakeLockSentinel | null = null;
    let stopped = false;
    const acquire = async () => {
      if (stopped || document.visibilityState !== 'visible' || (sentinel && !sentinel.released)) return;
      try {
        const next = await navigator.wakeLock.request('screen');
        if (stopped) void next.release();
        else sentinel = next;
      } catch {
        // refused (battery saver, permissions policy): the TV may sleep, nothing else breaks
      }
    };
    void acquire();
    document.addEventListener('visibilitychange', acquire);
    return () => {
      stopped = true;
      document.removeEventListener('visibilitychange', acquire);
      void sentinel?.release();
    };
  }, []);
}

/** True once the pointer has been still for a few seconds, so the cursor can leave the picture. */
function usePointerIdle(): boolean {
  const [idle, setIdle] = useState(false);
  useEffect(() => {
    let timer = window.setTimeout(() => setIdle(true), IDLE_MS);
    const wake = () => {
      setIdle(false);
      clearTimeout(timer);
      timer = window.setTimeout(() => setIdle(true), IDLE_MS);
    };
    window.addEventListener('pointermove', wake);
    window.addEventListener('pointerdown', wake);
    return () => {
      clearTimeout(timer);
      window.removeEventListener('pointermove', wake);
      window.removeEventListener('pointerdown', wake);
    };
  }, []);
  return idle;
}

function useFullscreen() {
  const [active, setActive] = useState(() => Boolean(document.fullscreenElement));
  const toggle = useCallback(() => {
    if (!document.fullscreenEnabled) return;
    const change = document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen();
    // Refused without a user gesture or by the browser's settings: stay windowed.
    change.catch(() => {});
  }, []);

  useEffect(() => {
    const onChange = () => setActive(Boolean(document.fullscreenElement));
    const onKey = (e: KeyboardEvent) => {
      if (e.key.toLowerCase() !== 'f' || e.ctrlKey || e.metaKey || e.altKey || e.repeat) return;
      toggle();
    };
    document.addEventListener('fullscreenchange', onChange);
    window.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('fullscreenchange', onChange);
      window.removeEventListener('keydown', onKey);
    };
  }, [toggle]);

  return { available: document.fullscreenEnabled, active, toggle };
}

/** What a TV needs from the browser: no sleep, no cursor over the picture, and a way into fullscreen. */
export function useTvScreen() {
  useWakeLock();
  return { idle: usePointerIdle(), fullscreen: useFullscreen() };
}
