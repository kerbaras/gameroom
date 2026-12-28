import { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import type { Player } from '../../shared/protocol';
import { storage } from '../storage';
import { useRoom } from '../useRoom';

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

export function Tv() {
  const { room, welcome, status, transport } = useRoom((link) =>
    link.send({ t: 'tv.hello', d: { tvToken: storage.get(TV_TOKEN) } }),
  );

  useEffect(() => {
    if (welcome?.role === 'tv') storage.set(TV_TOKEN, welcome.token);
  }, [welcome]);

  const code = room?.code ?? null;
  const joinUrl = code ? `${location.origin}/j/${code}` : null;
  const qr = useQr(joinUrl);
  const players = room?.players ?? [];
  const seats = Array.from({ length: room?.maxPlayers ?? 8 }, (_, i) => players[i]);

  return (
    <main className="tv">
      <header className="tv__bar">
        <h1 className="brand">
          Game<span>Room</span>
        </h1>
        <p className={`link link--${status}`} data-testid="link">
          {status === 'open' ? `Connected · ${transport}` : 'Connecting…'}
        </p>
      </header>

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

      <section className="tv__players">
        <h2>
          {players.length === 0
            ? 'Waiting for players'
            : `${players.length} of ${seats.length} players in`}
        </h2>
        <ul className="seats">
          {seats.map((p, i) => (
            <Seat key={p?.id ?? `empty-${i}`} player={p} host={p?.id === room?.hostId} />
          ))}
        </ul>
      </section>
    </main>
  );
}
