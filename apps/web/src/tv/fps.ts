/** How often the readout changes: one text write a second costs the page nothing it could measure. */
const EVERY_MS = 1_000;

/** True when the address asks for the frame rate readout: `?fps=1`. */
export function wantsFps(search: string): boolean {
  return new URLSearchParams(search).get('fps') === '1';
}

/**
 * Counts the frames the browser paints and turns each second of them into the readout's text: the average
 * rate, and the longest wait between two frames, which is the stutter an average hides.
 */
export function frameMeter(start: number): (now: number) => string | undefined {
  let since = start;
  let last = start;
  let frames = 0;
  let slowest = 0;
  return (now) => {
    frames += 1;
    slowest = Math.max(slowest, now - last);
    last = now;
    if (now - since < EVERY_MS) return undefined;
    const text = `${Math.round((frames * 1000) / (now - since))} fps · slowest ${Math.round(slowest)} ms`;
    since = now;
    frames = 0;
    slowest = 0;
    return text;
  };
}

/**
 * Shows the frame rate in a corner of the TV, over the lobby, every game and the results, to read the number
 * off a real TV. It lives beside the app, not in it, so no screen change or render of the console touches it.
 */
export function showFps(): void {
  const readout = document.createElement('output');
  readout.className = 'fps';
  readout.dataset.testid = 'fps';
  readout.textContent = '-- fps';
  document.body.append(readout);
  const meter = frameMeter(performance.now());
  const frame = (now: number) => {
    const text = meter(now);
    if (text) readout.textContent = text;
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
}
