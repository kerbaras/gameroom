import { useEffect, useRef, useState } from 'react';
import type { ErrorCode, RoomState, ServerMsg } from '../shared/protocol';
import { connect, type Link, type Status, type TransportKind } from './net';

export interface RoomLink {
  status: Status;
  transport: TransportKind;
  room: RoomState | null;
  welcome: Extract<ServerMsg, { t: 'welcome' }>['d'] | null;
  error: ErrorCode | null;
  link: Link | null;
}

/** Holds a live connection and the latest room snapshot. `hello` runs on every (re)connect. */
export function useRoom(hello: (link: Link) => void): RoomLink {
  const helloRef = useRef(hello);
  helloRef.current = hello;
  const [state, setState] = useState<RoomLink>({
    status: 'connecting',
    transport: 'ws',
    room: null,
    welcome: null,
    error: null,
    link: null,
  });

  useEffect(() => {
    const link = connect({
      onOpen: (l) => helloRef.current(l),
      onStatus: (status, transport) => setState((s) => ({ ...s, status, transport })),
      onMessage: (msg) => {
        if (msg.t === 'welcome') setState((s) => ({ ...s, welcome: msg.d, error: null }));
        else if (msg.t === 'room') setState((s) => ({ ...s, room: msg.d }));
        else if (msg.t === 'error') setState((s) => ({ ...s, error: msg.d.code }));
      },
    });
    setState((s) => ({ ...s, link }));
    return () => link.close();
  }, []);

  return state;
}
