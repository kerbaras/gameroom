import { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { GAMES, gameById } from '../../games';
import type { Player, RoomState } from '../../shared/protocol';
import { serverNow } from '../clock';
import { GAME_UI } from '../games';
import { storage } from '../storage';
import { useRoom } from '../useRoom';
import { Home } from './Home';

const TV_TOKEN = 'gameroom.tv';

function useQr(text: string | null): string | null {
  const [src, setSrc] = useState<string | null>(null);
  useEffect(() => {
    if (!text) return setSrc(null);
    let live = true;
    void QRCode.toDataURL(text, { margin: 1, width: 720, errorCorrectionLevel: 'M' }).then(
      (url) => live && setSrc(url),
    );
    return () => {
      live = false;
    };
  }, [text]);
  return src;
}

function Seat({ player, host }: { player?: Player; host: boolean }) {
  if (!player) return <li className="seat seat--empty" aria-hidden />;
  return (
    <li
      className={`seat${player.connected ? '' : ' seat--away'}`}
      style={{ '--player': player.color } as React.CSSProperties}
      data-testid="seat"
    >
      <span className="seat__glyph">{player.glyph}</span>
      <span className="seat__name">{player.name}</span>
      {host && <span className="seat__host">Host</span>}
    </li>
  );
}

/** What the room should do next, in words readable from the couch. */
function lobbyHint(room: RoomState | null): string {
  const players = room?.players ?? [];
  if (players.length === 0) return 'Waiting for players';
  const host = players.find((p) => p.id === room?.hostId)?.name ?? 'Host';
  const needed = Math.min(...GAMES.map((g) => g.minPlayers)) - players.filter((p) => p.connected).length;
  if (needed > 0) return `${needed} more player${needed === 1 ? '' : 's'} needed to start`;
  return `${host}, swipe on your phone to choose a game, tap to start.`;
}

function Results({ room }: { room: RoomState }) {
  const scores = room.results ?? {};
  const ranked = room.players.filter((p) => p.id in scores).sort((a, b) => scores[b.id]! - scores[a.id]!);
  const host = room.players.find((p) => p.id === room.hostId)?.name ?? 'Host';
  return (
    <section className="results" data-testid="results">
      <h2 className="results__title">{gameById(room.gameId ?? '')?.name ?? 'Game'} results</h2>
      <ol className="results__list">
        {ranked.map((p, i) => (
          <li key={p.id} style={{ '--player': p.color } as React.CSSProperties} data-testid="result">
            <span className="results__rank">{i + 1}</span>
            <span className="results__name">
              {p.glyph} {p.name}
            </span>
            <span className="results__score">{scores[p.id]}</span>
          </li>
        ))}
      </ol>
      <p className="tv__hint">{host}, pick what is next on your phone.</p>
    </section>
  );
}

export function Tv() {
  const { room: lastRoom, welcome, error, status, transport, view } = useRoom((link) =>
    link.send({ t: 'tv.hello', d: { tvToken: storage.get(TV_TOKEN) } }),
  );

  useEffect(() => {
    if (welcome?.role === 'tv') storage.set(TV_TOKEN, welcome.token);
  }, [welcome]);

  // A refused TV has no room, whatever it showed before: its old code can no longer be joined.
  const busy = error === 'server_busy';
  const room = busy ? null : lastRoom;
  const code = room?.code ?? null;
  const joinUrl = code ? `${location.origin}/j/${code}` : null;
  const qr = useQr(joinUrl);
  const players = room?.players ?? [];
  const seats = Array.from({ length: room?.maxPlayers ?? 8 }, (_, i) => players[i]);

  const Game = room?.phase === 'playing' && view !== null ? GAME_UI[room.gameId ?? '']?.Tv : undefined;

  // A running game owns the whole screen: nothing of the console is drawn around it.
  if (Game) {
    return (
      <main className="stage" data-game={room!.gameId} data-testid="stage">
        <Game view={view} players={players} now={serverNow} />
      </main>
    );
  }

  const home = !busy && players.length > 0 && room?.phase !== 'playing' && room?.phase !== 'results';

  return (
    <main className={`tv${home ? ' tv--home' : ''}`}>
      <header className="tv__bar">
        <h1 className="brand">
          Game<span>Room</span>
        </h1>
        <p className={`link link--${status}`} data-testid="link">
          {status === 'open' ? `Connected · ${transport}` : 'Connecting…'}
        </p>
      </header>

      {busy && (
        <p className="tv__hint" role="alert">
          GameRoom is full right now. Reload this page in a minute.
        </p>
      )}
      {room?.phase === 'results' && <Results room={room} />}
      {!busy && room?.phase !== 'playing' && room?.phase !== 'results' && (
        <>
          <section className="tv__join">
            <div className="qr">{qr && <img src={qr} alt={`QR code to join room ${code}`} data-testid="qr" data-url={joinUrl} />}</div>
            <div className="tv__how">
              <p className="tv__step">Scan to join with your phone</p>
              <p className="tv__or">or open</p>
              <p className="tv__url">
                {location.host}
                <b>/j</b>
              </p>
              <p className="tv__or">and enter the room code</p>
              <p className="code" data-testid="code" aria-label={`Room code ${code ?? ''}`}>
                {(code ?? '····').split('').map((ch, i) => (
                  <span key={i}>{ch}</span>
                ))}
              </p>
            </div>
          </section>

          {home && <Home room={room!} />}

          <section className="tv__players">
            <h2>
              {players.length === 0 ? 'Waiting for players' : `${players.length} of ${seats.length} players in`}
            </h2>
            {players.length > 0 && (
              <p className="tv__hint" data-testid="hint">
                {lobbyHint(room)}
              </p>
            )}
            <ul className="seats">
              {seats.map((p, i) => (
                <Seat key={p?.id ?? `empty-${i}`} player={p} host={p?.id === room?.hostId} />
              ))}
            </ul>
          </section>
        </>
      )}
    </main>
  );
}
