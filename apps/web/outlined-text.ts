import type { AtRule, Declaration, Plugin, Rule } from 'postcss';

/** On the page of an engine that paints a text stroke over the fill whatever `paint-order` says (`src/paint-order.ts` finds out). */
export const STROKE_OVER_FILL = 'stroke-over-fill';

/**
 * Where the glyph is drawn again to make the outline: 16 copies a full outline away, and 8 at half of it for
 * strokes thinner than the outline. Zero is spelled out, so no length is a negative zero.
 */
const ring = (count: number, reach: number) =>
  Array.from({ length: count }, (_, i) => {
    const angle = (2 * Math.PI * i) / count;
    return [Math.cos(angle), Math.sin(angle)].map((part) => Math.round(part * reach * 1000) / 1000 || 0) as [number, number];
  });
const RING = [...ring(16, 1), ...ring(8, 0.5)];

/** The parts of a value between the `separator`s that are outside every bracket. */
function split(value: string, separator: RegExp): string[] {
  const parts: string[] = [];
  let depth = 0;
  let part = '';
  for (const char of value.trim()) {
    if (char === '(') depth++;
    if (char === ')') depth--;
    if (depth === 0 && separator.test(char)) {
      if (part) parts.push(part);
      part = '';
    } else part += char;
  }
  return part ? [...parts, part] : parts;
}

const isNone = (width: string) => /^0[a-z%]*$/.test(width);

/** The outline as shadows, each moved by `x` and `y`: the shadow a stroked text casts is the shadow of its outline. */
function shadows(x?: string, y?: string, blur = '0', ink = 'var(--outline-ink, currentColor)'): string[] {
  const at = (from: string | undefined, by: number) => (from ? `calc(${from} + var(--outline) * ${by})` : `calc(var(--outline) * ${by})`);
  return RING.map(([dx, dy]) => `${at(x, dx)} ${at(y, dy)} ${blur} ${ink}`);
}

/** One `text-shadow` of the rule, as the shadow of the outlined text. A form other than `x y [blur] ink` is kept as written. */
function cast(shadow: string): string[] {
  // A bare zero is no length inside `calc()`.
  const [x, y, ...rest] = split(shadow, /\s/).map((part) => (part === '0' ? '0px' : part));
  const ink = rest.pop();
  return x && y && ink && rest.length <= 1 ? [shadow, ...shadows(x, y, rest[0], ink)] : [shadow];
}

/** What a rule with a text stroke declares instead on an engine that would paint that stroke over the fill. */
function fallback(rule: Rule): Rule | undefined {
  let width: string | undefined;
  let ink: string | undefined;
  let ownShadow: string | undefined;
  rule.each((node) => {
    if (node.type !== 'decl') return;
    if (node.prop === '-webkit-text-stroke') [width, ink] = split(node.value, /\s/);
    if (node.prop === '-webkit-text-stroke-width') width = node.value;
    if (node.prop === '-webkit-text-stroke-color') ink = node.value;
    if (node.prop === 'text-shadow') ownShadow = node.value;
  });
  if (width === undefined && ink === undefined) return undefined;

  // A rule that changes only the width or only the ink reads the other one from the rule that set it.
  const declarations: Pick<Declaration, 'prop' | 'value'>[] = [];
  if (ink) declarations.push({ prop: '--outline-ink', value: ink });
  if (width === undefined) {
    // The shadows already read the ink from the property.
  } else if (isNone(width)) {
    declarations.push({ prop: '-webkit-text-stroke-width', value: '0' });
    if (!ownShadow) declarations.push({ prop: 'text-shadow', value: 'none' });
  } else {
    declarations.push({ prop: '-webkit-text-stroke-width', value: '0' });
    // A stroke is centred on the edge of the glyph, so half of it shows around the fill.
    declarations.push({ prop: '--outline', value: `calc(${width} / 2)` });
    const under = ownShadow && ownShadow !== 'none' ? split(ownShadow, /,/).flatMap((shadow) => cast(shadow.trim())) : [];
    declarations.push({ prop: 'text-shadow', value: [...shadows(), ...under].join(', ') });
  }

  const copy = rule.cloneAfter({ selectors: rule.selectors.map((selector) => `.${STROKE_OVER_FILL} ${selector}`) });
  copy.removeAll();
  for (const declaration of declarations) copy.append(declaration);
  return copy;
}

const inKeyframes = (rule: Rule) => rule.parent?.type === 'atrule' && /keyframes$/.test((rule.parent as AtRule).name);

/**
 * Outlined text for engines that ignore `paint-order` on HTML text (Chromium before 123, so the TVs of 2023).
 *
 * A stylesheet outlines text with `-webkit-text-stroke` and `paint-order: stroke fill`. Where the stroke is painted
 * over the fill all the same, the text is a blob of the outline's colour. For every rule with a text stroke this adds
 * a rule for those engines that draws the outline under the text as a ring of shadows and takes the stroke away.
 */
export const outlinedText = (): Plugin => ({
  postcssPlugin: 'outlined-text',
  Once(root) {
    root.walkRules((rule) => {
      if (!inKeyframes(rule) && !rule.selector.includes(STROKE_OVER_FILL)) fallback(rule);
    });
  },
});
