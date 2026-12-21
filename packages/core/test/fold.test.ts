// @vitest-environment node
import { describe, expect, it } from 'vitest';

import { findAll, foldText, type FindOptions } from '../src/index.js';
import { FOLD_CORPUS } from '../src/text/fold-corpus.js';

/** The fold's steps, written out over the whole string. */
const reference = (text: string) =>
  [...text]
    .map((char) => char.toLowerCase())
    .join('')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd');

/** What findAll found, as the text it found. */
const found = (text: string, query: string, options?: FindOptions) =>
  findAll(text, query, options).map(({ from, to }) => text.slice(from, to));

describe('foldText', () => {
  it('folds every string in the corpus as its steps, written out, do', () => {
    for (const text of FOLD_CORPUS) {
      expect(foldText(text).folded, JSON.stringify(text)).toBe(reference(text));
    }
  });

  it('maps every folded unit back to the code point it came from, and nothing to a dropped mark', () => {
    for (const text of FOLD_CORPUS) {
      const { folded, map } = foldText(text);
      expect(map).toHaveLength(folded.length + 1);
      expect(map.at(-1)).toBe(text.length);

      // What each code point folds to on its own is exactly what maps back to it, in order.
      const mapped = new Map<number, string>();
      for (let unit = 0; unit < folded.length; unit++) {
        mapped.set(map[unit]!, (mapped.get(map[unit]!) ?? '') + folded[unit]);
      }
      let at = 0;
      for (const char of text) {
        expect(mapped.get(at) ?? '', JSON.stringify(text)).toBe(reference(char));
        mapped.delete(at);
        at += char.length;
      }
      // Nothing maps to the middle of a code point.
      expect(mapped.size).toBe(0);
    }
  });

  it('drops accents and case, and writes đ as d', () => {
    expect(foldText('Tiếng Việt có dấu').folded).toBe('tieng viet co dau');
    expect(foldText('ĐẶNG THỊ NGỌC HÀ đi chợ').folded).toBe('dang thi ngoc ha di cho');
    expect(foldText('Đi đâu đó? ĐÂU CŨNG ĐƯỢC').folded).toBe('di dau do? dau cung duoc');
  });

  it('folds Vietnamese typed with combining marks as it folds the composed letters', () => {
    expect(foldText('Tie\u0302\u0301ng Vie\u0323\u0302t').folded).toBe('tieng viet');
    expect(foldText('Việt và Vie\u0323\u0302t').folded).toBe('viet va viet');
  });

  it('lower-cases each code point on its own', () => {
    expect(foldText('İstanbul').folded).toBe('istanbul');
    // No final-sigma context: a word-final Σ is σ, never ς.
    expect(foldText('ΟΔΟΣ ΛΌΓΟΣ').folded).toBe('οδοσ λογοσ');
    expect(foldText('\u212a \u212b \u2126').folded).toBe('k a ω');
  });

  it('keeps marks outside U+0300–U+036F, and emoji with their selectors and joiners', () => {
    expect(foldText('a\u20dd').folded).toBe('a\u20dd');
    expect(foldText('กินข้าว').folded).toBe('กินข้าว');
    expect(foldText('ĐÀ\u20dd').folded).toBe('da\u20dd');
    expect(foldText('❤\ufe0f 👨\u200d👩\u200d👧 👍🏽').folded).toBe('❤\ufe0f 👨\u200d👩\u200d👧 👍🏽');
  });

  it('folds a string of diacritical marks, and an empty one, to nothing', () => {
    expect(foldText('\u0301\u0323\u0309')).toEqual({ folded: '', map: [3] });
    expect(foldText('')).toEqual({ folded: '', map: [0] });
  });

  it('maps across dropped marks, longer lower cases, surrogate pairs and decompositions', () => {
    expect(foldText('Việt')).toEqual({ folded: 'viet', map: [0, 1, 2, 3, 4] });
    expect(foldText('Vie\u0323\u0302t')).toEqual({ folded: 'viet', map: [0, 1, 2, 5, 6] });
    expect(foldText('İ')).toEqual({ folded: 'i', map: [0, 1] });
    expect(foldText('👍🏽a')).toEqual({ folded: '👍🏽a', map: [0, 0, 2, 2, 4, 5] });
    expect(foldText('한')).toEqual({ folded: '\u1112\u1161\u11ab', map: [0, 0, 0, 1] });
    // NFD puts the hamza below (from the second code point) before the madda (from the first).
    expect(foldText('\u0622\u0655')).toEqual({ folded: '\u0627\u0655\u0653', map: [0, 1, 0, 2] });
  });

  it('passes a lone surrogate through', () => {
    expect(foldText('a\ud800b')).toEqual({ folded: 'a\ud800b', map: [0, 1, 2, 3] });
  });
});

describe('findAll', () => {
  it('ignores accents and case by default', () => {
    expect(found('Tiếng Việt, VIỆT NAM và viet', 'viet')).toEqual(['Việt', 'VIỆT', 'viet']);
    expect(found('Đi đi, di DI', 'đi')).toEqual(['Đi', 'đi', 'di', 'DI']);
    expect(found('Đi đi, di DI', 'DI')).toEqual(['Đi', 'đi', 'di', 'DI']);
  });

  it('finds Vietnamese however it was typed, composed or with combining marks', () => {
    const decomposed = 'Ho\u0302m nay tro\u031b\u0300i đe\u0323p';

    expect(found(decomposed, 'trời đẹp')).toEqual(['tro\u031b\u0300i đe\u0323p']);
    expect(found('Hôm nay trời đẹp', 'tro\u031b\u0300i')).toEqual(['trời']);
    expect(found('Việt và Vie\u0323\u0302t', 'Việt')).toEqual(['Việt', 'Vie\u0323\u0302t']);
  });

  it('ends a match after the marks of the last letter it found', () => {
    expect(findAll('Vie\u0323\u0302t', 'vie')).toEqual([{ from: 0, to: 5 }]);
    expect(findAll('Vie\u0323\u0302t', 'e')).toEqual([{ from: 2, to: 5 }]);
    expect(findAll('Vie\u0323\u0302t', 't')).toEqual([{ from: 5, to: 6 }]);
  });

  it('finds every match in order, never overlapping', () => {
    expect(findAll('aaaa', 'aa')).toEqual([
      { from: 0, to: 2 },
      { from: 2, to: 4 },
    ]);
    expect(findAll('Hôm nay trời đẹp. Hôm qua trời mưa.', 'hom')).toEqual([
      { from: 0, to: 3 },
      { from: 18, to: 21 },
    ]);
  });

  it('slices back to text that folds to the query', () => {
    const text = 'Chúc mừng năm mới! CHÚC MỪNG NĂM MỚI, chuc mung nam moi.';
    const matches = found(text, 'mừng năm');

    expect(matches).toEqual(['mừng năm', 'MỪNG NĂM', 'mung nam']);
    for (const match of matches) {
      expect(foldText(match).folded).toBe('mung nam');
    }
  });

  it('finds emoji, and never splits a surrogate pair', () => {
    expect(findAll('a 👍🏽 b 👍', '👍')).toEqual([
      { from: 2, to: 4 },
      { from: 9, to: 11 },
    ]);
    expect(found('👨\u200d👩\u200d👧', '👩')).toEqual(['👩']);
    // Half of a pair finds the whole pair.
    expect(findAll('x👍', '\udc4d')).toEqual([{ from: 1, to: 3 }]);
  });

  it('takes the whole code point when a match ends inside what it folds to', () => {
    // NFD writes 한 as its three letters (jamo), and 하 is the first two of them.
    expect(found('한국어', '하')).toEqual(['한']);
  });

  it('leaves a mark it keeps out of a match that does not ask for it', () => {
    expect(findAll('a\u20dd', 'a')).toEqual([{ from: 0, to: 1 }]);
    expect(found('กินข้าว', 'ข้าว')).toEqual(['ข้าว']);
  });

  it('finds nothing for an empty query, or one that folds to nothing', () => {
    expect(findAll('abc', '')).toEqual([]);
    expect(findAll('a\u0301', '\u0301')).toEqual([]);
    expect(findAll('', 'a')).toEqual([]);
  });

  it('finds whitespace like any other character', () => {
    expect(findAll('a b  c', ' ')).toEqual([
      { from: 1, to: 2 },
      { from: 3, to: 4 },
      { from: 4, to: 5 },
    ]);
  });

  it('finds each corpus string in itself, from its first character that folds to something', () => {
    for (const text of FOLD_CORPUS) {
      const { folded, map } = foldText(text);
      expect(findAll(text, text), JSON.stringify(text)).toEqual(folded ? [{ from: map[0], to: text.length }] : []);
    }
  });

  describe('with matchAccents', () => {
    it('tells accented letters from plain ones, still ignoring case', () => {
      const text = 'Việt, VIỆT, Viet, đi, di';

      expect(found(text, 'việt', { matchAccents: true })).toEqual(['Việt', 'VIỆT']);
      expect(found(text, 'viet', { matchAccents: true })).toEqual(['Viet']);
      expect(found(text, 'đi', { matchAccents: true })).toEqual(['đi']);
      expect(found(text, 'di', { matchAccents: true })).toEqual(['di']);
    });

    it('finds a letter typed with combining marks by the composed letter', () => {
      expect(found('Vie\u0323\u0302t', 'Việt', { matchAccents: true })).toEqual(['Vie\u0323\u0302t']);
      expect(found('Vie\u0323\u0302t', 'Việt', { matchAccents: true, matchCase: true })).toEqual(['Vie\u0323\u0302t']);
      expect(found('Vie\u0323\u0302t', 'vie\u0323\u0302t', { matchAccents: true })).toEqual(['Vie\u0323\u0302t']);
      // The marks in another order than NFC's still make the same letter.
      expect(found('Vie\u0302\u0323t', 'việt', { matchAccents: true })).toEqual(['Vie\u0302\u0323t']);
    });

    it('finds a composed letter by the letter typed with combining marks', () => {
      expect(found('Tiếng Việt', 'vie\u0323\u0302t', { matchAccents: true })).toEqual(['Việt']);
      expect(found('Hôm nay trời đẹp', 'tro\u031b\u0300i', { matchAccents: true })).toEqual(['trời']);
    });

    it('finds no plain letter inside an accented one, composed or not', () => {
      expect(found('Việt', 'e', { matchAccents: true })).toEqual([]);
      expect(found('Vie\u0323\u0302t', 'e', { matchAccents: true })).toEqual([]);
    });

    it('never splits a letter from marks it has no composed form with', () => {
      // q with a dot below is two code points even in NFC: a match takes both or neither.
      expect(found('q\u0323', 'q', { matchAccents: true })).toEqual([]);
      expect(found('q\u0323', '\u0323', { matchAccents: true })).toEqual([]);
      expect(findAll('q\u0323 q', 'q', { matchAccents: true })).toEqual([{ from: 3, to: 4 }]);
      expect(found('Q\u0323', 'q\u0323', { matchAccents: true })).toEqual(['Q\u0323']);
    });

    it('finds each corpus string, composed or decomposed, by the other', () => {
      for (const text of FOLD_CORPUS.filter(Boolean)) {
        const composed = text.normalize('NFC');
        const decomposed = text.normalize('NFD');

        expect(findAll(decomposed, composed, { matchAccents: true }), JSON.stringify(text)).toEqual([
          { from: 0, to: decomposed.length },
        ]);
        expect(findAll(composed, decomposed, { matchAccents: true }), JSON.stringify(text)).toEqual([
          { from: 0, to: composed.length },
        ]);
      }
    });

    it('finds every character that decomposes by its decomposition, and the other way round', () => {
      const missed: string[] = [];
      for (let code = 0; code <= 0x10ffff; code++) {
        const char = String.fromCodePoint(code);
        const decomposed = char.normalize('NFD');
        if (decomposed === char) {
          continue;
        }
        const [one] = findAll(decomposed, char, { matchAccents: true });
        const [other] = findAll(char, decomposed, { matchAccents: true });
        if (one?.from !== 0 || one.to !== decomposed.length || other?.from !== 0 || other.to !== char.length) {
          missed.push(`U+${code.toString(16)}`);
        }
      }

      expect(missed).toEqual([]);
    });

    it('composes what NFC composes across letters: Hangul syllables and Kirat Rai vowel signs', () => {
      // NFD writes each syllable as its letters (jamo), as some file systems store names.
      const letters = '한국어'.normalize('NFD');

      expect(found(letters, '국', { matchAccents: true })).toEqual(['국'.normalize('NFD')]);
      expect(found('한국어', letters.slice(3, 6), { matchAccents: true })).toEqual(['국']);
      // Kirat Rai's AI is two Es, so E then AI is AI then E.
      expect(found('\u{16d67}\u{16d68}', '\u{16d68}\u{16d67}', { matchAccents: true })).toEqual(['\u{16d67}\u{16d68}']);
    });

    it('lower-cases a code point at a time', () => {
      expect(found('ΟΔΟΣ', 'οδοσ', { matchAccents: true })).toEqual(['ΟΔΟΣ']);
      // İ lower-cases to i and a combining dot above, which matchAccents keeps: "i" does not find it.
      expect(findAll('İ', 'i', { matchAccents: true })).toEqual([]);
      expect(findAll('İ', 'i\u0307', { matchAccents: true })).toEqual([{ from: 0, to: 1 }]);
    });
  });

  describe('with matchCase', () => {
    it('tells capitals from small letters, still ignoring accents', () => {
      const text = 'Việt, VIỆT, viet, Viet';

      expect(found(text, 'Viet', { matchCase: true })).toEqual(['Việt', 'Viet']);
      expect(found(text, 'VIET', { matchCase: true })).toEqual(['VIỆT']);
    });

    it('folds Đ to D, keeping its case', () => {
      const text = 'Đi, đi, Di, di';

      expect(found(text, 'Di', { matchCase: true })).toEqual(['Đi', 'Di']);
      expect(found(text, 'đi', { matchCase: true })).toEqual(['đi', 'di']);
    });
  });

  it('compares case and accents with both, however the accents were typed', () => {
    const text = 'Việt, VIỆT, Viet, Vie\u0323\u0302t';

    expect(found(text, 'Việt', { matchAccents: true, matchCase: true })).toEqual(['Việt', 'Vie\u0323\u0302t']);
    expect(found(text, 'Viet', { matchAccents: true, matchCase: true })).toEqual(['Viet']);
  });
});
