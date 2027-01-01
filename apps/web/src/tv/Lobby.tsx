import { Fragment, useEffect, useLayoutEffect, useRef, useState } from 'react';
import QRCode from 'qrcode';
import { GAMES } from '../catalog';
import type { Player, RoomState } from '@tapup/shared/protocol';
import { AvatarSprite } from '@tapup/engine/client/avatar';
import { storage } from '../storage';
import { joinPath } from '../site';
import { Home } from './Home';

const LAST_CODE = 'gameroom.tv.code';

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

/** The code of the room this TV showed before, when the server gave it a different one. */
function useReplacedRoom(code: string | null): string | null {
  const [replaced, setReplaced] = useState<string | null>(null);
  useEffect(() => {
    if (!code) return;
    const last = storage.get(LAST_CODE);
    if (last && last !== code) setReplaced(last);
    storage.set(LAST_CODE, code);
  }, [code]);
  return replaced;
}

/** False until the console's web fonts are in: text measured before that has the fallback font's widths. */
export function useFontsReady(): boolean {
  const [ready, setReady] = useState(false);
  useEffect(() => {
    void document.fonts.ready.then(() => setReady(true));
  }, []);
  return ready;
}

/** Below this share of its full size a name wraps between its words instead of shrinking further. */
const NAME_MIN_SCALE = 0.75;

/**
 * A name is never cut, and a word is never broken: one too wide for its seat shrinks to fit, down to a floor,
 * then wraps between its words, and shrinks past the floor only when a single word is still too wide.
 */
function SeatName({ name }: { name: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  const fonts = useFontsReady();
  // Refit when the room next to the name changes too: a tag arriving, or its font.
  useLayoutEffect(() => {
    const el = ref.current;
    const text = el?.firstElementChild as HTMLElement | null;
    if (!el || !text) return;
    const fit = () => {
      el.classList.remove('seat__name--wrap');
      text.style.maxWidth = '';
      // The room for the text is the card inside its padding.
      const style = getComputedStyle(el);
      const room = el.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
      // Glyph widths round to whole pixels, so text does not shrink exactly with its size: measure again.
      const shrink = (from: number, floor: number) => {
        let scale = from;
        for (let pass = 0; pass < 8; pass++) {
          el.style.setProperty('--fit', String(Math.max(scale, floor)));
          const width = Math.max(text.offsetWidth, text.scrollWidth);
          if (width <= room || scale < floor) break;
          scale *= room / width;
        }
        return scale >= floor;
      };
      if (shrink(1, NAME_MIN_SCALE)) return;
      el.classList.add('seat__name--wrap');
      shrink(NAME_MIN_SCALE, 0);
      // Even lines, not a full one and a short one: the narrowest the text can be without taking another line.
      const height = text.offsetHeight;
      let narrow = 0;
      let wide = room;
      while (wide - narrow > 1) {
        const width = (narrow + wide) / 2;
        text.style.maxWidth = `${width}px`;
        if (text.offsetHeight > height || text.scrollWidth > text.clientWidth) narrow = width;
        else wide = width;
      }
      text.style.maxWidth = `${wide}px`;
    };
    const watcher = new ResizeObserver(fit);
    watcher.observe(el);
    return () => watcher.disconnect();
  }, [name, fonts]);
  return (
    <span className="seat__name" ref={ref}>
      <span>{name}</span>
    </span>
  );
}

function Seat({ player, host }: { player?: Player; host: boolean }) {
  if (!player) return <li className="seat seat--empty" aria-hidden />;
  const away = !player.connected;
  return (
    <li
      className={`seat${away ? ' seat--away' : ''}`}
      style={{ '--player': player.color } as React.CSSProperties}
      data-testid="seat"
    >
      <AvatarSprite className="seat__avatar" avatar={player.avatar} action={away ? 'sleep' : 'idle'} play label="" />
      <SeatName name={player.name} />
      {away ? <span className="seat__tag seat__tag--away">Away</span> : host && <span className="seat__tag">Host</span>}
    </li>
  );
}

/** What the room should do next, in words readable from the couch. */
function lobbyHint(room: RoomState): string {
  const host = room.players.find((p) => p.id === room.hostId);
  if (!host) return 'Waiting for players';
  if (!host.connected) return `Waiting for ${host.name} to reconnect`;
  const needed = Math.min(...GAMES.map((g) => g.minPlayers)) - room.players.filter((p) => p.connected).length;
  if (needed > 0) return `${needed} more player${needed === 1 ? '' : 's'} needed to start`;
  return `${host.name}, swipe on your phone to pick a game`;
}

/** The typed-join address, with a break allowed after each dot so a long host never splits inside a label. */
function JoinAddress() {
  return (
    <span className="tv__url" data-testid="join-address">
      {location.host.split('.').map((label, i) => (
        <Fragment key={i}>
          {i > 0 && (
            <>
              .<wbr />
            </>
          )}
          <span className="tv__label">{label}</span>
        </Fragment>
      ))}
      <b>{joinPath()}</b>
    </span>
  );
}

/** How to get into the room: the QR code, the typed address and the room code. */
export function Join({ room }: { room: RoomState | null }) {
  const code = room?.code ?? null;
  const joinUrl = code ? location.origin + joinPath(code) : null;
  const qr = useQr(joinUrl);
  const seats = room?.maxPlayers ?? 8;
  const full = (room?.players.length ?? 0) >= seats;
  return (
    <section className={`tv__join${full ? ' tv__join--full' : ''}`}>
      <div className="qr">{qr && <img src={qr} alt={`QR code to join room ${code}`} data-testid="qr" data-url={joinUrl} />}</div>
      <div className="tv__how">
        {full ? (
          <>
            <p className="tv__step" data-testid="join-step">
              Room full
            </p>
            <p className="tv__or">All {seats} seats are taken.</p>
            <p className="tv__or">Lost your seat? Scan again to get it back.</p>
          </>
        ) : (
          <>
            <p className="tv__step" data-testid="join-step">
              Scan to join with your phone
            </p>
            <p className="tv__or">
              or open <JoinAddress />
            </p>
            <p className="tv__or">and enter the room code</p>
          </>
        )}
        <p className="code" data-testid="code" aria-label={`Room code ${code ?? ''}`}>
          {(code ?? '····').split('').map((ch, i) => (
            <span key={i}>{ch}</span>
          ))}
        </p>
      </div>
    </section>
  );
}

export function Lobby({ room }: { room: RoomState | null }) {
  const code = room?.code ?? null;
  const replaced = useReplacedRoom(code);
  const players = room?.players ?? [];
  const seats = Array.from({ length: room?.maxPlayers ?? 8 }, (_, i) => players[i]);
  const present = players.filter((p) => p.connected).length;
  const away = players.length - present;

  // Once someone is in, the games take the middle of the screen and joining shrinks to a strip.
  const home = room !== null && players.length > 0;

  return (
    <div className={`lobby${home ? ' lobby--home' : ''}`}>
      <Join room={room} />

      {home && <Home room={room} />}

      <section className="tv__players">
        <header className="tv__status">
          {replaced && players.length === 0 ? (
            <p className="tv__hint tv__hint--alert" role="status" data-testid="new-room">
              Room {replaced} has closed. This is a new room: scan again to join.
            </p>
          ) : (
            <p className={`tv__hint${players.length === 0 ? ' tv__hint--quiet' : ''}`} data-testid="hint">
              {room ? lobbyHint(room) : 'Waiting for players'}
            </p>
          )}
          {players.length > 0 && (
            <h2 data-testid="count">
              {present} of {seats.length} players in
              {away > 0 && <span className="tv__away"> · {away} away</span>}
            </h2>
          )}
        </header>
        <ul className="seats">
          {seats.map((p, i) => (
            <Seat key={p?.id ?? `empty-${i}`} player={p} host={p?.id === room?.hostId} />
          ))}
        </ul>
      </section>
    </div>
  );
}
