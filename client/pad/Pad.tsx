import { useEffect, useState } from 'react';
import { GAMES, gameById } from '../../games';
import { NAME_MAX, cleanName, clipName } from '../../shared/protocol';
import { serverNow } from '../clock';
import { GAME_UI } from '../games';
import { storage } from '../storage';
import { useRoom } from '../useRoom';
import { useZoomLock } from '../viewport';
import { EnterCode } from './EnterCode';

const NAME = 'gameroom.name';
const UNSEEN_NAME = 'That name would not show on the TV. Use letters, numbers or emoji.';
const tokenKey = (code: string) => `gameroom.pad.${code}`;

export function Pad({ code }: { code: string }) {
  const [name, setName] = useState(() => storage.get(NAME) ?? '');
  const { room, welcome, error, errors, status, link, view } = useRoom((l) =>
    l.send({ t: 'pad.hello', d: { code, playerToken: storage.get(tokenKey(code)) } }),
  );

  // True while the name field holds less than was typed or pasted into it.
  const [cut, setCut] = useState(false);

  // True from the Join tap until the server answers, so a second tap cannot seat a second player.
  const [joining, setJoining] = useState(false);

  useEffect(() => {
    if (welcome?.role !== 'pad') return;
    storage.set(tokenKey(code), welcome.token);
    setHadSeat(true);
  }, [welcome, code]);

  useEffect(() => setJoining(false), [errors, status]);

  // A stored token means this phone sat in the room, so it is told what became of its seat or its room.
  const [hadSeat, setHadSeat] = useState(() => storage.get(tokenKey(code)) !== undefined);
  const gone = error === 'room_not_found' || error === 'room_closed';
  useEffect(() => {
    if (gone) storage.remove(tokenKey(code));
  }, [gone, code]);

  useZoomLock(room?.phase === 'playing');

  if (gone) {
    return (
      <EnterCode
        initial={code}
        problem={
          error === 'room_closed' || hadSeat ? `Room ${code} has closed.` : `Room ${code} was not found. Check the TV.`
        }
      />
    );
  }

  const me = room?.players.find((p) => p.id === welcome?.playerId);
  const offline = status !== 'open';

  // Until the server refuses its token, a phone that had a seat is still seated: do not ask for a name.
  if (!me && hadSeat && errors === 0) {
    return (
      <main className="pad pad--in pad--returning">
        <p className="room-tag">Room {code}</p>
        <div className="badge" />
        <h1 className="in__title">Welcome back{name && `, ${name}`}!</h1>
        <p className="in__sub" role="status">Getting your seat back…</p>
      </main>
    );
  }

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
            if (!clean || joining) return;
            setJoining(true);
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
            onChange={(e) => {
              const clipped = clipName(e.target.value);
              setName(clipped);
              setCut(clipped !== e.target.value);
              storage.set(NAME, clipped);
            }}
            aria-describedby="name-hint"
            autoComplete="off"
            autoCorrect="off"
            spellCheck={false}
            enterKeyHint="go"
            placeholder="Up to 12 letters"
            autoFocus
          />
          {cut ? (
            <p className="hint hint--note" id="name-hint" role="status">
              That is as long as a name can be.
            </p>
          ) : (
            name !== '' &&
            !clean && (
              <p className="hint hint--note" id="name-hint" role="status">
                {UNSEEN_NAME}
              </p>
            )
          )}
          {error === 'need_name' && hadSeat && (
            <p className="alert" role="alert">
              Your seat was given up while you were away. Join again.
            </p>
          )}
          {full && (
            <p className="alert" role="alert" data-testid="full">
              This room is full (8 players). Wait for a seat to open, then try again.
            </p>
          )}
          {error === 'bad_name' && (
            <p className="alert" role="alert">
              {UNSEEN_NAME}
            </p>
          )}
          <button className="big" disabled={!clean || offline || error === null || joining}>
            {offline || error === null ? 'Connecting…' : joining ? 'Joining…' : full ? 'Try again' : 'Join'}
          </button>
        </form>
      </main>
    );
  }

  const isHost = room?.hostId === me.id;
  const notices = (
    <>
      {!offline && !room!.tvConnected && (
        <p className="alert" data-testid="tv-away">
          The TV is not connected. Open GameRoom on the TV again.
        </p>
      )}
      {offline && <p className="alert">Reconnecting…</p>}
    </>
  );
  const style = { '--player': me.color } as React.CSSProperties;
  const menu = (d: { action: 'start'; gameId: string } | { action: 'end' } | { action: 'lobby' }) =>
    link?.send({ t: 'menu', d });
  const ready = room!.players.filter((p) => p.connected).length;
  const startButtons = GAMES.map((game) => {
    const short = game.minPlayers - ready;
    return (
      <button
        key={game.id}
        className="big"
        disabled={offline || short > 0}
        onClick={() => menu({ action: 'start', gameId: game.id })}
      >
        {short > 0 ? `${game.name}: needs ${short} more` : `Start ${game.name}`}
      </button>
    );
  });

  if (room!.phase === 'playing') {
    const Game = GAME_UI[room!.gameId ?? '']?.Pad;
    return (
      <main className="pad pad--game" style={style}>
        {Game && view !== null ? (
          <Game view={view} me={me} send={(d) => link?.send({ t: 'input', d })} now={serverNow} />
        ) : (
          <p className="in__sub">A game is running. You are in the next one.</p>
        )}
        {isHost && (
          <button className="quiet" onClick={() => menu({ action: 'end' })}>
            End game
          </button>
        )}
        {notices}
      </main>
    );
  }

  if (room!.phase === 'results') {
    const scores = room!.results ?? {};
    const rank = Object.values(scores).filter((s) => s > (scores[me.id] ?? -Infinity)).length + 1;
    return (
      <main className="pad pad--in" style={style}>
        <p className="room-tag">{gameById(room!.gameId ?? '')?.name ?? 'Game'} results</p>
        {notices}
        {me.id in scores ? (
          <>
            <h1 className="in__title">{rank === 1 ? 'You won!' : `You came ${rank}${['th', 'st', 'nd', 'rd'][rank] ?? 'th'}`}</h1>
            <p className="in__score">{scores[me.id]}</p>
          </>
        ) : (
          <h1 className="in__title">Game over</h1>
        )}
        {isHost ? (
          <div className="stack">
            {startButtons}
            <button className="quiet" onClick={() => menu({ action: 'lobby' })}>
              Back to lobby
            </button>
          </div>
        ) : (
          <p className="in__sub">The host picks what is next.</p>
        )}
      </main>
    );
  }

  return (
    <main className="pad pad--in" style={style}>
      <p className="room-tag">Room {code}</p>
      {notices}
      <div className="badge" data-testid="in">
        <span className="badge__glyph">{me.glyph}</span>
      </div>
      <h1 className="in__title">You're in, {me.name}!</h1>
      <p className="in__sub">
        {isHost ? 'You are the host. Start when everyone is in.' : 'Look at the TV. The host starts the game.'}
      </p>
      {isHost && <div className="stack">{startButtons}</div>}
      <p className="in__count">
        {room!.players.length} of {room!.maxPlayers} players
      </p>
    </main>
  );
}
