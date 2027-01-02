import { useEffect, useState } from 'react';

/** Server time minus local time, from the ping with the shortest round trip since the local clock was last set. */
let offset = 0;
let bestRtt = Infinity;

/**
 * Feed every pong: `rtt` is how long the ping took there and back, `serverAt` the server's reply time. The caller times
 * the round trip on a clock that setting the local time does not move, so a pong is read whichever way the clock was set.
 */
export function sampleClock(rtt: number, serverAt: number): void {
  const heard = serverAt + rtt / 2 - Date.now();
  // A ping is right to within half its round trip. Two that cannot both be right were made on either side of the
  // local clock being set, and only the later one is about the clock as it is now.
  const reset = Math.abs(heard - offset) > (rtt + bestRtt) / 2;
  if (rtt > bestRtt && !reset) return;
  bestRtt = rtt;
  offset = heard;
}

/**
 * Feed the time the server stamped on anything it sent: its clock has reached that by now. A ping's guess can
 * sit up to half its round trip behind, and then a deadline set a whole number of seconds ahead would read as
 * a second more when it arrives.
 */
export function heardAt(serverAt: number): void {
  offset = Math.max(offset, serverAt - Date.now());
}

/** Server epoch ms, for comparing against deadlines the server sent. */
export const serverNow = (): number => Date.now() + offset;

/** Re-renders on an interval, for countdowns. */
export function useTicker(ms = 100): void {
  const [, tick] = useState(0);
  useEffect(() => {
    const id = window.setInterval(() => tick((n) => n + 1), ms);
    return () => clearInterval(id);
  }, [ms]);
}
