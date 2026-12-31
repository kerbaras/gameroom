import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { playGame } from '@tapup/engine/testing';
import { CardArt } from './art';
import { daydream } from './logic';
import { daydreamUi } from './ui';

/** Emoji and the plain symbols a system font may draw as one: a TV with no emoji font shows them as empty boxes. */
const SYSTEM_GLYPH = /\p{Extended_Pictographic}/u;

describe('Daydream art', () => {
  it('draws every card from the sprite kit, with no text for a system font to fill in', () => {
    for (let card = 0; card < 400; card++) {
      const html = renderToStaticMarkup(createElement(CardArt, { card }));
      expect(html).not.toMatch(SYSTEM_GLYPH);
      expect(html).not.toContain('<text');
      expect(html).toMatch(/aria-label="Dream card with an? [a-z ]+ and an? [a-z ]+"/);
      expect(html).not.toMatch(/ a [aeiou]| an [^aeiou]/);
      expect(html.match(/data-subject="hero"/g)).toHaveLength(1);
      expect(html.match(/data-subject="companion"/g)).toHaveLength(1);
    }
  });

  it('announces a spoken clue on the phone in plain words', () => {
    playGame(daydream, 3, (g) => {
      const { options, turn } = g.pad(0);
      g.input(0, { control: 'story', value: options![0]!.id, at: g.now(), turn });
      expect(g.pad(1).note).toContain('Listen to P1');
      expect(renderToStaticMarkup(createElement(daydreamUi.Option!, { id: g.pad(1).options![0]!.id }))).toContain('Dream card with');
    });
  });
});
