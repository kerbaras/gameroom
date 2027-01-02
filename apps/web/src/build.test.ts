// @vitest-environment happy-dom
import { describe, expect, it, vi } from 'vitest';
import { arrived, buildOf, cameBackBehind, liveBuild, moveTo, movesAgainIn } from './build';

const page = (script: string) =>
  `<!doctype html><html><head><title>TapUp</title></head><body><div id="root"></div>${script}</body></html>`;
const parsed = (html: string) => new DOMParser().parseFromString(html, 'text/html');
const answer = (body: string, ok = true) => vi.fn(async () => ({ ok, text: async () => body }) as Response);

describe('the build of a page', () => {
  it('is the script the page starts', () => {
    expect(buildOf(parsed(page('<script type="module" crossorigin src="/assets/index-AAA.js"></script>')))).toBe('/assets/index-AAA.js');
  });

  it('is unknown for a page that starts none', () => {
    expect(buildOf(parsed(page('')))).toBeUndefined();
    expect(buildOf(parsed(page('<script>inline()</script>')))).toBeUndefined();
  });
});

describe('the build the site serves', () => {
  it('is read from the page as the site has it now, not from a cache', async () => {
    const fetch = answer(page('<script type="module" src="/assets/index-BBB.js"></script>'));
    expect(await liveBuild(fetch)).toBe('/assets/index-BBB.js');
    expect(fetch).toHaveBeenCalledWith('/', { cache: 'no-store' });
  });

  it('is a build other than the page\'s own only once that build\'s script is there', async () => {
    const html = page('<script type="module" src="/assets/index-BBB.js"></script>');
    const site = (script: boolean) =>
      vi.fn(async (url: RequestInfo | URL) => (url === '/' ? { ok: true, text: async () => html } : { ok: script }) as Response);
    // The site hands out the new page before the new script, for a moment after a deploy.
    const early = site(false);
    expect(await liveBuild(early, '/assets/index-AAA.js')).toBeUndefined();
    expect(early).toHaveBeenLastCalledWith('/assets/index-BBB.js', { method: 'HEAD', cache: 'no-store' });
    expect(await liveBuild(site(true), '/assets/index-AAA.js')).toBe('/assets/index-BBB.js');
    // A page on the build the site serves has its script already.
    const same = site(false);
    expect(await liveBuild(same, '/assets/index-BBB.js')).toBe('/assets/index-BBB.js');
    expect(same).toHaveBeenCalledTimes(1);
  });

  it('is unknown while the site cannot be reached or answers with an error', async () => {
    expect(await liveBuild(vi.fn(async () => Promise.reject(new TypeError('offline'))))).toBeUndefined();
    expect(await liveBuild(answer('Bad gateway', false))).toBeUndefined();
  });
});

describe('moving to a build', () => {
  const store = () => {
    const kept = new Map<string, string>();
    return { getItem: (key: string) => kept.get(key) ?? null, setItem: (key: string, value: string) => void kept.set(key, value) };
  };

  it('reloads at once for a build, and for the one after it', () => {
    const reload = vi.fn();
    const kept = store();
    expect(moveTo('/assets/index-BBB.js', reload, () => kept, 1_000)).toBe(true);
    expect(moveTo('/assets/index-CCC.js', reload, () => kept, 1_000)).toBe(true);
    expect(reload).toHaveBeenCalledTimes(2);
  });

  it('tries again later when the reload brought the page before back, each time after a longer wait, and not for ever', () => {
    const reload = vi.fn();
    const kept = store();
    const move = (at: number) => moveTo('/assets/index-BBB.js', reload, () => kept, at);
    expect(move(0)).toBe(true);
    // The site is still settling: asking again at once would only bring the same page.
    expect(move(900)).toBe(false);
    expect(move(1_000)).toBe(true);
    expect(move(5_900)).toBe(false);
    expect(move(6_000)).toBe(true);
    expect(move(16_000)).toBe(true);
    expect(move(31_000)).toBe(true);
    // A site that hands out the page before for good is not asked for it without end.
    expect(move(3_600_000)).toBe(false);
    expect(reload).toHaveBeenCalledTimes(5);
    expect(moveTo('/assets/index-CCC.js', reload, () => kept, 3_600_000)).toBe(true);
  });

  it('tells how long it is until a build can be tried again', () => {
    const reload = vi.fn();
    const kept = store();
    const build = '/assets/index-BBB.js';
    expect(movesAgainIn(build, () => kept, 0)).toBe(0);
    moveTo(build, reload, () => kept, 0);
    // The page before came back: a second apart, not a whole round of asking the site.
    expect(movesAgainIn(build, () => kept, 200)).toBe(800);
    expect(movesAgainIn(build, () => kept, 1_000)).toBe(0);
    expect(movesAgainIn('/assets/index-CCC.js', () => kept, 200)).toBe(0);
    for (const at of [1_000, 6_000, 16_000, 31_000]) moveTo(build, reload, () => kept, at);
    expect(movesAgainIn(build, () => kept, 3_600_000)).toBe(Infinity);
    expect(movesAgainIn(build, () => { throw new DOMException('denied', 'SecurityError'); })).toBe(Infinity);
  });

  it('knows for a while that a reload brought the page before back, whatever the site answers and on any connection', () => {
    const reload = vi.fn();
    const kept = store();
    const [own, build] = ['/assets/index-AAA.js', '/assets/index-BBB.js'];
    // A page that has not loaded itself for anything is behind nothing it knows of.
    expect(cameBackBehind(own, () => kept, 0)).toBe(false);
    moveTo(build, reload, () => kept, 0);
    expect(cameBackBehind(own, () => kept, 300)).toBe(true);
    expect(cameBackBehind(own, () => kept, 19_900)).toBe(true);
    // The load that reached the build, and a site that has long settled on the page before.
    expect(cameBackBehind(build, () => kept, 300)).toBe(false);
    expect(cameBackBehind(own, () => kept, 20_000)).toBe(false);
    // A page that has loaded as often as it will has nothing to hurry for, nor has one that cannot remember.
    for (const at of [1_000, 6_000, 16_000, 31_000]) moveTo(build, reload, () => kept, at);
    expect(cameBackBehind(own, () => kept, 31_300)).toBe(false);
    kept.setItem('gameroom.build', build);
    expect(cameBackBehind(own, () => kept, 300)).toBe(false);
    expect(cameBackBehind(own, () => { throw new DOMException('denied', 'SecurityError'); })).toBe(false);
  });

  it('reloads for a build a page before this one remembered by its name alone', () => {
    const reload = vi.fn();
    const kept = store();
    kept.setItem('gameroom.build', '/assets/index-BBB.js');
    expect(moveTo('/assets/index-BBB.js', reload, () => kept, 1_000)).toBe(true);
  });

  it('stays on the page when it cannot remember having reloaded', () => {
    const reload = vi.fn();
    const blocked = { getItem: () => null, setItem: () => { throw new DOMException('blocked'); } };
    expect(moveTo('/assets/index-BBB.js', reload, () => blocked)).toBe(false);
    // Some browsers refuse the storage itself, not the write.
    expect(moveTo('/assets/index-BBB.js', reload, () => { throw new DOMException('denied', 'SecurityError'); })).toBe(false);
    expect(reload).not.toHaveBeenCalled();
  });
});

describe('a page whose script arrived', () => {
  it('forgets the loads its HTML made while the script was missing, and does not mind blocked storage', () => {
    const removeItem = vi.fn();
    arrived(() => ({ removeItem }));
    expect(removeItem).toHaveBeenCalledWith('gameroom.blank');
    expect(() => arrived(() => { throw new DOMException('denied', 'SecurityError'); })).not.toThrow();
  });
});
