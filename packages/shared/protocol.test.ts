import { describe, expect, it, vi } from 'vitest';
import { ServerMsg, cleanName, clipName, nameKey, numberedName } from './protocol';

describe('cleanName', () => {
  it.each([
    ['a zero-width space', '\u200b'],
    ['a Hangul filler', '\u3164'],
    ['a braille blank', '\u2800'],
    ['a lone joiner and variation selector', '\u200d\ufe0f'],
    ['a byte order mark between spaces', ' \ufeff '],
  ])('refuses a name of only %s', (_, raw) => {
    expect(cleanName(raw)).toBe('');
  });

  it('drops direction-reversing marks, so a name cannot flip the text around it', () => {
    expect(cleanName('\u202eabc')).toBe('abc');
    expect(cleanName('\u2067a\u200fb\u2069')).toBe('ab');
  });

  it('drops invisible characters hidden inside a name', () => {
    expect(cleanName('A\u200bn\u2060a')).toBe('Ana');
  });

  it('cuts at 12 whole characters, never through an emoji', () => {
    expect(cleanName('abcdefghijk😀x')).toBe('abcdefghijk😀');
    expect(cleanName('🇦🇷🇧🇷🇨🇱🇺🇾🇵🇾🇧🇴🇵🇪')).toBe('🇦🇷🇧🇷🇨🇱🇺🇾🇵🇾🇧🇴🇵🇪');
    expect(cleanName('😀'.repeat(13))).toBe('😀'.repeat(12));
    expect(cleanName('Bartholomew the Third')).toBe('Bartholomew');
  });

  it('keeps joined emoji and letters with their marks whole', () => {
    expect(cleanName('👨‍👩‍👧‍👦 fam')).toBe('👨‍👩‍👧‍👦 fam');
    expect(cleanName('नमस्ते दुनिया')).toBe('नमस्ते दुनिया');
    expect(cleanName('e\u0301'.repeat(13))).toBe('é'.repeat(12));
  });

  it('stays within what pad.hello accepts, cutting between characters', () => {
    const family = '👨‍👩‍👧‍👦';
    expect(cleanName(family.repeat(12))).toBe(family.repeat(5));
  });

  it('trims a pile of stacked accents', () => {
    expect(cleanName(`a${'\u0301'.repeat(40)}`)).toBe('\u00e1\u0301\u0301\u0301');
  });

  it('collapses spaces and keeps other scripts', () => {
    expect(cleanName('  Ana \t María ')).toBe('Ana María');
    expect(cleanName('عمر')).toBe('عمر');
    expect(cleanName('小明')).toBe('小明');
  });
});

describe('clipName', () => {
  it('cuts what is typed at 12 whole characters and leaves the rest alone', () => {
    expect(clipName('abcdefghijk😀x')).toBe('abcdefghijk😀');
    expect(clipName('Ana ')).toBe('Ana ');
  });
});

describe('telling names apart', () => {
  it('treats case and letter styling as the same name', () => {
    expect(nameKey('ana')).toBe(nameKey('Ana'));
    expect(nameKey('ＡＮＡ')).toBe(nameKey('Ana'));
    expect(nameKey('Ann')).not.toBe(nameKey('Ana'));
  });

  it('numbers a name inside the 12-character limit', () => {
    expect(numberedName('Ana', 2)).toBe('Ana 2');
    expect(numberedName('abcdefghijk😀', 2)).toBe('abcdefghij 2');
    expect(numberedName('😀'.repeat(12), 3)).toBe(`${'😀'.repeat(10)} 3`);
  });
});

describe('invisible code points riding on a character', () => {
  it('drops a joiner or selector stuck to a letter, so the name is the one it looks like', () => {
    expect(cleanName('Ana\u200d')).toBe('Ana');
    expect(cleanName('A\u200cn\ufe0fa')).toBe('Ana');
  });

  it('keeps the joiners and selectors that draw an emoji', () => {
    expect(cleanName('👨‍👩‍👧‍👦')).toBe('👨‍👩‍👧‍👦');
    expect(cleanName('❤️')).toBe('❤️');
    expect(cleanName('🇦🇷')).toBe('🇦🇷');
  });

  it('drops a joiner an emoji does not use, so it is the same name as the emoji alone', () => {
    expect(cleanName('😀\u200d')).toBe('😀');
    expect(cleanName('😀\u200dA')).toBe('😀A');
  });

  it('keeps the non-joiner that shapes Persian letters', () => {
    expect(cleanName('علی\u200cرضا')).toBe('علی\u200cرضا');
    expect(cleanName('علی\u200c')).toBe('علی');
    expect(cleanName('می\u200cخواهم\u200cرفت')).toBe('می\u200cخواهم\u200cرفت');
  });

  it('keeps the joiner after a skin tone', () => {
    expect(cleanName('👩🏽\u200d💻')).toBe('👩🏽\u200d💻');
  });

  it('drops the emoji selector where it changes nothing, and keeps it where it does', () => {
    expect(cleanName('☕\ufe0f')).toBe('☕');
    expect(cleanName('❤\ufe0f')).toBe('❤\ufe0f');
  });

  it('tells an emoji sequence from its two halves', () => {
    expect(nameKey(cleanName('👩\u200d💻'))).not.toBe(nameKey(cleanName('👩💻')));
  });
});

describe('without Intl.Segmenter', () => {
  it('still loads and cuts names by code point', async () => {
    vi.resetModules();
    vi.stubGlobal('Intl', { ...Intl, Segmenter: undefined });
    try {
      const old = await import('./protocol');
      expect(old.cleanName('\u200b')).toBe('');
      expect(old.cleanName('abcdefghijk😀x')).toBe('abcdefghijk😀');
    } finally {
      vi.unstubAllGlobals();
      vi.resetModules();
    }
  });
});

describe('ServerMsg', () => {
  it('accepts an effect fired without a payload, as it arrives off the wire', () => {
    const wire = JSON.stringify({ t: 'fx', d: { name: 'miss', d: undefined } });
    expect(wire).toBe('{"t":"fx","d":{"name":"miss"}}');
    expect(ServerMsg.safeParse(JSON.parse(wire))).toMatchObject({ success: true, data: { t: 'fx', d: { name: 'miss' } } });
  });

  it('keeps the payload of an effect fired with one', () => {
    const parsed = ServerMsg.parse({ t: 'fx', d: { name: 'match', d: { playerId: 'p1' } } });
    expect(parsed).toEqual({ t: 'fx', d: { name: 'match', d: { playerId: 'p1' } } });
  });

  it('accepts a room from a server that does not send teams yet, so a screen on a newer build keeps hearing its room', () => {
    const room = { code: 'ABCD', phase: 'results', players: [], hostId: null, tvConnected: true, gameId: 'count-up', sittingOut: [], focus: null, levels: {}, results: {}, leavers: [], quit: [], maxPlayers: 8 };
    expect(ServerMsg.safeParse({ t: 'room', d: room })).toMatchObject({ success: true });
    expect(ServerMsg.safeParse({ t: 'room', d: { ...room, teams: { p1: 0 } } })).toMatchObject({ success: true, data: { d: { teams: { p1: 0 } } } });
  });
});
