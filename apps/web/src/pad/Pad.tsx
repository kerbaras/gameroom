import { useEffect, useRef, useState } from 'react';
import { useLiveBuild } from '../build';
import { gameById } from '../catalog';
import { NAME_MAX, cleanName, clipName } from '@tapup/shared/protocol';
import { AvatarSprite } from '@tapup/engine/client/avatar';
import { serverNow } from '@tapup/engine/client/clock';
import { useGameUi, useLoadedReport, usePreloadedGameUi } from '../games';
import { Logo } from '../Logo';
import { requestMotion } from '@tapup/engine/client/gestures';
import { storage } from '../storage';
import { useRoom } from '../useRoom';
import { standings } from '@tapup/shared/results';
import { Controller } from '@tapup/engine/Controller';
import type { PhoneView } from '@tapup/engine';
import { useZoomLock } from '../viewport';
import { EnterCode } from './EnterCode';
import { HoldButton } from './HoldButton';
import { Remote, focusedGame, useStarting, whyNot } from './Remote';
import { Wardrobe, storeAvatar, storedAvatar } from './Wardrobe';

const NAME = 'gameroom.name';
const UNSEEN_NAME = 'That name would not show on the TV. Use letters, numbers or emoji.';
const tokenKey = (code: string) => `gameroom.pad.${code}`;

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
  // Not on the join screen, where a reload would take the name being typed.
  useLiveBuild(status, room && seated && room.phase !== 'playing' ? room.phase : null);

  // The phone is drawn from the game's controls, which the catalog already has: only games that also draw a picture on it,
  // or work out its next screen, are fetched.
  const needsUi = (id: string | null | undefined) => {
    const { scene, ahead } = gameById(id ?? '') ?? {};
    return id && (scene || ahead) ? id : null;
  };
  const ui = useGameUi(room?.phase === 'playing' ? needsUi(room.gameId) : null);
  usePreloadedGameUi(needsUi(room?.focus));
  const launched = room?.phase === 'playing' ? room.gameId : null;
  useLoadedReport(link, status, launched, !needsUi(launched) || ui !== undefined);
  const starting = useStarting(room);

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
  const menu = (d: { action: 'focus' | 'start'; gameId: string; level?: string } | { action: 'end' } | { action: 'lobby' }) =>
    link?.send({ t: 'menu', d });

  const seat = (
    <>
      <p className="room-tag">Room {code}</p>
      {notices}
      <div className="me" data-testid={isHost ? undefined : 'in'}>
        <AvatarSprite className="me__avatar" avatar={me.avatar} action="wave" play />
        <h1 className="in__title">You're in, {me.name}!</h1>
      </div>
    </>
  );

  /** The host can end a running game from any screen of it, also one they are only waiting on. */
  const end = isHost && (
    <HoldButton className="end" data-testid="end-game" aria-label="End game" onHeld={() => menu({ action: 'end' })}>
      Hold to end
    </HoldButton>
  );

  // Joined while a game runs: seated as in the lobby, where this phone waits next, and not in the game's colours.
  if (room!.phase === 'playing' && room!.sittingOut.includes(me.id)) {
    return (
      <main className="pad pad--in" style={style}>
        {end}
        {seat}
        <p className="in__sub">A game is running. You are in the next one.</p>
        <p className="in__count">
          {room!.players.length} of {room!.maxPlayers} players
        </p>
      </main>
    );
  }

  if (room!.phase === 'playing') {
    const ready = ui || !needsUi(room!.gameId);
    const controls = ready ? gameById(room!.gameId ?? '')?.controls : undefined;
    const send = (d: unknown) => link?.send({ t: 'input', d });
    return (
      <main className="pad pad--game" style={style}>
        {end}
        {controls && view !== null ? (
          <div className="pad__game" data-game={room!.gameId}>
            <Controller controls={controls} view={view as PhoneView} send={send} now={serverNow} Scene={ui?.Scene} Option={ui?.Option} ahead={ui?.ahead} />
          </div>
        ) : (
          // The TV names the game being started: a phone gives its player nothing to read, so they look up.
          <div className="pad__wait" data-testid="pad-starting">
            <AvatarSprite className="badge" avatar={me.avatar} action="idle" play />
          </div>
        )}
        {notices}
      </main>
    );
  }

  if (room!.phase === 'results') {
    const scores = room!.results ?? {};
    const locked = whyNot(room!, focusedGame(room!));
    const game = gameById(room!.gameId ?? '');
    const mine = standings({ scores, quit: room!.quit, teams: room!.teams, left: room!.leavers.map((p) => p.id), draws: game?.draws }).find((row) => row.players.includes(me.id));
    return (
      <main className="pad pad--in" style={style}>
        <p className="room-tag">{game?.name ?? 'Game'} results</p>
        {notices}
        {mine ? (
          <>
            <AvatarSprite className={mine.won ? 'badge badge--win' : 'badge'} avatar={me.avatar} action={mine.won ? 'win' : 'idle'} play />
            <h1 className="in__title">{mine.title}</h1>
            <p className="in__score">{mine.score}</p>
          </>
        ) : (
          <h1 className="in__title">Game over</h1>
        )}
        {isHost ? (
          <div className="actions">
            <HoldButton
              className="action"
              data-testid="action"
              disabled={offline || locked !== null || !!starting}
              onHeld={() => menu({ action: 'start', gameId: focusedGame(room!).id })}
            >
              {starting ? `Starting ${starting.name}…` : (locked ?? 'Play again')}
            </HoldButton>
            <HoldButton className="action action--quiet" data-testid="action" onHeld={() => menu({ action: 'lobby' })}>
              Home
            </HoldButton>
          </div>
        ) : (
          <p className="in__sub">The host picks what is next.</p>
        )}
      </main>
    );
  }

  return (
    <main className={`pad pad--in${isHost ? ' pad--remote' : ''}`} style={style}>
      {seat}
      {isHost ? (
        <>
          <p className="in__sub">You are the host. Pick the game on the TV.</p>
          <Remote
            room={room!}
            disabled={offline}
            starting={starting}
            onFocus={(gameId, level) => menu({ action: 'focus', gameId, level })}
            onStart={(gameId, level) => menu({ action: 'start', gameId, level })}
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
