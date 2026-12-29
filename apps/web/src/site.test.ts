import { describe, expect, it } from 'vitest';
import { appPath, joinPath } from './site';

describe('routes under a base path', () => {
  it('leaves paths alone at the root', () => {
    expect(appPath('/', '/')).toBe('/');
    expect(appPath('/j', '/')).toBe('/j');
    expect(appPath('/j/ABCD', '/')).toBe('/j/ABCD');
  });

  it('strips a sub-path base', () => {
    expect(appPath('/gameroom/', '/gameroom/')).toBe('/');
    expect(appPath('/gameroom', '/gameroom/')).toBe('/');
    expect(appPath('/gameroom/j', '/gameroom/')).toBe('/j');
    expect(appPath('/gameroom/j/ABCD', '/gameroom/')).toBe('/j/ABCD');
  });

  it('builds join paths under the base', () => {
    expect(joinPath('ABCD', '/')).toBe('/j/ABCD');
    expect(joinPath(undefined, '/')).toBe('/j');
    expect(joinPath('ABCD', '/gameroom/')).toBe('/gameroom/j/ABCD');
    expect(joinPath(undefined, '/gameroom/')).toBe('/gameroom/j');
  });
});
