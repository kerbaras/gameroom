import { useEffect, useState } from 'react';

/** Server time minus local time, from the ping with the shortest round trip. */
let offset = 0;
let bestRtt = Infinity;

/** Feed every pong: `sentAt` is the local time the ping carried, `serverAt` the server's reply time. */
export function sampleClock(sentAt: number, serverAt: number): void {
  const rtt = Date.now() - sentAt;
  if (rtt < 0 || rtt > bestRtt) return;
  bestRtt = rtt;
  offset = serverAt - (sentAt + rtt / 2);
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
