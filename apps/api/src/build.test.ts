import { describe, expect, it } from 'vitest';
import { buildOf } from './build';

describe('the build of the page a server hands out', () => {
  it('is the script the page starts, whatever the order of its attributes', () => {
    expect(buildOf('<body><div id="root"></div><script type="module" crossorigin src="/assets/index-AAA.js"></script></body>')).toBe('/assets/index-AAA.js');
    expect(buildOf('<script src="/assets/index-BBB.js" type="module"></script>')).toBe('/assets/index-BBB.js');
  });

  it('is unknown for a page that starts none', () => {
    expect(buildOf('<body><script>inline()</script><script src="/old.js"></script></body>')).toBeUndefined();
    expect(buildOf('Bad gateway')).toBeUndefined();
  });
});
