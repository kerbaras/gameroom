import { describe, expect, it } from 'vitest';
import { joinPath, routeSegments } from './site';

describe('routes under a base path', () => {
  it('reads the route at the root', () => {
    expect(routeSegments('/', '/')).toEqual([]);
    expect(routeSegments('/j', '/')).toEqual(['j']);
    expect(routeSegments('/j/ABCD', '/')).toEqual(['j', 'ABCD']);
  });

  it('reads the route under a sub-path', () => {
    expect(routeSegments('/gameroom/', '/gameroom/')).toEqual([]);
    expect(routeSegments('/gameroom', '/gameroom/')).toEqual([]);
    expect(routeSegments('/gameroom/j', '/gameroom/')).toEqual(['j']);
    expect(routeSegments('/gameroom/j/ABCD', '/gameroom/')).toEqual(['j', 'ABCD']);
  });

  it('builds join paths under the base', () => {
    expect(joinPath('ABCD', '/')).toBe('/j/ABCD');
    expect(joinPath(undefined, '/')).toBe('/j');
    expect(joinPath('ABCD', '/gameroom/')).toBe('/gameroom/j/ABCD');
    expect(joinPath(undefined, '/gameroom/')).toBe('/gameroom/j');
  });
});
