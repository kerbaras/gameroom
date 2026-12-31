import { afterEach, describe, expect, it, vi } from 'vitest';
import { LAUNCH_MS, LOAD_CAP_MS, type ServerMsg } from '@tapup/shared/protocol';
import { GAMES } from '@tapup/games';
import { Hub, RESUME_GRACE_MS, type Conn } from './hub';
import { HOST_GRACE_MS, RoomStore, SEAT_GRACE_MS } from './rooms';

function fakeConn() {
  const sent: ServerMsg[] = [];
  const conn: Conn = { transport: 'ws', send: (msg) => void sent.push(msg), close: () => {} };
  const last = <T extends ServerMsg['t']>(t: T) =>
    sent.filter((m): m is Extract<ServerMsg, { t: T }> => m.t === t).at(-1);
  return { conn, sent, last };
}

function setup() {
  const store = new RoomStore();
  const hub = new Hub(store);
  const tv = fakeConn();
  hub.handle(tv.conn, { t: 'tv.hello', d: { levels: true } });
  return { store, hub, tv, code: tv.last('welcome')!.d.code };
}

describe('Hub', () => {
  it('keeps one room for a TV connection that says hello again', () => {
    const { store, hub, tv, code } = setup();
    for (let i = 0; i < 50; i++) hub.handle(tv.conn, { t: 'tv.hello', d: {} });
    expect(store.size).toBe(1);
    expect(tv.last('welcome')!.d.code).toBe(code);
  });

  it('seats a phone once when Join is sent twice on one connection', () => {
    const { hub, tv, code } = setup();
    const phone = fakeConn();
    hub.handle(phone.conn, { t: 'pad.hello', d: { code, name: 'Ann' } });
    const first = phone.last('welcome')!.d;
    hub.handle(phone.conn, { t: 'pad.hello', d: { code, name: 'Ann' } });

    const room = tv.last('room')!.d;
    expect(room.players.map((p) => p.name)).toEqual(['Ann']);
    expect(room.players[0]!.connected).toBe(true);
    expect(room.hostId).toBe(first.playerId);
    expect(phone.last('welcome')!.d).toEqual(first);
  });

  it('tells a replaced phone that another tab took its seat, and keeps the seat', () => {
    const { hub, tv, code } = setup();
    const older = fakeConn();
    const closed = vi.spyOn(older.conn, 'close');
    hub.handle(older.conn, { t: 'pad.hello', d: { code, name: 'Ann' } });
    const { token: playerToken, playerId } = older.last('welcome')!.d;

    const newer = fakeConn();
    hub.handle(newer.conn, { t: 'pad.hello', d: { code, playerToken } });

    expect(older.last('error')?.d.code).toBe('replaced');
    expect(closed).toHaveBeenCalledOnce();
    expect(newer.last('welcome')!.d.playerId).toBe(playerId);
    expect(newer.last('error')).toBeUndefined();
    hub.disconnected(older.conn);
    expect(tv.last('room')!.d.players.map((p) => [p.name, p.connected])).toEqual([['Ann', true]]);
  });

  it('tells a replaced TV that another tab took its room', () => {
    const { hub, tv, code } = setup();
    const newer = fakeConn();
    hub.handle(newer.conn, { t: 'tv.hello', d: { tvToken: tv.last('welcome')!.d.token } });

    expect(tv.last('error')?.d.code).toBe('replaced');
    expect(newer.last('welcome')!.d.code).toBe(code);
  });

  it('shows the TV a look changed in the lobby, and keeps it fixed while a game runs', () => {
    vi.useFakeTimers();
    const { hub, tv, code } = setup();
    const phones = ['Ann', 'Bob'].map((name) => {
      const phone = fakeConn();
      hub.handle(phone.conn, { t: 'pad.hello', d: { code, name, avatar: { animal: 0, color: 0, outfit: 0, accessory: 0 } } });
      return phone;
    });
    const look = { animal: 5, color: 4, outfit: 1, accessory: 2 };
    hub.handle(phones[1]!.conn, { t: 'pad.look', d: { avatar: look } });
    expect(tv.last('room')!.d.players[1]!.avatar).toEqual(look);

    hub.handle(phones[0]!.conn, { t: 'menu', d: { action: 'start', gameId: 'count-up' } });
    hub.handle(phones[1]!.conn, { t: 'pad.look', d: { avatar: { ...look, animal: 6 } } });
    expect(tv.last('room')!.d.phase).toBe('playing');
    expect(tv.last('room')!.d.players[1]!.avatar).toEqual(look);
    vi.useRealTimers();
  });

  it('does not let one connection fill a room', () => {
    const { hub, tv, code } = setup();
    const flood = fakeConn();
    for (let i = 0; i < 8; i++) hub.handle(flood.conn, { t: 'pad.hello', d: { code, name: `Bot${i}` } });
    expect(tv.last('room')!.d.players).toHaveLength(1);

    const real = fakeConn();
    hub.handle(real.conn, { t: 'pad.hello', d: { code, name: 'Real' } });
    expect(real.last('error')).toBeUndefined();
    expect(tv.last('room')!.d.players.map((p) => p.name)).toEqual(['Bot0', 'Real']);
  });

  it('refuses a new TV with a clear error when the server holds its room limit', () => {
    const store = new RoomStore({ maxRooms: 3 });
    const hub = new Hub(store);
    for (let i = 0; i < 3; i++) hub.handle(fakeConn().conn, { t: 'tv.hello', d: {} });
    const late = fakeConn();
    hub.handle(late.conn, { t: 'tv.hello', d: {} });
    expect(store.size).toBe(3);
    expect(late.last('error')!.d.code).toBe('server_busy');
    expect(late.last('welcome')).toBeUndefined();
  });

  it('does not let a connection open more rooms by switching between TV and phone', () => {
    const { store, hub, tv, code } = setup();
    for (let i = 0; i < 20; i++) {
      hub.handle(tv.conn, { t: 'pad.hello', d: { code, name: 'Ann' } });
      hub.handle(tv.conn, { t: 'tv.hello', d: { levels: true } });
    }
    expect(store.size).toBe(1);
    expect(tv.last('room')!.d.players).toEqual([]);
  });

  it('moves the home selection for the host only, and only to a real game', () => {
    const { hub, tv, code } = setup();
    const host = fakeConn();
    const guest = fakeConn();
    hub.handle(host.conn, { t: 'pad.hello', d: { code, name: 'Ann' } });
    hub.handle(guest.conn, { t: 'pad.hello', d: { code, name: 'Bob' } });
    expect(tv.last('room')!.d.focus).toBeNull();

    hub.handle(guest.conn, { t: 'menu', d: { action: 'focus', gameId: 'count-up' } });
    hub.handle(host.conn, { t: 'menu', d: { action: 'focus', gameId: 'no-such-game' } });
    expect(tv.last('room')!.d.focus).toBeNull();

    hub.handle(host.conn, { t: 'menu', d: { action: 'focus', gameId: 'count-up' } });
    expect(tv.last('room')!.d.focus).toBe('count-up');
  });
  it('plays a game on its first level once told the TV is behind, until a TV page says hello again', () => {
    vi.useFakeTimers();
    const { hub, tv, code } = setup();
    const host = fakeConn();
    const guest = fakeConn();
    hub.handle(host.conn, { t: 'pad.hello', d: { code, name: 'Ann' } });
    hub.handle(guest.conn, { t: 'pad.hello', d: { code, name: 'Bob' } });
    hub.handle(host.conn, { t: 'menu', d: { action: 'focus', gameId: 'updraft', level: 'quake' } });

    hub.firstLevels(code);
    hub.handle(host.conn, { t: 'menu', d: { action: 'start', gameId: 'updraft', level: 'quake' } });
    expect(tv.last('room')!.d).toMatchObject({ phase: 'playing', levels: {} });
    vi.advanceTimersByTime(LOAD_CAP_MS + 5_000);
    const course = (tv.last('view')!.d.v as { course: Array<{ half: number }> }).course;
    expect(course.filter((mark) => mark.half > 0)).toHaveLength(18);

    // The page that says hello next draws every level, and a game in play is left as it is.
    hub.handle(host.conn, { t: 'menu', d: { action: 'end' } });
    const reloaded = fakeConn();
    hub.handle(reloaded.conn, { t: 'tv.hello', d: { tvToken: tv.last('welcome')!.d.token, levels: true } });
    hub.handle(host.conn, { t: 'menu', d: { action: 'start', gameId: 'updraft', level: 'quake' } });
    hub.firstLevels(code);
    expect(reloaded.last('room')!.d).toMatchObject({ phase: 'playing', levels: { updraft: 'quake' } });
  });
  it('keeps a game on its first level while the TV is a page loaded before games had levels', () => {
    vi.useFakeTimers();
    const { hub, tv, code } = setup();
    const host = fakeConn();
    const guest = fakeConn();
    hub.handle(host.conn, { t: 'pad.hello', d: { code, name: 'Ann' } });
    hub.handle(guest.conn, { t: 'pad.hello', d: { code, name: 'Bob' } });
    hub.handle(host.conn, { t: 'menu', d: { action: 'focus', gameId: 'updraft', level: 'quake' } });
    expect(tv.last('room')!.d.levels).toEqual({ updraft: 'quake' });

    // The same room, taken over by a TV page from before the deploy: it draws every gate where the first level has it.
    const old = fakeConn();
    hub.handle(old.conn, { t: 'tv.hello', d: { tvToken: tv.last('welcome')!.d.token } });
    hub.handle(host.conn, { t: 'menu', d: { action: 'focus', gameId: 'updraft', level: 'narrows' } });
    expect(old.last('room')!.d.levels).toEqual({});
    hub.handle(host.conn, { t: 'menu', d: { action: 'start', gameId: 'updraft', level: 'quake' } });
    vi.advanceTimersByTime(LOAD_CAP_MS + 5_000);
    const course = (old.last('view')!.d.v as { course: Array<{ half: number; sway?: number }> }).course;
    expect(course.filter((mark) => mark.half > 0)).toHaveLength(18);
    expect(course.some((mark) => mark.sway)).toBe(false);

    // A reload brings the page that draws levels: the game goes on as it was, and the next one can be on any level.
    const reloaded = fakeConn();
    hub.handle(reloaded.conn, { t: 'tv.hello', d: { tvToken: tv.last('welcome')!.d.token, levels: true } });
    expect(reloaded.last('room')!.d).toMatchObject({ phase: 'playing', levels: {} });
    expect((reloaded.last('view')!.d.v as { course: unknown[] }).course).toEqual(course);
    hub.handle(host.conn, { t: 'menu', d: { action: 'end' } });
    hub.handle(host.conn, { t: 'menu', d: { action: 'focus', gameId: 'updraft', level: 'quake' } });
    expect(reloaded.last('room')!.d.levels).toEqual({ updraft: 'quake' });
  });
  it('ends a game on another level when a TV page loaded before games had levels takes the room over', () => {
    vi.useFakeTimers();
    const { hub, tv, code } = setup();
    const host = fakeConn();
    const guest = fakeConn();
    hub.handle(host.conn, { t: 'pad.hello', d: { code, name: 'Ann' } });
    hub.handle(guest.conn, { t: 'pad.hello', d: { code, name: 'Bob' } });
    const takeOver = () => {
      const old = fakeConn();
      hub.handle(old.conn, { t: 'tv.hello', d: { tvToken: tv.last('welcome')!.d.token } });
      return old.last('room')!.d;
    };

    hub.handle(host.conn, { t: 'menu', d: { action: 'start', gameId: 'updraft', level: 'quake' } });
    vi.advanceTimersByTime(LOAD_CAP_MS + 5_000);
    expect(takeOver()).toMatchObject({ phase: 'lobby', gameId: null, levels: {} });
    expect(hub.gameOf(code)).toBeUndefined();

    // A game on its first level is what that page draws, so it goes on.
    hub.handle(host.conn, { t: 'menu', d: { action: 'start', gameId: 'updraft' } });
    vi.advanceTimersByTime(LOAD_CAP_MS + 5_000);
    expect(takeOver()).toMatchObject({ phase: 'playing', gameId: 'updraft' });
    expect(hub.gameOf(code)).toBeDefined();
  });
  it('starts a game on its first level for a host phone that names none', () => {
    vi.useFakeTimers();
    const { hub, tv, code } = setup();
    const host = fakeConn();
    const guest = fakeConn();
    hub.handle(host.conn, { t: 'pad.hello', d: { code, name: 'Ann' } });
    hub.handle(guest.conn, { t: 'pad.hello', d: { code, name: 'Bob' } });
    // A phone page from before games had levels sends none, with a focus or a start.
    hub.handle(host.conn, { t: 'menu', d: { action: 'focus', gameId: 'updraft' } });
    hub.handle(host.conn, { t: 'menu', d: { action: 'start', gameId: 'updraft' } });
    vi.advanceTimersByTime(LOAD_CAP_MS + 5_000);
    expect(tv.last('room')!.d).toMatchObject({ phase: 'playing', levels: {} });
    const { course } = tv.last('view')!.d.v as { course: Array<{ half: number; sway?: number }> };
    expect(course.filter((mark) => mark.half > 0)).toHaveLength(18);
    expect(course.some((mark) => mark.sway)).toBe(false);
  });
  it('picks a level of a game for the host, remembers it per game, and starts the game on it', () => {
    vi.useFakeTimers();
    const { hub, tv, code } = setup();
    const host = fakeConn();
    const guest = fakeConn();
    hub.handle(host.conn, { t: 'pad.hello', d: { code, name: 'Ann' } });
    hub.handle(guest.conn, { t: 'pad.hello', d: { code, name: 'Bob' } });
    const room = () => tv.last('room')!.d;

    hub.handle(host.conn, { t: 'menu', d: { action: 'focus', gameId: 'updraft' } });
    expect(room()).toMatchObject({ focus: 'updraft', levels: {} });
    // Not the host's to pick, not a level of this game, and a game that has none.
    hub.handle(guest.conn, { t: 'menu', d: { action: 'focus', gameId: 'updraft', level: 'quake' } });
    hub.handle(host.conn, { t: 'menu', d: { action: 'focus', gameId: 'updraft', level: 'no-such-level' } });
    expect(room().levels).toEqual({});
    hub.handle(host.conn, { t: 'menu', d: { action: 'focus', gameId: 'count-up', level: 'quake' } });
    expect(room()).toMatchObject({ focus: 'count-up', levels: {} });

    hub.handle(host.conn, { t: 'menu', d: { action: 'focus', gameId: 'updraft', level: 'narrows' } });
    expect(room()).toMatchObject({ focus: 'updraft', levels: { updraft: 'narrows' } });
    // Moving away and back keeps the level.
    hub.handle(host.conn, { t: 'menu', d: { action: 'focus', gameId: 'count-up' } });
    hub.handle(host.conn, { t: 'menu', d: { action: 'focus', gameId: 'updraft' } });
    expect(room()).toMatchObject({ focus: 'updraft', levels: { updraft: 'narrows' } });

    hub.handle(host.conn, { t: 'menu', d: { action: 'start', gameId: 'updraft', level: 'quake' } });
    expect(room()).toMatchObject({ phase: 'playing', gameId: 'updraft', levels: { updraft: 'quake' } });
    vi.advanceTimersByTime(LOAD_CAP_MS);
    const { course } = tv.last('view')!.d.v as { course: Array<{ half: number; sway?: number }> };
    expect(course.filter((mark) => mark.half > 0)).toHaveLength(26);
    expect(course.some((mark) => mark.sway)).toBe(true);
    vi.useRealTimers();
  });

  describe('when the host disconnects', () => {
    afterEach(() => vi.useRealTimers());

    function room2() {
      vi.useFakeTimers();
      const { hub, tv, code } = setup();
      const host = fakeConn();
      const guest = fakeConn();
      hub.handle(host.conn, { t: 'pad.hello', d: { code, name: 'Ann' } });
      hub.handle(guest.conn, { t: 'pad.hello', d: { code, name: 'Bob' } });
      const ids = { host: host.last('welcome')!.d.playerId, guest: guest.last('welcome')!.d.playerId };
      return { hub, tv, code, host, guest, ids, token: host.last('welcome')!.d.token };
    }

    it('lets the next player end the game a few seconds later', () => {
      const { hub, tv, host, guest, ids } = room2();
      hub.handle(host.conn, { t: 'menu', d: { action: 'start', gameId: 'count-up' } });
      vi.advanceTimersByTime(LAUNCH_MS);
      hub.disconnected(host.conn);

      hub.handle(guest.conn, { t: 'menu', d: { action: 'end' } });
      expect(tv.last('room')!.d).toMatchObject({ phase: 'playing', hostId: ids.host });

      vi.advanceTimersByTime(HOST_GRACE_MS);
      expect(tv.last('room')!.d.hostId).toBe(ids.guest);
      expect(guest.last('room')!.d.hostId).toBe(ids.guest);
      hub.handle(guest.conn, { t: 'menu', d: { action: 'end' } });
      expect(tv.last('room')!.d.phase).toBe('lobby');
    });

    it('still hands the room on when the timer fires before the grace is over', () => {
      vi.useFakeTimers();
      let lag = 1;
      const store = new RoomStore({ now: () => Date.now() - lag });
      const hub = new Hub(store);
      const tv = fakeConn();
      hub.handle(tv.conn, { t: 'tv.hello', d: { levels: true } });
      const code = tv.last('welcome')!.d.code;
      const host = fakeConn();
      const guest = fakeConn();
      hub.handle(host.conn, { t: 'pad.hello', d: { code, name: 'Ann' } });
      hub.handle(guest.conn, { t: 'pad.hello', d: { code, name: 'Bob' } });
      lag = 0;
      hub.disconnected(host.conn);
      lag = 1;
      vi.advanceTimersByTime(HOST_GRACE_MS);
      expect(tv.last('room')!.d.hostId).toBe(host.last('welcome')!.d.playerId);
      vi.advanceTimersByTime(1);
      expect(tv.last('room')!.d.hostId).toBe(guest.last('welcome')!.d.playerId);
    });

    it('keeps the host who reconnects in time, and returns the room to one who comes back later', () => {
      const { hub, tv, code, host, ids, token } = room2();
      hub.disconnected(host.conn);
      vi.advanceTimersByTime(HOST_GRACE_MS - 1);
      const again = fakeConn();
      hub.handle(again.conn, { t: 'pad.hello', d: { code, playerToken: token } });
      vi.advanceTimersByTime(HOST_GRACE_MS);
      expect(tv.last('room')!.d.hostId).toBe(ids.host);

      hub.disconnected(again.conn);
      vi.advanceTimersByTime(HOST_GRACE_MS);
      expect(tv.last('room')!.d.hostId).toBe(ids.guest);
      hub.handle(fakeConn().conn, { t: 'pad.hello', d: { code, playerToken: token } });
      expect(tv.last('room')!.d.hostId).toBe(ids.host);
    });
  });

  describe('launching a game', () => {
    afterEach(() => vi.useRealTimers());

    function launch() {
      vi.useFakeTimers();
      const { hub, tv, code } = setup();
      const host = fakeConn();
      const guest = fakeConn();
      hub.handle(host.conn, { t: 'pad.hello', d: { code, name: 'Ann' } });
      hub.handle(guest.conn, { t: 'pad.hello', d: { code, name: 'Bob' } });
      hub.handle(host.conn, { t: 'menu', d: { action: 'start', gameId: 'count-up' } });
      return { hub, tv, host, guest, code };
    }

    const loaded = (hub: Hub, ...screens: ReturnType<typeof fakeConn>[]) => {
      for (const screen of screens) hub.handle(screen.conn, { t: 'loaded', d: { gameId: 'count-up' } });
    };

    it('begins the game only once the TV has had time to name it', () => {
      const { hub, tv, host, guest } = launch();
      expect(tv.last('room')!.d).toMatchObject({ phase: 'playing', gameId: 'count-up' });
      loaded(hub, tv, host, guest);
      vi.advanceTimersByTime(LAUNCH_MS - 1);
      expect(tv.last('view')).toBeUndefined();
      expect(host.last('view')).toBeUndefined();
      vi.advanceTimersByTime(1);
      expect(tv.last('view')).toBeDefined();
      expect(host.last('view')).toBeDefined();
    });

    it('waits for a phone that is still loading the game, and begins the moment it has it', () => {
      const { hub, tv, host, guest } = launch();
      loaded(hub, tv, host);
      vi.advanceTimersByTime(LAUNCH_MS + 2_000);
      expect(tv.last('view')).toBeUndefined();
      loaded(hub, guest);
      expect(tv.last('view')).toBeDefined();
      expect(guest.last('view')).toBeDefined();
    });

    it('waits for the TV as it does for a phone', () => {
      const { hub, tv, host, guest } = launch();
      loaded(hub, host, guest);
      vi.advanceTimersByTime(LAUNCH_MS + 2_000);
      expect(host.last('view')).toBeUndefined();
      loaded(hub, tv);
      expect(host.last('view')).toBeDefined();
    });

    it('begins anyway after the cap, so a phone that never loads cannot hold the room', () => {
      const { hub, tv, host } = launch();
      loaded(hub, tv, host);
      vi.advanceTimersByTime(LOAD_CAP_MS - 1);
      expect(tv.last('view')).toBeUndefined();
      vi.advanceTimersByTime(1);
      expect(tv.last('view')).toBeDefined();
    });

    it('deals in a player who reloads while the game is being named, and one who joins before it begins', () => {
      const { hub, tv, host, guest, code } = launch();
      const reloaded = fakeConn();
      hub.handle(reloaded.conn, { t: 'pad.hello', d: { code, playerToken: guest.last('welcome')!.d.token } });
      hub.handle(fakeConn().conn, { t: 'pad.hello', d: { code, name: 'Cat' } });
      expect(tv.last('room')!.d.sittingOut).toEqual([]);

      vi.advanceTimersByTime(LOAD_CAP_MS);
      expect(reloaded.last('view')).toBeDefined();
      hub.disconnected(host.conn);
      expect(tv.last('room')!.d).toMatchObject({ phase: 'playing', sittingOut: [] });
    });

    it('sits out a player who joins once the game has begun, until the next one', () => {
      const { hub, tv, host, guest, code } = launch();
      loaded(hub, tv, host, guest);
      vi.advanceTimersByTime(LAUNCH_MS);
      const late = fakeConn();
      hub.handle(late.conn, { t: 'pad.hello', d: { code, name: 'Cat' } });
      const { playerId, token } = late.last('welcome')!.d;
      expect(tv.last('room')!.d.sittingOut).toEqual([playerId]);

      const reloaded = fakeConn();
      hub.handle(reloaded.conn, { t: 'pad.hello', d: { code, playerToken: token } });
      expect(reloaded.last('room')!.d.sittingOut).toEqual([playerId]);

      hub.handle(host.conn, { t: 'menu', d: { action: 'end' } });
      expect(tv.last('room')!.d).toMatchObject({ phase: 'lobby', sittingOut: [] });
    });

    it('stops waiting for a phone that drops while the others have the game', () => {
      vi.useFakeTimers();
      const { hub, tv, code } = setup();
      const [host, guest, slow] = ['Ann', 'Bob', 'Cat'].map((name) => {
        const phone = fakeConn();
        hub.handle(phone.conn, { t: 'pad.hello', d: { code, name } });
        return phone;
      }) as [ReturnType<typeof fakeConn>, ReturnType<typeof fakeConn>, ReturnType<typeof fakeConn>];
      hub.handle(host.conn, { t: 'menu', d: { action: 'start', gameId: 'count-up' } });
      loaded(hub, tv, host, guest);
      vi.advanceTimersByTime(LAUNCH_MS);
      expect(tv.last('view')).toBeUndefined();
      hub.disconnected(slow.conn);
      expect(tv.last('view')).toBeDefined();
    });

    it('ignores a screen that reports another game than the one being launched', () => {
      const { hub, tv, host, guest } = launch();
      loaded(hub, tv, host);
      hub.handle(guest.conn, { t: 'loaded', d: { gameId: 'heist' } });
      vi.advanceTimersByTime(LAUNCH_MS);
      expect(tv.last('view')).toBeUndefined();
    });

    it('does not begin a game the host ended while it was being named', () => {
      const { hub, tv, host } = launch();
      hub.handle(host.conn, { t: 'menu', d: { action: 'end' } });
      vi.advanceTimersByTime(LAUNCH_MS);
      expect(tv.last('room')!.d.phase).toBe('lobby');
      expect(tv.last('view')).toBeUndefined();
    });

    it('lets go of what a phone was holding when it drops, and plays on when it is back', () => {
      vi.useFakeTimers();
      const { hub, tv, code } = setup();
      const [ann, bob] = ['Ann', 'Bob'].map((name) => {
        const phone = fakeConn();
        hub.handle(phone.conn, { t: 'pad.hello', d: { code, name } });
        return phone;
      }) as [ReturnType<typeof fakeConn>, ReturnType<typeof fakeConn>];
      hub.handle(ann.conn, { t: 'menu', d: { action: 'start', gameId: 'updraft' } });
      vi.advanceTimersByTime(LOAD_CAP_MS);
      const bobId = bob.last('welcome')!.d.playerId!;
      const holding = () => (tv.last('view')!.d.v as { flyers: Record<string, { hold: boolean }> }).flyers[bobId]!.hold;

      hub.handle(bob.conn, { t: 'input', d: { control: 'climb', value: true, at: 1 } });
      expect(holding()).toBe(true);
      hub.disconnected(bob.conn);
      expect(tv.last('room')!.d.players[1]!.connected).toBe(false);
      expect(holding()).toBe(false);

      const again = fakeConn();
      hub.handle(again.conn, { t: 'pad.hello', d: { code, playerToken: bob.last('welcome')!.d.token } });
      expect(tv.last('room')!.d.players[1]!.connected).toBe(true);
      expect((again.last('view')!.d.v as { held: string[] }).held).toEqual([]);
      hub.handle(again.conn, { t: 'input', d: { control: 'climb', value: true, at: 2 } });
      expect(holding()).toBe(true);
    });

    it('goes back to the home screen when too few players are left to begin', () => {
      const { hub, tv, guest } = launch();
      hub.handle(guest.conn, { t: 'pad.hello', d: { code: 'ZZZZ', name: 'Bob' } });
      vi.advanceTimersByTime(LOAD_CAP_MS);
      expect(tv.last('room')!.d.phase).toBe('lobby');
      expect(tv.last('view')).toBeUndefined();
    });

    it('deals in a seated player whose phone is offline, and catches the phone up when it is back', () => {
      vi.useFakeTimers();
      const { hub, tv, code } = setup();
      const host = fakeConn();
      const guest = fakeConn();
      const away = fakeConn();
      for (const [phone, name] of [[host, 'Ann'], [guest, 'Bob'], [away, 'Cat']] as const) {
        hub.handle(phone.conn, { t: 'pad.hello', d: { code, name } });
      }
      const { playerId, token } = away.last('welcome')!.d as { playerId: string; token: string };
      hub.disconnected(away.conn);
      expect(tv.last('room')!.d.players.map((p) => p.connected)).toEqual([true, true, false]);

      hub.handle(host.conn, { t: 'menu', d: { action: 'start', gameId: 'count-up' } });
      vi.advanceTimersByTime(LOAD_CAP_MS);
      expect(tv.last('view')!.d.v).toMatchObject({ taps: { [playerId]: 0 } });

      const back = fakeConn();
      hub.handle(back.conn, { t: 'pad.hello', d: { code, playerToken: token } });
      expect(back.last('welcome')!.d).toMatchObject({ playerId });
      expect(back.last('view')).toBeDefined();
    });

    it('does not start a game for fewer present players than it needs, whoever else holds a seat', () => {
      const { hub, tv, code } = setup();
      const host = fakeConn();
      const away = fakeConn();
      hub.handle(host.conn, { t: 'pad.hello', d: { code, name: 'Ann' } });
      hub.handle(away.conn, { t: 'pad.hello', d: { code, name: 'Bob' } });
      hub.disconnected(away.conn);
      hub.handle(host.conn, { t: 'menu', d: { action: 'start', gameId: 'tap-derby' } });
      expect(host.last('error')!.d.code).toBe('cannot_start');
      expect(tv.last('room')!.d.phase).toBe('lobby');
    });

    it('says beforehand whether it would take a start, without starting anything', () => {
      const { hub, tv, code } = setup();
      const host = fakeConn();
      const away = fakeConn();
      hub.handle(host.conn, { t: 'pad.hello', d: { code, name: 'Ann' } });
      hub.handle(away.conn, { t: 'pad.hello', d: { code, name: 'Bob' } });
      const start = { t: 'menu', d: { action: 'start', gameId: 'tap-derby' } };
      expect(hub.canStart(code, start)).toBe(true);
      expect(hub.canStart(code, { t: 'menu', d: { action: 'start', gameId: 'no-such-game' } })).toBe(false);
      expect(hub.canStart('NONE', start)).toBe(false);

      hub.disconnected(away.conn);
      expect(hub.canStart(code, start)).toBe(false);
      expect(tv.last('room')!.d.phase).toBe('lobby');

      const back = fakeConn();
      hub.handle(back.conn, { t: 'pad.hello', d: { code, playerToken: (away.last('welcome')!.d as { token: string }).token } });
      hub.handle(host.conn, start);
      expect(hub.canStart(code, start)).toBe(false);
    });

    it('tells every screen of a start that waits to begin, and when it waits no more', () => {
      const hub = new Hub(new RoomStore());
      const tv = fakeConn();
      const host = fakeConn();
      hub.handle(tv.conn, { t: 'tv.hello', d: {} });
      const code = tv.last('welcome')!.d.code;
      hub.handle(host.conn, { t: 'pad.hello', d: { code, name: 'Ann' } });
      expect(tv.last('room')!.d.starting).toBeNull();

      hub.setStarting(code, 'count-up');
      expect(tv.last('room')!.d).toMatchObject({ phase: 'lobby', starting: 'count-up' });
      expect(host.last('room')!.d.starting).toBe('count-up');

      // Saying the same again sends nothing.
      const sent = tv.sent.length;
      hub.setStarting(code, 'count-up');
      expect(tv.sent.length).toBe(sent);

      hub.setStarting(code, null);
      expect(tv.last('room')!.d.starting).toBeNull();
      expect(host.last('room')!.d.starting).toBeNull();

      // A game that does not exist is not passed on.
      hub.setStarting(code, 'count-up');
      hub.setStarting(code, 'no-such-game');
      expect(tv.last('room')!.d.starting).toBeNull();
    });
  });

  describe('a room everyone has left', () => {
    afterEach(() => vi.useRealTimers());

    /** Ann and Bob start Count Up, then both phones drop a moment into the game. */
    function abandon(seatGraceMs = SEAT_GRACE_MS) {
      vi.useFakeTimers();
      const store = new RoomStore({ seatGraceMs });
      const hub = new Hub(store);
      const tv = fakeConn();
      hub.handle(tv.conn, { t: 'tv.hello', d: { levels: true } });
      const code = tv.last('welcome')!.d.code;
      const phones = ['Ann', 'Bob'].map((name) => {
        const phone = fakeConn();
        hub.handle(phone.conn, { t: 'pad.hello', d: { code, name } });
        return phone;
      });
      hub.handle(phones[0]!.conn, { t: 'menu', d: { action: 'start', gameId: 'count-up' } });
      vi.advanceTimersByTime(LOAD_CAP_MS + 1_000);
      for (const phone of phones) hub.disconnected(phone.conn);
      return { hub, tv };
    }
    const views = (tv: ReturnType<typeof fakeConn>) => tv.sent.filter((m) => m.t === 'view').length;

    it('stops the game and returns to the lobby when the last seat expires mid game', () => {
      const { hub, tv } = abandon(2_000);
      expect(tv.last('room')!.d.phase).toBe('playing');

      vi.advanceTimersByTime(2_000);
      hub.sweep();
      expect(tv.last('room')!.d).toMatchObject({ phase: 'lobby', players: [], hostId: null, gameId: null, results: null });

      const sent = views(tv);
      vi.advanceTimersByTime(120_000);
      expect(views(tv)).toBe(sent);
      expect(tv.last('room')!.d.phase).toBe('lobby');
    });

    it('keeps the results up while seats are in their grace, then returns to the lobby', () => {
      const { hub, tv } = abandon();
      vi.advanceTimersByTime(SEAT_GRACE_MS - 2_000);
      hub.sweep();
      expect(tv.last('room')!.d.phase).toBe('results');
      expect(tv.last('room')!.d.players.map((p) => p.connected)).toEqual([false, false]);

      vi.advanceTimersByTime(2_000);
      hub.sweep();
      expect(tv.last('room')!.d).toMatchObject({ phase: 'lobby', players: [], results: null });
    });

    it('returns to the lobby when the last player moves to another room mid game', () => {
      vi.useFakeTimers();
      const { hub, tv, code } = setup();
      const other = fakeConn();
      hub.handle(other.conn, { t: 'tv.hello', d: {} });
      const phones = ['Ann', 'Bob'].map((name) => {
        const phone = fakeConn();
        hub.handle(phone.conn, { t: 'pad.hello', d: { code, name } });
        return phone;
      });
      hub.handle(phones[0]!.conn, { t: 'menu', d: { action: 'start', gameId: 'count-up' } });
      vi.advanceTimersByTime(LOAD_CAP_MS + 1_000);
      for (const phone of phones) {
        hub.handle(phone.conn, { t: 'pad.hello', d: { code: other.last('welcome')!.d.code, name: 'Ann' } });
      }
      expect(tv.last('room')!.d).toMatchObject({ phase: 'lobby', players: [], gameId: null });
    });
  });

  describe('the results', () => {
    afterEach(() => vi.useRealTimers());

    /** Ann, Bob and Cy play Count Up, or another game; Bob taps into the lead. */
    function played(seatGraceMs = SEAT_GRACE_MS, gameId = 'count-up') {
      vi.useFakeTimers();
      const store = new RoomStore({ seatGraceMs });
      const hub = new Hub(store);
      const tv = fakeConn();
      hub.handle(tv.conn, { t: 'tv.hello', d: { levels: true } });
      const code = tv.last('welcome')!.d.code;
      const [ann, bob] = ['Ann', 'Bob', 'Cy'].map((name) => {
        const phone = fakeConn();
        hub.handle(phone.conn, { t: 'pad.hello', d: { code, name } });
        return phone;
      });
      hub.handle(ann!.conn, { t: 'menu', d: { action: 'start', gameId } });
      vi.advanceTimersByTime(LOAD_CAP_MS + 4_000);
      hub.handle(bob!.conn, { t: 'input', d: { control: 'tap', value: 3, at: Date.now() }, n: 1 });
      return { hub, tv, ann: ann!, bob: bob!, bobId: bob!.last('welcome')!.d.playerId! };
    }
    const ranked = (tv: ReturnType<typeof fakeConn>) => {
      const { players, leavers, results } = tv.last('room')!.d;
      return [...players, ...leavers].map((p) => [p.name, results?.[p.id]]);
    };

    it('rank a player whose seat expired mid game, with the score they had', () => {
      const { hub, tv, bob, bobId } = played(2_000);
      hub.disconnected(bob.conn);
      vi.advanceTimersByTime(2_000);
      hub.sweep();
      expect(tv.last('room')!.d.players.map((p) => p.name)).toEqual(['Ann', 'Cy']);

      vi.advanceTimersByTime(60_000);
      expect(tv.last('room')!.d).toMatchObject({ phase: 'results', results: { [bobId]: 3 }, quit: [] });
      expect(ranked(tv)).toEqual([['Ann', 0], ['Cy', 0], ['Bob', 3]]);
    });

    it('name who left a game won by staying to the end', () => {
      const { hub, tv, bob, bobId } = played(2_000, 'liars-dice');
      hub.disconnected(bob.conn);
      vi.advanceTimersByTime(2_000);
      hub.sweep();
      // Nobody bids, so each turn runs out of time until one player is out of dice.
      for (let i = 0; i < 100 && tv.last('room')!.d.phase !== 'results'; i++) vi.advanceTimersByTime(60_000);
      expect(tv.last('room')!.d).toMatchObject({ phase: 'results', results: { [bobId]: 0 }, quit: [bobId] });
    });

    it('break a tie against who left only in the games won by staying to the end, not in ones won on score or as a crew', () => {
      const outlast = GAMES.filter((g) => g.outlast).map((g) => g.id);
      expect(outlast.sort()).toEqual(['go-go-freeze', 'liars-dice', 'tap-derby', 'tug-of-war']);
    });

    it('keep a player whose seat expires once the game is over', () => {
      const { hub, tv, bob } = played(2_000);
      vi.advanceTimersByTime(60_000);
      expect(tv.last('room')!.d).toMatchObject({ phase: 'results', leavers: [] });
      hub.disconnected(bob.conn);
      vi.advanceTimersByTime(2_000);
      hub.sweep();
      expect(tv.last('room')!.d.quit).toEqual([]);
      expect(ranked(tv)).toEqual([['Ann', 0], ['Cy', 0], ['Bob', 3]]);
    });

    it('forget who left once the room is back in the lobby', () => {
      const { hub, tv, ann, bob } = played(2_000);
      hub.disconnected(bob.conn);
      vi.advanceTimersByTime(2_000);
      hub.sweep();
      vi.advanceTimersByTime(60_000);
      expect(tv.last('room')!.d.leavers).toHaveLength(1);
      hub.handle(ann.conn, { t: 'menu', d: { action: 'lobby' } });
      expect(tv.last('room')!.d).toMatchObject({ phase: 'lobby', results: null, leavers: [], quit: [] });
    });
  });

  it('counts an input once when a phone sends it again after a reconnect', () => {
    vi.useFakeTimers();
    const { hub, code } = setup();
    const [ann] = ['Ann', 'Bob'].map((name) => {
      const phone = fakeConn();
      hub.handle(phone.conn, { t: 'pad.hello', d: { code, name } });
      return phone;
    });
    hub.handle(ann!.conn, { t: 'menu', d: { action: 'start', gameId: 'tap-derby' } });
    vi.advanceTimersByTime(LAUNCH_MS + 10_000);
    const taps = () => (ann!.last('view')!.d.v as { made: { gallop: number } }).made.gallop;

    hub.handle(ann!.conn, { t: 'input', d: { control: 'gallop', value: 3, at: 0 }, n: 1 });
    hub.handle(ann!.conn, { t: 'input', d: { control: 'gallop', value: 3, at: 0 }, n: 1 });
    expect(taps()).toBe(3);
    hub.handle(ann!.conn, { t: 'input', d: { control: 'gallop', value: 3, at: 0 }, n: 2 });
    expect(taps()).toBe(6);
    vi.useRealTimers();
  });

  describe('a room whose server restarted mid game (a deploy)', () => {
    afterEach(() => vi.useRealTimers());

    /** Count Up 10 s in with three taps from Bob, then a new server that has only what was stored; the old one is left to run out. */
    function restarted({ withGame = true, expired = false, reshaped = false, open = false } = {}) {
      vi.useFakeTimers();
      const before = setup();
      const tokens = ['Ann', 'Bob'].map((name) => {
        const phone = fakeConn();
        before.hub.handle(phone.conn, { t: 'pad.hello', d: { code: before.code, name } });
        return { conn: phone.conn, ...phone.last('welcome')!.d };
      });
      before.hub.handle(tokens[0]!.conn, { t: 'menu', d: { action: 'start', gameId: 'count-up' } });
      vi.advanceTimersByTime(LOAD_CAP_MS + 10_000);
      before.hub.handle(tokens[1]!.conn, { t: 'input', d: { control: 'tap', value: 3, at: Date.now() }, n: 1 });
      const view = before.tv.last('view')!.d;
      const room = structuredClone(before.store.get(before.code)!);
      const saved = withGame ? structuredClone(before.hub.gameOf(before.code)!.save()!) : undefined;

      // The deploy came with a version that keeps its state in another shape.
      if (reshaped) saved!.state = { taps: {} };

      const store = new RoomStore();
      const hub = new Hub(store);
      // Bob's seat ran out after the game was last saved.
      if (expired) room.seats = room.seats.filter((seat) => seat.id !== tokens[1]!.playerId);
      store.adopt(room);
      const kept = [fakeConn(), ...room.seats.map(() => fakeConn())];
      if (open) {
        hub.adopt(kept[0]!.conn, { role: 'tv', code: room.code });
        for (const [i, seat] of room.seats.entries()) hub.adopt(kept[i + 1]!.conn, { role: 'pad', code: room.code, seatId: seat.id });
      } else {
        store.tvLeft(room);
        for (const seat of room.seats) store.padLeft(room, seat.id);
      }
      hub.resume(room, saved);
      const tv = fakeConn();
      const hello = () =>
        tokens.map(({ token }) => {
          const phone = fakeConn();
          hub.handle(phone.conn, { t: 'pad.hello', d: { code: room.code, playerToken: token } });
          return phone;
        });
      hub.handle(tv.conn, { t: 'tv.hello', d: { tvToken: room.tvToken } });
      return { hub, tv, hello, kept, view, bobId: tokens[1]!.playerId! };
    }

    it('goes on with the game where it was, and plays it to the results', () => {
      const { hub, tv, hello, view, bobId } = restarted();
      expect(tv.last('room')!.d).toMatchObject({ phase: 'playing', gameId: 'count-up' });
      expect(tv.last('view')!.d).toEqual(view);

      const [, bob] = hello();
      expect(bob!.last('view')).toBeDefined();
      // The tap the old server had counted is not counted again when the phone sends it again.
      hub.handle(bob!.conn, { t: 'input', d: { control: 'tap', value: 3, at: Date.now() }, n: 1 });
      vi.advanceTimersByTime(1_000);
      hub.handle(bob!.conn, { t: 'input', d: { control: 'tap', value: 2, at: Date.now() }, n: 2 });

      vi.advanceTimersByTime(60_000);
      expect(tv.last('room')!.d).toMatchObject({ phase: 'results', results: { [bobId]: 5 } });
    });

    it('keeps the level a game was started on, also when it cannot go on', () => {
      vi.useFakeTimers();
      const before = setup();
      const host = fakeConn();
      const guest = fakeConn();
      before.hub.handle(host.conn, { t: 'pad.hello', d: { code: before.code, name: 'Ann' } });
      before.hub.handle(guest.conn, { t: 'pad.hello', d: { code: before.code, name: 'Bob' } });
      before.hub.handle(host.conn, { t: 'menu', d: { action: 'start', gameId: 'updraft', level: 'quake' } });
      vi.advanceTimersByTime(LOAD_CAP_MS + 5_000);
      const gates = (view: unknown) => (view as { course: Array<{ half: number }> }).course.filter((mark) => mark.half > 0).length;
      const view = before.tv.last('view')!.d.v;
      expect(gates(view)).toBe(26);
      const saved = structuredClone(before.hub.gameOf(before.code)!.save()!);

      for (const game of [saved, undefined]) {
        const room = structuredClone(before.store.get(before.code)!);
        const store = new RoomStore();
        const hub = new Hub(store);
        store.adopt(room);
        hub.resume(room, game);
        const tv = fakeConn();
        hub.handle(tv.conn, { t: 'tv.hello', d: { tvToken: room.tvToken, levels: true } });
        expect(tv.last('room')!.d).toMatchObject({ phase: game ? 'playing' : 'lobby', levels: { updraft: 'quake' } });
        if (game) expect(tv.last('view')!.d.v).toEqual(view);
      }
    });

    it('tells the game only about the phones that did not come back', () => {
      const { hub, hello } = restarted();
      const game = hub.gameOf(hello()[0]!.last('welcome')!.d.code)!;
      const connection = vi.spyOn(game, 'connection');
      vi.advanceTimersByTime(RESUME_GRACE_MS);
      expect(connection).not.toHaveBeenCalled();

      const alone = restarted();
      const lost = vi.spyOn(alone.hub.gameOf(alone.tv.last('welcome')!.d.code)!, 'connection');
      vi.advanceTimersByTime(RESUME_GRACE_MS);
      expect(lost.mock.calls.map(([, connected]) => connected)).toEqual([false, false]);
    });

    it('leaves out a player whose seat ran out after the game was last saved', () => {
      const { hub, tv, bobId } = restarted({ expired: true });
      const game = hub.gameOf(tv.last('welcome')!.d.code)!;
      expect(game.has(bobId)).toBe(false);
      expect(tv.last('room')!.d).toMatchObject({ phase: 'playing' });
    });

    it('goes to the lobby when the new version cannot show what the old one saved', () => {
      const { hub, tv, hello } = restarted({ reshaped: true });
      for (const screen of [tv, ...hello()]) expect(screen.last('room')!.d).toMatchObject({ phase: 'lobby', gameId: null });
      vi.advanceTimersByTime(RESUME_GRACE_MS + LOAD_CAP_MS + 1);
      expect(tv.last('view')).toBeUndefined();
      const [ann] = hello();
      hub.handle(ann!.conn, { t: 'menu', d: { action: 'start', gameId: 'count-up' } });
      expect(tv.last('room')!.d).toMatchObject({ phase: 'playing', gameId: 'count-up' });
    });

    it('tells the screens whose connections the deploy left open that they are in the lobby', () => {
      const { kept } = restarted({ reshaped: true, open: true });
      expect(kept.map((screen) => screen.last('room')?.d.phase)).toEqual(['lobby', 'lobby', 'lobby']);
    });

    it('goes to the lobby when the game was cut short before it was first saved', () => {
      const { hub, tv, hello } = restarted({ withGame: false });
      for (const screen of [tv, ...hello()]) expect(screen.last('room')!.d).toMatchObject({ phase: 'lobby', gameId: null });
      vi.advanceTimersByTime(RESUME_GRACE_MS + LOAD_CAP_MS + 1);
      expect(tv.last('view')).toBeUndefined();

      const [ann] = hello();
      hub.handle(ann!.conn, { t: 'menu', d: { action: 'start', gameId: 'count-up' } });
      expect(tv.last('room')!.d).toMatchObject({ phase: 'playing', gameId: 'count-up' });
    });
  });
});
