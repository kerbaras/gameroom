import { useEffect, useRef, useState } from 'react';
import type { ErrorCode, RoomState, ServerMsg } from '../../../packages/shared/protocol';
import { sampleClock } from '../../../packages/engine/client/clock';
import { connect, type Link, type Status, type TransportKind } from './net';

export interface RoomLink {
  status: Status;
  transport: TransportKind;
  room: RoomState | null;
  welcome: Extract<ServerMsg, { t: 'welcome' }>['d'] | null;
  error: ErrorCode | null;
  /** How many errors the server has sent, so a repeat of the same one is still noticed. */
  errors: number;
  /** The running game's view for this screen; null outside the `playing` phase. */
  view: unknown;
  link: Link | null;
}

/** Holds a live connection and the latest room snapshot. `hello` runs on every (re)connect, `room` names the room to reach. */
export function useRoom(hello: (link: Link) => void, room: () => string | undefined): RoomLink {
  const helloRef = useRef(hello);
  helloRef.current = hello;
  const roomRef = useRef(room);
  roomRef.current = room;
  const [state, setState] = useState<RoomLink>({
    status: 'connecting',
    transport: 'ws',
    room: null,
    welcome: null,
    error: null,
    errors: 0,
    view: null,
    link: null,
  });

  useEffect(() => {
    const link = connect({
      room: () => roomRef.current(),
      onOpen: (l) => {
        l.send({ t: 'ping', d: { c: Date.now() } });
        helloRef.current(l);
      },
      onStatus: (status, transport) => setState((s) => ({ ...s, status, transport })),
      onMessage: (msg) => {
        if (msg.t === 'welcome') setState((s) => ({ ...s, welcome: msg.d, error: null }));
        else if (msg.t === 'room') {
          // A view belongs to one game: never show the last game's view on the next game's screen.
          setState((s) => {
            const sameGame = msg.d.phase === 'playing' && s.room?.gameId === msg.d.gameId;
            return { ...s, room: msg.d, view: sameGame ? s.view : null };
          });
        } else if (msg.t === 'view') setState((s) => ({ ...s, view: msg.d.v }));
        else if (msg.t === 'pong') sampleClock(msg.d.c, msg.d.s);
        else if (msg.t === 'error') {
          // Another tab holds the seat or the room now: reconnecting would only take it back and start a fight.
          if (msg.d.code === 'replaced') link.close();
          // Every other error answers a hello with "you are not in this room", so what was shown is no longer true.
          const stillIn = msg.d.code === 'cannot_start' || msg.d.code === 'bad_message';
          setState((s) => ({
            ...s,
            error: msg.d.code,
            errors: s.errors + 1,
            ...(stillIn ? {} : { room: null, welcome: null, view: null }),
          }));
        }
      },
    });
    setState((s) => ({ ...s, link }));
    return () => link.close();
  }, []);

  return state;
}
