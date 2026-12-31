import { useEffect, useState } from 'react';

/** Server time minus local time, from the ping with the shortest round trip since the local clock was last set. */
let offset = 0;
let bestRtt = Infinity;

/** Feed every pong: `sentAt` is the local time the ping carried, `serverAt` the server's reply time. */
export function sampleClock(sentAt: number, serverAt: number): void {
  const rtt = Date.now() - sentAt;
  if (rtt < 0) return;
  const heard = serverAt - (sentAt + rtt / 2);
  // A ping is right to within half its round trip. Two that cannot both be right were made on either side of the
  // local clock being set, and only the later one is about the clock as it is now.
  const reset = Math.abs(heard - offset) > (rtt + bestRtt) / 2;
  if (rtt > bestRtt && !reset) return;
  bestRtt = rtt;
  offset = heard;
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
