import postcss from 'postcss';
import { describe, expect, it } from 'vitest';
import { outlinedText } from './outlined-text';

const build = (css: string) => postcss([outlinedText()]).process(css, { from: undefined }).root;

/** The declarations of the rule the build adds for `selector` on an engine that paints the stroke over the fill. */
function fallback(css: string, selector: string): Record<string, string> {
  const found: Record<string, string> = {};
  build(css).walkRules(`.stroke-over-fill ${selector}`, (rule) => rule.walkDecls((decl) => void (found[decl.prop] = decl.value)));
  return found;
}

const shadowsOf = (value: string) => value.split(/,\s*(?![^(]*\))/);

describe('outlined text where the stroke is painted over the fill', () => {
  it('leaves the rule as written and adds the outline as shadows, without the stroke', () => {
    const css = '.a__title { color: gold; -webkit-text-stroke: calc(0.9 * var(--u)) var(--ink); paint-order: stroke fill; }';
    expect(build(css).first!.toString()).toBe(css.trim());

    const added = fallback(css, '.a__title');
    expect(added['-webkit-text-stroke-width']).toBe('0');
    expect(added['--outline']).toBe('calc(calc(0.9 * var(--u)) / 2)');
    expect(added['--outline-ink']).toBe('var(--ink)');
    const shadows = shadowsOf(added['text-shadow']!);
    expect(shadows).toHaveLength(24);
    expect(shadows[0]).toBe('calc(var(--outline) * 1) calc(var(--outline) * 0) 0 var(--outline-ink, currentColor)');
  });

  it('keeps the shadow the outlined text casts, as the shadow of its outline', () => {
    const added = fallback('.a { -webkit-text-stroke: 1vw #123; text-shadow: 0 0.7vh 0 navy; }', '.a');
    const shadows = shadowsOf(added['text-shadow']!);
    expect(shadows).toHaveLength(49);
    expect(shadows[24]).toBe('0 0.7vh 0 navy');
    expect(shadows[25]).toBe('calc(0px + var(--outline) * 1) calc(0.7vh + var(--outline) * 0) 0px navy');
  });

  it('follows a rule that changes only the width, with the ink of the rule around it', () => {
    const added = fallback('.a { -webkit-text-stroke: 1vw #123; } .a span { -webkit-text-stroke-width: 0.5vw; }', '.a span');
    expect(added['--outline']).toBe('calc(0.5vw / 2)');
    expect(added['--outline-ink']).toBeUndefined();
    expect(shadowsOf(added['text-shadow']!)).toHaveLength(24);
  });

  it('takes the outline off where the stroke is taken off', () => {
    expect(fallback('.a .b { -webkit-text-stroke: 0; }', '.a .b')).toEqual({ '-webkit-text-stroke-width': '0', 'text-shadow': 'none' });
  });

  it('covers every selector of a rule, inside its media query', () => {
    const root = build('@media (min-width: 1px) { .a, .b p { -webkit-text-stroke: 1px red; } }');
    const media = root.first as postcss.AtRule;
    expect(media.nodes!.map((node) => (node as postcss.Rule).selector)).toEqual(['.a, .b p', '.stroke-over-fill .a, .stroke-over-fill .b p']);
  });

  it('adds nothing for a rule without a text stroke', () => {
    const css = '.bb__hp { paint-order: stroke; stroke: var(--ink); } @keyframes pop { from { opacity: 0; } }';
    expect(build(css).toString()).toBe(css);
  });

  it('passes on a change of ink alone', () => {
    expect(fallback('.a--hot { -webkit-text-stroke-color: red; }', '.a--hot')).toEqual({ '--outline-ink': 'red' });
  });
});
