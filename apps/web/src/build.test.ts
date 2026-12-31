// @vitest-environment happy-dom
import { describe, expect, it, vi } from 'vitest';
import { buildOf, liveBuild, moveTo } from './build';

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

  it('reloads once for a build, and again for the one after it', () => {
    const reload = vi.fn();
    const kept = store();
    expect(moveTo('/assets/index-BBB.js', reload, () => kept)).toBe(true);
    // The reload brought the old page back: asking again would never end.
    expect(moveTo('/assets/index-BBB.js', reload, () => kept)).toBe(false);
    expect(moveTo('/assets/index-CCC.js', reload, () => kept)).toBe(true);
    expect(reload).toHaveBeenCalledTimes(2);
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
