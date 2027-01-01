import { describe, expect, it } from 'vitest';
import { isGraphicsChip, keptWhileUsed, stageRendererAsked } from './stage';

describe('the renderer the address asks a stage for', () => {
  it('is WebGL or Canvas when the address names one, and the stage\'s own choice otherwise', () => {
    expect(stageRendererAsked('?stage=webgl')).toBe('webgl');
    expect(stageRendererAsked('?fps=1&stage=canvas')).toBe('canvas');
    expect(stageRendererAsked('')).toBeUndefined();
    expect(stageRendererAsked('?stage=webgpu')).toBeUndefined();
  });
});

describe('textures kept while frames use them', () => {
  it('makes a thing once for its key and hands the same one back', () => {
    let made = 0;
    const kept = keptWhileUsed<number>(() => {}, 3);
    expect(kept.get('a', () => ++made)).toBe(1);
    expect(kept.get('a', () => ++made)).toBe(1);
    expect(kept.get('b', () => ++made)).toBe(2);
    expect(kept.size).toBe(2);
  });

  it('ends what no frame asked for in a while, and keeps what is still drawn', () => {
    const ended: string[] = [];
    const kept = keptWhileUsed<string>((value) => ended.push(value), 3);
    kept.get('score 1', () => 'score 1');
    for (let frame = 0; frame < 12; frame++) {
      kept.get('name', () => 'name');
      kept.sweep();
    }
    expect(ended).toEqual(['score 1']);
    expect(kept.size).toBe(1);
    // A key that comes back is made again.
    expect(kept.get('score 1', () => 'again')).toBe('again');
  });

  it('ends everything when cleared', () => {
    const ended: string[] = [];
    const kept = keptWhileUsed<string>((value) => ended.push(value));
    kept.get('a', () => 'a');
    kept.get('b', () => 'b');
    kept.clear();
    expect(ended).toEqual(['a', 'b']);
    expect(kept.size).toBe(0);
  });
});

describe('the graphics chip a browser names', () => {
  it('is a real one unless the name says the processor draws it', () => {
    expect(isGraphicsChip('ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero)), SwiftShader driver)')).toBe(false);
    expect(isGraphicsChip('llvmpipe (LLVM 15.0.7, 256 bits)')).toBe(false);
    expect(isGraphicsChip('Mali-G52')).toBe(true);
    expect(isGraphicsChip(undefined)).toBe(true);
  });
});
