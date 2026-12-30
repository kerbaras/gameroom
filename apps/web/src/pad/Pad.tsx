import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { gameById } from '../catalog';
import { NAME_MAX, cleanName, clipName } from '@tapup/shared/protocol';
import { AvatarSprite } from '@tapup/engine/client/avatar';
import { serverNow } from '@tapup/engine/client/clock';
import { useGameUi, useLoadedReport, usePreloadedGameUi } from '../games';
import { Logo } from '../Logo';
import { requestMotion } from '@tapup/engine/client/gestures';
import { storage } from '../storage';
import { useRoom } from '../useRoom';
import { hasWinner, placeOf } from '@tapup/shared/results';
import { Controller } from '@tapup/engine/Controller';
import type { PhoneView } from '@tapup/engine';
import { useZoomLock } from '../viewport';
import { EnterCode } from './EnterCode';
import { Remote, focusedGame, playersShort } from './Remote';
import { Wardrobe, storeAvatar, storedAvatar } from './Wardrobe';

const NAME = 'gameroom.name';
const UNSEEN_NAME = 'That name would not show on the TV. Use letters, numbers or emoji.';
const tokenKey = (code: string) => `gameroom.pad.${code}`;

const END_HOLD_MS = 800;

/**
 * The host's way out of a game. It ends the round for the whole room, so a thumb that strays onto it
 * while its owner watches the TV must not set it off: it takes a hold, and sits away from the play surface.
 */
function EndGame({ onEnd }: { onEnd: () => void }) {
  const [holding, setHolding] = useState(false);
  const timer = useRef(0);
  const stop = () => {
    clearTimeout(timer.current);
    setHolding(false);
  };
  useEffect(() => stop, []);
  return (
    <button
      className={`end${holding ? ' end--holding' : ''}`}
      style={{ '--hold': `${END_HOLD_MS}ms` } as CSSProperties}
      data-testid="end-game"
      aria-label="End game"
      onPointerDown={() => {
        stop();
        setHolding(true);
        timer.current = window.setTimeout(() => {
          navigator.vibrate?.(30);
          onEnd();
        }, END_HOLD_MS);
      }}
      // A touch stays this button's wherever the thumb slides, so leaving it is read from where the thumb is.
      onPointerMove={(e) => {
        const box = e.currentTarget.getBoundingClientRect();
        if (e.clientX < box.left || e.clientX > box.right || e.clientY < box.top || e.clientY > box.bottom) stop();
      }}
      onPointerUp={stop}
      onPointerLeave={stop}
      onPointerCancel={stop}
      onContextMenu={(e) => e.preventDefault()}
      // A keyboard or screen reader activates it with a click that no pointer made.
      onClick={(e) => e.detail === 0 && onEnd()}
    >
      Hold to end
    </button>
  );
}

export function Pad({ code }: { code: string }) {
  const [name, setName] = useState(() => storage.get(NAME) ?? '');
  const [avatar, setAvatar] = useState(storedAvatar);
  const { room, welcome, error, errors, status, link, view } = useRoom(
    (l) => l.send({ t: 'pad.hello', d: { code, playerToken: storage.get(tokenKey(code)) } }),
    () => code,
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

  // A reloaded phone gets its seat back without the Join tap, so its next tap asks for motion instead.
  // Not before it is seated: a tap on the name field must not raise the prompt, which Join is about to.
  const seated = room?.players.some((p) => p.id === welcome?.playerId) ?? false;
  useEffect(() => {
    if (!seated) return;
    const ask = () => void requestMotion();
    window.addEventListener('click', ask, { once: true });
    return () => window.removeEventListener('click', ask);
  }, [seated]);

  // A stored token means this phone sat in the room, so it is told what became of its seat or its room.
  const [hadSeat, setHadSeat] = useState(() => storage.get(tokenKey(code)) !== undefined);
  const gone = error === 'room_not_found' || error === 'room_closed';
  useEffect(() => {
    if (gone) storage.remove(tokenKey(code));
  }, [gone, code]);

  useZoomLock(room?.phase === 'playing');

  // An engine game's phone is drawn from its controls, which the catalog already has: only the other games, and those with
  // a picture of their own to draw, are fetched.
  const needsUi = (id: string | null | undefined) => {
    const { controls, scene, ahead } = gameById(id ?? '') ?? {};
    return id && (!controls || scene || ahead) ? id : null;
  };
  const ui = useGameUi(room?.phase === 'playing' ? needsUi(room.gameId) : null);
  usePreloadedGameUi(needsUi(room?.focus));
  const launched = room?.phase === 'playing' ? room.gameId : null;
  useLoadedReport(link, status, launched, !needsUi(launched) || ui !== undefined);

  if (error === 'replaced') {
    return (
      <main className="pad pad--in" data-testid="replaced">
        <p className="room-tag">Room {code}</p>
        <AvatarSprite className="badge" avatar={avatar} action="sleep" />
        <h1 className="in__title">Playing in another tab</h1>
        <p className="in__sub" role="status">
          Room {code} is open in another tab on this phone, so this one has stopped.
        </p>
        <button className="big" onClick={() => location.reload()}>
          Use this tab
        </button>
      </main>
    );
  }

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
        <AvatarSprite className="badge" avatar={avatar} />
        <h1 className="in__title">Welcome back{name && `, ${name}`}!</h1>
        <p className="in__sub" role="status">Getting your seat back…</p>
      </main>
    );
  }

  if (!me) {
    const full = error === 'room_full';
    const clean = cleanName(name);
    return (
      <main className="pad pad--join">
        <h1 className="brand brand--pad">
          <Logo />
        </h1>
        <form
          className="card"
          onSubmit={(e) => {
            e.preventDefault();
            if (!clean || joining) return;
            setJoining(true);
            // iPhone only grants tilt and shake when asked from a tap, so this is the one place to ask.
            void requestMotion();
            storage.set(NAME, clean);
            storeAvatar(avatar);
            link?.send({ t: 'pad.hello', d: { code, name: clean, avatar } });
          }}
        >
          <p className="room-tag">Room {code}</p>
          <Wardrobe avatar={avatar} onChange={setAvatar} />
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
          The TV is not connected. Open TapUp on the TV again.
        </p>
      )}
      {offline && <p className="alert">Reconnecting…</p>}
    </>
  );
  const style = { '--player': me.color } as React.CSSProperties;
  const menu = (d: { action: 'focus' | 'start'; gameId: string } | { action: 'end' } | { action: 'lobby' }) =>
    link?.send({ t: 'menu', d });

  if (room!.phase === 'playing') {
    const Game = ui?.Pad;
    const ready = ui || !needsUi(room!.gameId);
    const controls = ready ? gameById(room!.gameId ?? '')?.controls : undefined;
    const send = (d: unknown) => link?.send({ t: 'input', d });
    return (
      <main className="pad pad--game" style={style}>
        {isHost && <EndGame onEnd={() => menu({ action: 'end' })} />}
        {(Game || controls) && view !== null ? (
          <div className="pad__game" data-game={room!.gameId}>
            {Game ? (
              <Game view={view} me={me} send={send} now={serverNow} />
            ) : (
              <Controller controls={controls!} view={view as PhoneView} send={send} now={serverNow} Scene={ui?.Scene} Option={ui?.Option} ahead={ui?.ahead} />
            )}
          </div>
        ) : (
          room!.sittingOut.includes(me.id) ? (
            <p className="in__sub">A game is running. You are in the next one.</p>
          ) : (
            // The TV names the game being started: a phone gives its player nothing to read, so they look up.
            <div className="pad__wait" data-testid="pad-starting">
              <AvatarSprite className="badge" avatar={me.avatar} action="idle" play />
            </div>
          )
        )}
        {notices}
      </main>
    );
  }

  if (room!.phase === 'results') {
    const scores = room!.results ?? {};
    const short = playersShort(room!, focusedGame(room!));
    const rank = placeOf(scores, me.id);
    const won = hasWinner(scores) && rank === 1;
    const place = `You came ${rank}${['th', 'st', 'nd', 'rd'][rank] ?? 'th'}`;
    return (
      <main className="pad pad--in" style={style}>
        <p className="room-tag">{gameById(room!.gameId ?? '')?.name ?? 'Game'} results</p>
        {notices}
        {me.id in scores ? (
          <>
            <AvatarSprite className="badge" avatar={me.avatar} action={won ? 'win' : 'idle'} play />
            <h1 className="in__title">{won ? 'You won!' : hasWinner(scores) ? place : 'No winner'}</h1>
            <p className="in__score">{scores[me.id]}</p>
          </>
        ) : (
          <h1 className="in__title">Game over</h1>
        )}
        {isHost ? (
          <div className="actions">
            <button
              className="action"
              data-testid="action"
              disabled={offline || short > 0}
              onClick={() => menu({ action: 'start', gameId: focusedGame(room!).id })}
            >
              {short > 0 ? `Needs ${short} more player${short === 1 ? '' : 's'}` : 'Play again'}
            </button>
            <button className="action action--quiet" data-testid="action" onClick={() => menu({ action: 'lobby' })}>
              Home
            </button>
          </div>
        ) : (
          <p className="in__sub">The host picks what is next.</p>
        )}
      </main>
    );
  }

  return (
    <main className={`pad pad--in${isHost ? ' pad--remote' : ''}`} style={style}>
      <p className="room-tag">Room {code}</p>
      {notices}
      <div className="me" data-testid={isHost ? undefined : 'in'}>
        <AvatarSprite className="me__avatar" avatar={me.avatar} action="wave" play />
        <h1 className="in__title">You're in, {me.name}!</h1>
      </div>
      {isHost ? (
        <>
          <p className="in__sub">You are the host. Pick the game on the TV.</p>
          <Remote
            room={room!}
            disabled={offline}
            onFocus={(gameId) => menu({ action: 'focus', gameId })}
            onStart={(gameId) => menu({ action: 'start', gameId })}
          />
        </>
      ) : (
        <>
          <p className="in__sub">The host picks the game. Change your look while you wait.</p>
          <Wardrobe
            avatar={me.avatar}
            takenColors={room!.players.filter((p) => p.id !== me.id).map((p) => p.avatar.color)}
            onChange={(next) => {
              storeAvatar(next);
              link?.send({ t: 'pad.look', d: { avatar: next } });
            }}
          />
        </>
      )}
      <p className="in__count">
        {room!.players.length} of {room!.maxPlayers} players
      </p>
    </main>
  );
}
