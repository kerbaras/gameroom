import { useEffect, useState } from 'react';
import { NAME_MAX, cleanName } from '../../shared/protocol';
import { storage } from '../storage';
import { useRoom } from '../useRoom';
import { EnterCode } from './EnterCode';

const NAME = 'gameroom.name';
const tokenKey = (code: string) => `gameroom.pad.${code}`;

export function Pad({ code }: { code: string }) {
  const [name, setName] = useState(() => storage.get(NAME) ?? '');
  const { room, welcome, error, status, link } = useRoom((l) =>
    l.send({ t: 'pad.hello', d: { code, playerToken: storage.get(tokenKey(code)) } }),
  );

  useEffect(() => {
    if (welcome?.role === 'pad') storage.set(tokenKey(code), welcome.token);
  }, [welcome, code]);

  if (error === 'room_not_found' || error === 'room_closed') {
    return (
      <EnterCode
        message={error === 'room_closed' ? `Room ${code} has closed.` : `Room ${code} was not found. Check the TV.`}
      />
    );
  }

  const me = room?.players.find((p) => p.id === welcome?.playerId);
  const offline = status !== 'open';

  if (!me) {
    const full = error === 'room_full';
    const clean = cleanName(name);
    return (
      <main className="pad">
        <h1 className="brand brand--pad">
          Game<span>Room</span>
        </h1>
        <form
          className="card"
          onSubmit={(e) => {
            e.preventDefault();
            if (!clean) return;
            storage.set(NAME, clean);
            link?.send({ t: 'pad.hello', d: { code, name: clean } });
          }}
        >
          <p className="room-tag">Room {code}</p>
          <label htmlFor="name">Your name</label>
          <input
            id="name"
            className="field"
            value={name}
            onChange={(e) => setName(e.target.value.slice(0, NAME_MAX))}
            maxLength={NAME_MAX}
            autoComplete="off"
            autoCorrect="off"
            spellCheck={false}
            enterKeyHint="go"
            placeholder="Up to 12 letters"
            autoFocus
          />
          {full && (
            <p className="alert" role="alert" data-testid="full">
              This room is full (8 players). Wait for a seat to open, then try again.
            </p>
          )}
          {error === 'bad_name' && (
            <p className="alert" role="alert">
              Pick a name with at least one letter.
            </p>
          )}
          <button className="big" disabled={!clean || offline || error === null}>
            {offline || error === null ? 'Connecting…' : full ? 'Try again' : 'Join'}
          </button>
        </form>
      </main>
    );
  }

  const isHost = room?.hostId === me.id;
  return (
    <main className="pad pad--in" style={{ '--player': me.color } as React.CSSProperties}>
      <p className="room-tag">Room {code}</p>
      <div className="badge" data-testid="in">
        <span className="badge__glyph">{me.glyph}</span>
      </div>
      <h1 className="in__title">You're in, {me.name}!</h1>
      <p className="in__sub">
        {isHost ? 'You are the host. Games arrive soon; you will pick them from here.' : 'Look at the TV. The host starts the game.'}
      </p>
      <p className="in__count">
        {room!.players.length} of {room!.maxPlayers} players
      </p>
      {offline && <p className="alert">Reconnecting…</p>}
    </main>
  );
}
