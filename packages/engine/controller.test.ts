// @vitest-environment happy-dom
import { act, createElement, StrictMode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { pick, tap, write, type ControlInput, type Controls, type PhoneView } from '.';
import { Controller } from './Controller';

const OPTIONS = [{ id: 'a', label: 'A' }, { id: 'b', label: 'B' }];
const VIEW: PhoneView = { startsAt: 0, finishAt: Number.MAX_SAFE_INTEGER, held: [], made: {}, more: false, turn: 1 };

let root: Root;
let sent: ControlInput[];
beforeEach(() => {
  vi.useFakeTimers();
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  root = createRoot(document.body.appendChild(document.createElement('div')));
  sent = [];
});
afterEach(() => {
  act(() => root.unmount());
  document.body.replaceChildren();
  vi.useRealTimers();
});

// In strict mode, as the app runs while it is being worked on: every effect is set up, torn down and set up again.
const show = (controls: Controls, view: Partial<PhoneView>) =>
  act(() => root.render(createElement(StrictMode, null, createElement(Controller, { controls, view: { ...VIEW, ...view }, send: (input) => sent.push(input), now: () => Date.now() }))));
const wait = (ms: number) => act(() => vi.advanceTimersByTime(ms));
const field = () => document.querySelector<HTMLInputElement>('[data-testid="controller-field"]')!;
const deck = () => document.querySelector<HTMLElement>('[data-testid="gesture"]')!;
function type(text: string) {
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(field(), text);
    field().dispatchEvent(new Event('input', { bubbles: true }));
  });
}
function swipe(key: 'ArrowUp' | 'ArrowLeft') {
  act(() => {
    deck().dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }));
    deck().dispatchEvent(new KeyboardEvent('keyup', { key, bubbles: true }));
  });
}
const values = () => sent.map(({ value }) => value);

it('shares what is typed as often while the keys keep coming as when they stop', () => {
  const word = { word: write('Type a word', { max: 30, share: true }) };
  show(word, {});
  // A key every 100 ms: no pause is ever as long as the phone waits between shares.
  for (let n = 1; n <= 9; n++) {
    type('z'.repeat(n));
    wait(100);
  }
  expect(values()).toEqual([3, 6, 9].map((n) => ({ text: 'z'.repeat(n), done: false })));
});

it('keeps what was typed while waiting for a turn, and drops what was typed for a turn that is over', () => {
  const word = { word: write('Type a word', { max: 30, share: true }) };
  show(word, { done: true });
  type('station');
  wait(1_000);
  expect(sent).toEqual([]);
  show(word, { turn: 2 });
  expect(field().value).toBe('station');
  wait(300);
  expect(sent).toMatchObject([{ value: { text: 'station', done: false }, turn: 2 }]);
  show(word, { turn: 3, done: true });
  expect(field().value).toBe('');
});

it('takes no swipe up on the deck that follows a choice until the thumb has rested', () => {
  const decks = { card: pick('Play it'), vote: pick('Vote') };
  show(decks, { use: ['card'], options: OPTIONS });
  swipe('ArrowUp');
  expect(values()).toEqual(['a']);
  show(decks, { use: ['vote'], options: OPTIONS, turn: 2 });
  expect(deck().dataset.state).toBe('off');
  // Each swipe that comes too soon starts the rest over.
  for (let n = 0; n < 5; n++) {
    wait(400);
    swipe('ArrowUp');
  }
  expect(values()).toEqual(['a']);
  // The cards can be looked through meanwhile.
  swipe('ArrowLeft');
  expect(deck().textContent).toBe('B');
  wait(700);
  expect(deck().dataset.state).toBe('open');
  swipe('ArrowUp');
  expect(sent.slice(1)).toMatchObject([{ control: 'vote', value: 'b', turn: 2 }]);
});

it('opens at once the deck of a player who chose nothing in the phase before, or whose choice was phases ago', () => {
  const decks = { card: pick('Play it'), vote: pick('Vote') };
  show(decks, { use: ['card'], options: OPTIONS });
  show(decks, { use: ['vote'], options: OPTIONS, turn: 2 });
  swipe('ArrowUp');
  show(decks, { use: ['card'], options: OPTIONS, turn: 4 });
  swipe('ArrowUp');
  expect(sent).toMatchObject([{ control: 'vote', turn: 2 }, { control: 'card', turn: 4 }]);
});

it('tells which option is on show only for a pick that shares', () => {
  show({ card: pick('Play it') }, { options: OPTIONS });
  swipe('ArrowLeft');
  expect(sent).toEqual([]);
  show({ word: pick('Draw it', { share: true }) }, { options: OPTIONS });
  swipe('ArrowLeft');
  expect(sent).toMatchObject([{ control: 'word', value: 'a', shown: true, turn: 1 }]);
});

/** When the phone ticks, in ms from now, until just before the round starts, through a count-in of four beats that the server starts `ago` ms before the phone hears of it. */
function ticksOf(beatMs: number, ago: number): number[] {
  const ticks: number[] = [];
  const from = Date.now();
  vi.stubGlobal('navigator', { vibrate: (pattern: unknown) => pattern === 12 && ticks.push(Date.now() - from) > 0 });
  show({ pull: tap('Tap on the beat') }, { beatMs, startsAt: from - ago + 4 * beatMs });
  for (let waited = 20; waited < 4 * beatMs - ago; waited += 20) wait(20);
  vi.unstubAllGlobals();
  return ticks;
}
const gaps = (ticks: number[]) => ticks.slice(1).map((at, i) => at - ticks[i]!);

it('ticks once a beat when its clock is a moment behind the server at the start of a count-in', () => {
  // By the phone's clock the round is told 1 ms before its first beat.
  const ticks = ticksOf(480, -1);
  expect(ticks.length).toBe(4);
  expect(Math.min(...gaps(ticks))).toBeGreaterThan(400);
});

it('ticks every beat that starts after a late word of the count-in, and none in the middle of one', () => {
  // Word of the round took 300 ms: the first beat is well underway, and the other three are still to come.
  const ticks = ticksOf(480, 300);
  expect(ticks.length).toBe(3);
  expect(ticks[0]).toBeGreaterThanOrEqual(180);
  expect(Math.min(...gaps(ticks))).toBeGreaterThan(400);
});
