import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { GAMES } from './index';

/** Every selector of a stylesheet, one per comma-separated part; at-rules and keyframe steps are left out. */
function selectorsIn(css: string): string[] {
  const plain = css
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/@keyframes[^{]*\{(?:[^{}]*\{[^{}]*\})*[^{}]*\}/g, '')
    // `@media (...) {` opens a block of ordinary rules; drop the opener and keep the rules.
    .replace(/@[^{};]*\{/g, '{');
  return [...plain.matchAll(/([^{}@;]+)\{/g)].flatMap((m) => m[1]!.split(',').map((part) => part.trim())).filter(Boolean);
}

const sheets = GAMES.map((game) => {
  const dir = join(__dirname, game.id);
  const css = readdirSync(dir)
    .filter((file) => file.endsWith('.css'))
    .map((file) => readFileSync(join(dir, file), 'utf8'))
    .join('\n');
  return { id: game.id, selectors: selectorsIn(css) };
}).filter((sheet) => sheet.selectors.length > 0);

/** The game's own prefix: what its first class starts with, up to the first `-` or `_`. */
const prefixOf = (selectors: string[]) => /^\.([a-zA-Z0-9]+)/.exec(selectors[0]!)?.[1] ?? '';

describe('game styles stay inside their game', () => {
  it.each(sheets)('$id: every rule starts at one of the game\'s own classes', ({ selectors }) => {
    const own = new RegExp(`^\\.${prefixOf(selectors)}(?![a-zA-Z0-9])`);
    expect(selectors.filter((selector) => !own.test(selector))).toEqual([]);
  });

  it('no two games share a prefix', () => {
    const prefixes = sheets.map((sheet) => prefixOf(sheet.selectors));
    expect(prefixes).not.toContain('');
    expect(new Set(prefixes).size).toBe(prefixes.length);
  });
});
