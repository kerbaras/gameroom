import { describe, expect, it } from 'vitest';
import { codeFromLink, routeFor } from './join-link';

describe('routeFor', () => {
  it('opens the TV at the root', () => {
    expect(routeFor('/')).toEqual({ page: 'tv' });
  });

  it.each(['/j/ABCD', '/j/abcd', '/j/ABCD/', '/J/ABCD', '/join/ABCD', '/JOIN/abcd', '/ABCD', '/abcd', '/j//ABCD', '//j/ABCD'])(
    'opens the join form for %s',
    (path) => {
      expect(routeFor(path)).toEqual({ page: 'join', code: 'ABCD' });
    },
  );

  it('asks for the code when the link has none or a broken one', () => {
    expect(routeFor('/j')).toEqual({ page: 'code', invalid: false });
    expect(routeFor('/join/')).toEqual({ page: 'code', invalid: false });
    expect(routeFor('/J/12')).toEqual({ page: 'code', invalid: true });
    expect(routeFor('/j/OIOI')).toEqual({ page: 'code', invalid: true });
  });

  it('leaves other paths to the TV', () => {
    expect(routeFor('/OIOI')).toEqual({ page: 'tv' });
    expect(routeFor('/hello')).toEqual({ page: 'tv' });
  });
});

describe('codeFromLink', () => {
  it.each([
    'https://gameroom.example/j/ABCD',
    'http://localhost:3000/j/abcd?transport=sse#x',
    'gameroom.example/j/ABCD',
    'https://gameroom.example/join/ABCD',
    'https://gameroom.example/ABCD',
    'https://kerbaras.github.io/gameroom/j/ABCD',
    'kerbaras.github.io/gameroom/ABCD',
    '/j/ABCD',
    'Join us: https://gameroom.example/j/ABCD now',
    'Join us at https://gameroom.example/j/ABCD.',
    '(gameroom.example/j/abcd)!',
  ])('reads the code out of %s', (link) => {
    expect(codeFromLink(link)).toBe('ABCD');
  });

  it('finds no code in a link without one', () => {
    expect(codeFromLink('https://gameroom.example/')).toBeNull();
    expect(codeFromLink('https://gameroom.example/j')).toBeNull();
    expect(codeFromLink('https://gameroom.example/j/HTTP1')).toBeNull();
  });
});
