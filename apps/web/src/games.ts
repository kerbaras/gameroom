import { useEffect, useState } from 'react';
import type { GameUi } from '@tapup/engine/game-sdk';
import { liveBuild } from './build';
import type { Link, Status } from './net';

/**
 * How to fetch the screens of every game, by game id. Each game is its own file, downloaded when a room first needs it.
 * A new game adds one line here and one in `packages/games/index.ts`.
 */
const LOADERS: Record<string, () => Promise<GameUi>> = {
  'reaction-duel': () => import('@tapup/games/reaction-duel/ui').then((m) => m.reactionDuelUi as GameUi),
  'sketch-and-guess': () => import('@tapup/games/sketch-and-guess/ui').then((m) => m.sketchAndGuessUi as GameUi),
  'tap-derby': () => import('@tapup/games/tap-derby/ui').then((m) => m.tapDerbyUi as GameUi),
  'butter-churn': () => import('@tapup/games/butter-churn/ui').then((m) => m.butterChurnUi as GameUi),
  'tug-of-war': () => import('@tapup/games/tug-of-war/ui').then((m) => m.tugOfWarUi as GameUi),
  'puff-pop': () => import('@tapup/games/puff-pop/ui').then((m) => m.puffPopUi as GameUi),
  'fizz-shake': () => import('@tapup/games/fizz-shake/ui').then((m) => m.fizzShakeUi as GameUi),
  'go-go-freeze': () => import('@tapup/games/go-go-freeze/ui').then((m) => m.goGoFreezeUi as GameUi),
  'memory-match': () => import('@tapup/games/memory-match/ui').then((m) => m.memoryMatchUi as GameUi),
  'bluff-it': () => import('@tapup/games/bluff-it/ui').then((m) => m.bluffItUi as GameUi),
  'word-bomb': () => import('@tapup/games/word-bomb/ui').then((m) => m.wordBombUi as GameUi),
  'pass-the-panic': () => import('@tapup/games/pass-the-panic/ui').then((m) => m.passThePanicUi as GameUi),
  daydream: () => import('@tapup/games/daydream/ui').then((m) => m.daydreamUi as GameUi),
  'burrow-blast': () => import('@tapup/games/burrow-blast/ui').then((m) => m.burrowBlastUi as GameUi),
  'peak-pals': () => import('@tapup/games/peak-pals/ui').then((m) => m.peakPalsUi as GameUi),
  'liars-dice': () => import('@tapup/games/liars-dice/ui').then((m) => m.liarsDiceUi as GameUi),
  'hot-seat-polls': () => import('@tapup/games/hot-seat-polls/ui').then((m) => m.hotSeatPollsUi as GameUi),
  'star-scoop': () => import('@tapup/games/star-scoop/ui').then((m) => m.starScoopUi as GameUi),
  'count-up': () => import('@tapup/games/count-up/ui').then((m) => m.countUpUi as GameUi),
  updraft: () => import('@tapup/games/updraft/ui').then((m) => m.updraftUi as GameUi),
  'toybox-tussle': () => import('@tapup/games/toybox-tussle/ui').then((m) => m.toyboxTussleUi as GameUi),
  'license-to-crash': () => import('@tapup/games/license-to-crash/ui').then((m) => m.licenseToCrashUi as GameUi),
  'bumper-buddies': () => import('@tapup/games/bumper-buddies/ui').then((m) => m.bumperBuddiesUi as GameUi),
  'jetski-dash': () => import('@tapup/games/jetski-dash/ui').then((m) => m.jetskiDashUi as GameUi),
  'paper-planes': () => import('@tapup/games/paper-planes/ui').then((m) => m.paperPlanesUi as GameUi),
  'boardwalk-bowl': () => import('@tapup/games/boardwalk-bowl/ui').then((m) => m.boardwalkBowlUi as GameUi),
  'thin-ice': () => import('@tapup/games/thin-ice/ui').then((m) => m.thinIceUi as GameUi),
  'star-crew': () => import('@tapup/games/star-crew/ui').then((m) => m.starCrewUi as GameUi),
  'hot-potato-quiz': () => import('@tapup/games/hot-potato-quiz/ui').then((m) => m.hotPotatoQuizUi as GameUi),
  conductor: () => import('@tapup/games/conductor/ui').then((m) => m.conductorUi as GameUi),
  'auction-house': () => import('@tapup/games/auction-house/ui').then((m) => m.auctionHouseUi as GameUi),
  'spy-among-us': () => import('@tapup/games/spy-among-us/ui').then((m) => m.spyAmongUsUi as GameUi),
  sardines: () => import('@tapup/games/sardines/ui').then((m) => m.sardinesUi as GameUi),
  heist: () => import('@tapup/games/heist/ui').then((m) => m.heistUi as GameUi),
};

const RETRY_MS = 1_000;
/** How long the site has to answer before a page counts it as out of reach. */
const ANSWER_MS = 5_000;
/** How long the cursor rests on a game before it is fetched, so swiping through the menu fetches nothing. */
const REST_MS = 300;
const RELOADED = 'gameroom.reloaded';

const loaded = new Map<string, GameUi>();
const loading = new Map<string, Promise<GameUi>>();

const pause = (ms: number) => new Promise((done) => setTimeout(done, ms));

/**
 * A deploy replaces every file, so a page from before it asks for one that is gone: only a new page finds the game.
 * Once per failing game, so a server that is really down is not hammered with page loads.
 */
function reloadOnce(id: string, reload: () => void) {
  try {
    if (sessionStorage.getItem(RELOADED) === id) return;
    sessionStorage.setItem(RELOADED, id);
  } catch {
    // Storage is blocked, so nothing would stop a second reload: keep retrying on this page instead.
    return;
  }
  reload();
}

/** The game arrived, so the next deploy that strands this page may reload it again. */
function forgetReload(id: string) {
  try {
    if (sessionStorage.getItem(RELOADED) === id) sessionStorage.removeItem(RELOADED);
  } catch {
    // Nothing was stored.
  }
}

/** Keeps asking until the game arrives: a phone on a bad connection gets it late, not never. */
export async function fetchUi(
  id: string,
  load: () => Promise<GameUi>,
  site: () => Promise<string | undefined> = liveBuild,
  reload: () => void = () => location.reload(),
): Promise<GameUi> {
  for (let failures = 1; ; failures++) {
    try {
      const ui = await load();
      forgetReload(id);
      return ui;
    } catch {
      // Only a site that answers has a page to load: without one the browser shows its own error page, and nothing brings
      // the game back. A page that was cut off still reloads once it is back: some browsers never refetch a failed import.
      if (failures >= 2 && (await Promise.race([site(), pause(ANSWER_MS)]))) reloadOnce(id, reload);
      await pause(RETRY_MS * Math.min(failures, 5));
    }
  }
}

function fetchOnce(id: string | null | undefined): Promise<GameUi> | undefined {
  const load = LOADERS[id ?? ''];
  if (!id || !load) return undefined;
  let pending = loading.get(id);
  if (!pending) {
    pending = fetchUi(id, load).then((ui) => {
      loaded.set(id, ui);
      return ui;
    });
    loading.set(id, pending);
  }
  return pending;
}

/** The screens of a game, or `undefined` while they are on their way. */
export function useGameUi(id: string | null | undefined): GameUi | undefined {
  const [, arrived] = useState<string>();
  useEffect(() => {
    let wanted = true;
    void fetchOnce(id)?.then(() => wanted && arrived(id!));
    return () => {
      wanted = false;
    };
  }, [id]);
  return loaded.get(id ?? '');
}

/** Fetches the game under the menu's cursor, the one about to be started, while the room is still choosing. */
export function usePreloadedGameUi(id: string | null | undefined): void {
  useEffect(() => {
    const resting = setTimeout(() => void fetchOnce(id), REST_MS);
    return () => clearTimeout(resting);
  }, [id]);
}

/** Tells the server this screen has the game being launched, on every connection: the game waits for the screens that have not said so. */
export function useLoadedReport(link: Link | null, status: Status, gameId: string | null | undefined, loaded: boolean): void {
  useEffect(() => {
    if (link && status === 'open' && gameId && loaded) link.send({ t: 'loaded', d: { gameId } });
  }, [link, status, gameId, loaded]);
}
