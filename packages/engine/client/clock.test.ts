import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/** A phone whose clock the test can move, pinging a server whose clock is the test's own. */
async function phone() {
  vi.resetModules();
  const { heardAt, sampleClock, serverNow } = await import('./clock');
  const server = Date.now.bind(Date);
  let skew = 0;
  vi.spyOn(Date, 'now').mockImplementation(() => server() + skew);
  return {
    /** How far the phone's idea of the server's clock is from it. */
    off: () => serverNow() - server(),
    jump(by: number) {
      skew += by;
    },
    /** Something the server stamped with its time, `down` ms on its way. */
    heard(down: number) {
      const serverAt = server();
      vi.advanceTimersByTime(down);
      heardAt(serverAt);
    },
    /** A ping that takes `up` ms to get there and `down` ms back, the phone clock moving by `jumps` on the way. */
    ping(up: number, down: number, jumps = 0) {
      vi.advanceTimersByTime(up);
      const serverAt = server();
      skew += jumps;
      vi.advanceTimersByTime(down);
      sampleClock(up + down, serverAt);
    },
  };
}

describe('sampleClock', () => {
  beforeEach(() => void vi.useFakeTimers({ now: 1_000_000 }));
  afterEach(() => {
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it('keeps the answer of the quickest ping, which is the closest', async () => {
    const { ping, off, jump } = await phone();
    jump(5_000);
    ping(150, 10);
    expect(off()).toBe(70);
    ping(10, 10);
    expect(off()).toBe(0);
    ping(150, 10);
    expect(off()).toBe(0);
  });

  it('reads the time again once the phone clock has jumped, either way', async () => {
    const { ping, off, jump } = await phone();
    ping(10, 10);
    jump(120_000);
    expect(off()).toBe(120_000);
    // Slower than the best ping so far, and still nearer the truth than a clock two minutes out.
    ping(40, 40);
    expect(off()).toBe(0);
    jump(-120_000);
    ping(30, 30);
    expect(off()).toBe(0);
    // No jump since: a slower ping is again the worse guess.
    ping(200, 20);
    expect(off()).toBe(0);
  });

  it('is never behind a time the server has stamped on what it sent', async () => {
    const { ping, off, heard } = await phone();
    // All of the round trip was the way back, so the guess is half of it behind.
    ping(0, 8);
    expect(off()).toBe(-4);
    heard(1);
    expect(off()).toBe(-1);
    // A slow message says nothing new.
    heard(300);
    expect(off()).toBe(-1);
  });

  it('reads the time from the ping a clock jumps under, either way', async () => {
    const { ping, off } = await phone();
    ping(10, 10);
    ping(20, 20, -60_000);
    expect(off()).toBe(0);
    ping(20, 20, 60_000);
    expect(off()).toBe(0);
  });
});
