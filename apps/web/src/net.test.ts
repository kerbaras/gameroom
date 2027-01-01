// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { connect, type Link, type LinkHandlers } from './net';

/** The browser's WebSocket, opened by hand: the test plays the server. */
class Socket {
  static readonly OPEN = 1;
  static last: Socket;
  readyState = Socket.OPEN;
  onopen?: () => void;
  onmessage?: (e: { data: string }) => void;
  onclose?: () => void;
  constructor() {
    Socket.last = this;
  }
  sent: string[] = [];
  send(data: string) {
    this.sent.push(data);
  }
  close() {}
}

describe('incoming messages', () => {
  let link: Link;
  let warn: ReturnType<typeof vi.spyOn>;
  const listen = (onMessage: LinkHandlers['onMessage']) => {
    link = connect({ onOpen: () => {}, onStatus: () => {}, onMessage });
    Socket.last.onopen!();
    return (data: string) => Socket.last.onmessage!({ data });
  };

  beforeEach(() => {
    vi.stubGlobal('WebSocket', Socket);
    warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  });
  afterEach(() => {
    link.close();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('lets an error thrown by a message handler through, instead of calling the message non-JSON', () => {
    const receive = listen(() => {
      throw new Error('handler broke');
    });
    expect(() => receive('{"t":"pong","d":{"c":1,"s":2}}')).toThrow('handler broke');
    expect(warn).not.toHaveBeenCalled();
  });

  it('drops a frame that is not JSON, and says what it was', () => {
    const onMessage = vi.fn();
    listen(onMessage)('<html>');
    expect(warn).toHaveBeenCalledWith('dropped non-JSON message', '<html>');
    expect(onMessage).not.toHaveBeenCalled();
  });

  it('drops JSON that is no server message', () => {
    const onMessage = vi.fn();
    listen(onMessage)('{"t":"nope"}');
    expect(warn).toHaveBeenCalledWith('dropped invalid message', '{"t":"nope"}');
    expect(onMessage).not.toHaveBeenCalled();
  });
});

describe('pings', () => {
  let link: Link;
  const onPong = vi.fn();
  /** The number of the ping the phone sent last. */
  const pinged = (): number => JSON.parse(Socket.last.sent.filter((data) => data.includes('"ping"')).at(-1)!).d.c;
  const pong = (c: number) => Socket.last.onmessage!({ data: JSON.stringify({ t: 'pong', d: { c, s: 5_000_000 } }) });
  const wake = () => document.dispatchEvent(new Event('visibilitychange'));

  beforeEach(() => {
    vi.useFakeTimers({ now: 1_000_000 });
    vi.stubGlobal('WebSocket', Socket);
    onPong.mockClear();
    link = connect({ onOpen: () => {}, onStatus: () => {}, onMessage: () => {}, onPong });
    Socket.last.onopen!();
  });
  afterEach(() => {
    link.close();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it('asks the time as the connection opens, and says how long the answer took', () => {
    vi.advanceTimersByTime(40);
    pong(pinged());
    expect(onPong).toHaveBeenCalledExactlyOnceWith(40, 5_000_000);
  });

  it('times a ping sent after the phone clock was set back, and still numbers it after the one before', () => {
    const first = pinged();
    pong(first);
    const real = Date.now.bind(Date);
    vi.spyOn(Date, 'now').mockImplementation(() => real() - 120_000);
    wake();
    vi.advanceTimersByTime(30);
    expect(pinged()).toBeGreaterThan(first);
    pong(pinged());
    expect(onPong).toHaveBeenLastCalledWith(30, 5_000_000);
  });

  it('times a ping the phone clock was set under by how long it really took', () => {
    pong(pinged());
    wake();
    vi.advanceTimersByTime(30);
    const real = Date.now.bind(Date);
    vi.spyOn(Date, 'now').mockImplementation(() => real() + 120_000);
    pong(pinged());
    expect(onPong).toHaveBeenLastCalledWith(30, 5_000_000);
  });

  it('does not time a pong for a ping of an earlier connection', () => {
    const old = pinged();
    Socket.last.onclose!();
    vi.advanceTimersByTime(300);
    Socket.last.onopen!();
    pong(old);
    expect(onPong).not.toHaveBeenCalled();
  });
});
