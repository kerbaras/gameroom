import { describe, expect, it } from 'vitest';
import { avatarColor } from '../../../packages/engine/avatar';
import { MAX_PLAYERS, RoomCode } from '../../../packages/shared/protocol';
import { EMPTY_ROOM_GONE_MS, RoomStore, SEAT_GRACE_MS, TV_GONE_MS } from './rooms';

function setup() {
  let t = 1_000;
  const store = new RoomStore({ now: () => t });
  return { store, advance: (ms: number) => (t += ms) };
}

describe('RoomStore', () => {
  it('creates a room with a readable 4-letter code', () => {
    const { store } = setup();
    expect(RoomCode.safeParse(store.openForTv()!.code).success).toBe(true);
  });

  it('gives a reloading TV its room back', () => {
    const { store } = setup();
    const room = store.openForTv()!;
    store.tvLeft(room);
    expect(store.openForTv(room.tvToken)!).toBe(room);
    expect(store.openForTv('unknown')!).not.toBe(room);
  });

  it('seats 8 players with distinct colors and refuses the 9th', () => {
    const { store } = setup();
    const { code } = store.openForTv()!;
    for (let i = 0; i < MAX_PLAYERS; i++) expect(store.join(code, { name: `P${i}` }).ok).toBe(true);
    const room = store.get(code)!;
    expect(new Set(room.seats.map((s) => s.color)).size).toBe(MAX_PLAYERS);
    expect(new Set(room.seats.map((s) => s.glyph)).size).toBe(MAX_PLAYERS);
    expect(store.join(code, { name: 'Ninth' })).toEqual({ ok: false, error: 'room_full' });
  });

  it('keeps the look a player chose, and moves a second player off a colour that is taken', () => {
    const { store } = setup();
    const { code } = store.openForTv()!;
    const look = { animal: 2, color: 5, outfit: 3, accessory: 1 };
    store.join(code, { name: 'Ann', avatar: look });
    store.join(code, { name: 'Bob', avatar: look });
    const [ann, bob] = store.get(code)!.seats;
    expect(ann!.avatar).toEqual(look);
    expect(ann!.color).toBe(avatarColor(look));
    expect(bob!.avatar).toEqual({ ...look, color: 0 });
    expect(bob!.color).toBe(avatarColor(bob!.avatar));
  });

  it('gives a seat a new look, but never a colour another player has', () => {
    const { store } = setup();
    const room = store.openForTv()!;
    store.join(room.code, { name: 'Ann', avatar: { animal: 0, color: 0, outfit: 0, accessory: 0 } });
    store.join(room.code, { name: 'Bob', avatar: { animal: 1, color: 1, outfit: 0, accessory: 0 } });
    const [ann, bob] = room.seats;
    store.restyle(room, bob!.id, { animal: 4, color: 0, outfit: 2, accessory: 3 });
    expect(bob!.avatar).toEqual({ animal: 4, color: 1, outfit: 2, accessory: 3 });
    store.restyle(room, bob!.id, { animal: 4, color: 6, outfit: 2, accessory: 3 });
    expect(bob!.avatar.color).toBe(6);
    expect(bob!.color).toBe(avatarColor(bob!.avatar));
    expect(ann!.avatar.color).toBe(0);
  });

  it('numbers a name someone in the room already has, so the TV can tell them apart', () => {
    const { store } = setup();
    const { code } = store.openForTv()!;
    for (const name of ['Ana', 'Ana', 'ana', 'ＡＮＡ', 'Ana 2', 'abcdefghijkl', 'abcdefghijkl']) store.join(code, { name });
    expect(store.get(code)!.seats.map((s) => s.name)).toEqual([
      'Ana',
      'Ana 2',
      'ana 3',
      'ＡＮＡ 4',
      'Ana 2 2',
      'abcdefghijkl',
      'abcdefghij 2',
    ]);
  });

  it('refuses a name that would show as nothing on the TV', () => {
    const { store } = setup();
    const { code } = store.openForTv()!;
    expect(store.join(code, { name: '\u200b' })).toEqual({ ok: false, error: 'bad_name' });
    expect(store.join(code, { name: '\u3164' })).toEqual({ ok: false, error: 'bad_name' });
    const reversed = store.join(code, { name: '\u202eabc' });
    expect(reversed.ok && reversed.seat.name).toBe('abc');
  });

  it('makes the first player host', () => {
    const { store } = setup();
    const { code } = store.openForTv()!;
    const first = store.join(code, { name: 'Ann' });
    store.join(code, { name: 'Bob' });
    expect(first.ok && store.get(code)!.hostId === first.seat.id).toBe(true);
  });

  it('validates the name and the room', () => {
    const { store } = setup();
    const { code } = store.openForTv()!;
    expect(store.join('ZZZZ', { name: 'Ann' })).toEqual({ ok: false, error: 'room_not_found' });
    expect(store.join(code, {})).toEqual({ ok: false, error: 'need_name' });
    expect(store.join(code, { name: '   ' })).toEqual({ ok: false, error: 'bad_name' });
    const long = store.join(code, { name: '  A very long player name ' });
    expect(long.ok && long.seat.name).toBe('A very long');
  });

  it('restores a seat by token, also when the room is full', () => {
    const { store } = setup();
    const { code } = store.openForTv()!;
    const ann = store.join(code, { name: 'Ann' });
    if (!ann.ok) throw new Error('join failed');
    for (let i = 1; i < MAX_PLAYERS; i++) store.join(code, { name: `P${i}` });
    store.padLeft(store.get(code)!, ann.seat.id);
    expect(ann.seat.connected).toBe(false);
    const back = store.join(code, { playerToken: ann.seat.token });
    expect(back.ok && back.seat.id).toBe(ann.seat.id);
    expect(ann.seat.connected).toBe(true);
  });

  it('frees a seat after the grace period and passes host on', () => {
    const { store, advance } = setup();
    const room = store.openForTv()!;
    const ann = store.join(room.code, { name: 'Ann' });
    const bob = store.join(room.code, { name: 'Bob' });
    if (!ann.ok || !bob.ok) throw new Error('join failed');
    store.padLeft(room, ann.seat.id);
    advance(SEAT_GRACE_MS - 1);
    expect(store.sweep().changed).toEqual([]);
    advance(1);
    expect(store.sweep().changed).toEqual([room]);
    expect(room.seats.map((s) => s.name)).toEqual(['Bob']);
    expect(room.hostId).toBe(bob.seat.id);
  });

  it('closes a room with players 10 minutes after its TV leaves', () => {
    const { store, advance } = setup();
    const room = store.openForTv()!;
    store.join(room.code, { name: 'Ann' });
    store.tvLeft(room);
    advance(TV_GONE_MS - 1);
    expect(store.sweep().closed).toEqual([]);
    advance(1);
    expect(store.sweep().closed).toEqual([room]);
    expect(store.size).toBe(0);
  });

  it('closes a room nobody joined soon after its TV leaves, and keeps one with players', () => {
    let now = 0;
    const store = new RoomStore({ now: () => now });
    const empty = store.openForTv()!;
    const busy = store.openForTv()!;
    store.join(busy.code, { name: 'Ann' });
    store.tvLeft(empty);
    store.tvLeft(busy);

    now = EMPTY_ROOM_GONE_MS;
    expect(store.sweep().closed).toEqual([empty]);
    expect(store.get(busy.code)).toBe(busy);
  });

  it('stops opening rooms at the limit instead of searching for a free code forever', () => {
    const store = new RoomStore({ maxRooms: 2 });
    expect(store.openForTv()).not.toBeNull();
    const second = store.openForTv()!;
    expect(store.openForTv()).toBeNull();
    expect(store.openForTv(second.tvToken)!).toBe(second);
  });

  it('keeps a room that had players for 10 minutes after its TV leaves, even once their seats expire', () => {
    let now = 0;
    const store = new RoomStore({ now: () => now });
    const room = store.openForTv()!;
    const joined = store.join(room.code, { name: 'Ann' });
    if (!joined.ok) throw new Error(joined.error);
    store.padLeft(room, joined.seat.id);
    store.tvLeft(room);

    now = SEAT_GRACE_MS + EMPTY_ROOM_GONE_MS;
    expect(store.sweep().closed).toEqual([]);
    expect(store.sweep().closed).toEqual([]);
    expect(store.openForTv(room.tvToken)).toBe(room);
  });

  it('says when it next has something to sweep, so a server that sleeps can wake for it', () => {
    const { store, advance } = setup();
    expect(store.nextSweepAt()).toBeNull();
    const room = store.openForTv()!;
    const ttl = store.nextSweepAt()!;
    const joined = store.join(room.code, { name: 'Ann' });
    if (!joined.ok) throw new Error('not seated');
    advance(5_000);
    store.padLeft(room, joined.seat.id);
    expect(store.nextSweepAt()).toBe(6_000 + SEAT_GRACE_MS);
    store.tvLeft(room);
    expect(store.nextSweepAt()).toBe(6_000 + SEAT_GRACE_MS);
    advance(SEAT_GRACE_MS);
    expect(store.sweep().left).toHaveLength(1);
    expect(store.nextSweepAt()).toBe(6_000 + TV_GONE_MS);
    expect(ttl).toBeGreaterThan(6_000 + TV_GONE_MS);
    advance(TV_GONE_MS);
    store.sweep();
    expect(store.nextSweepAt()).toBeNull();
  });

  it('takes back a room saved elsewhere, for its TV and its players', () => {
    const { store } = setup();
    const room = store.openForTv()!;
    const joined = store.join(room.code, { name: 'Ann' });
    if (!joined.ok) throw new Error('not seated');
    const { store: fresh } = setup();
    const copy = JSON.parse(JSON.stringify(room)) as typeof room;
    fresh.adopt(copy);
    expect(fresh.openForTv(room.tvToken)).toBe(copy);
    expect(fresh.join(room.code, { playerToken: joined.seat.token })).toMatchObject({ ok: true, seat: { name: 'Ann' } });
  });
});
