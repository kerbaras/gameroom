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
  send() {}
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
