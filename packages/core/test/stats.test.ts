// @vitest-environment node
import type { JSONContent } from '@tiptap/core';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { createEnvelope, docStats, docToText, getEditorSchema, textStats, toValidDoc } from '../src/index.js';

const doc = (...content: JSONContent[]): JSONContent => ({ type: 'doc', content });
const t = (text: string): JSONContent => ({ type: 'text', text });
const p = (...content: JSONContent[]): JSONContent =>
  content.length > 0 ? { type: 'paragraph', content } : { type: 'paragraph' };
const mention = (label: string): JSONContent => ({
  type: 'mention',
  attrs: { id: `u-${label}`, label, kind: 'user' },
});
const repeat = (count: number) => Array.from({ length: count }, () => 'word').join(' ');

/** Runs `read` as a runtime without Intl.Segmenter would: everything else in Intl stays. */
function withoutSegmenter<T>(read: () => T): T {
  vi.stubGlobal('Intl', Object.create(Intl, { Segmenter: { value: undefined } }));
  try {
    return read();
  } finally {
    vi.unstubAllGlobals();
  }
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('textStats', () => {
  it('counts the words Intl.Segmenter finds word-like, and the characters a reader sees', () => {
    expect(textStats('Xin chào thế giới')).toEqual({ words: 4, characters: 17, readingMinutes: 1 });
  });

  it('keeps contractions, decimals and numbers with separators whole, and skips punctuation', () => {
    expect(textStats("Don't stop: it's 3.14, not 1,000 — or 1.000.000 đồng!").words).toBe(9);
  });

  it('counts no words in punctuation, symbols or emoji', () => {
    expect(textStats('— !! 👍 ❤️ …').words).toBe(0);
  });

  it('counts a letter with its combining marks, and an emoji with its modifiers, as one character', () => {
    expect(textStats('Việt').characters).toBe(4);
    expect(textStats('Vie\u0323\u0302t').characters).toBe(4);
    expect(textStats('👍🏽').characters).toBe(1);
    expect(textStats('👨‍👩‍👧').characters).toBe(1);
    expect(textStats('🇻🇳').characters).toBe(1);
  });

  it('counts whitespace as characters, line breaks included', () => {
    expect(textStats('a b')).toEqual({ words: 2, characters: 3, readingMinutes: 1 });
    expect(textStats('a\nb').characters).toBe(3);
    expect(textStats('   ')).toEqual({ words: 0, characters: 3, readingMinutes: 0 });
  });

  it('reads 200 words a minute, rounded up, and nothing in no time', () => {
    expect(textStats('')).toEqual({ words: 0, characters: 0, readingMinutes: 0 });
    expect(textStats(repeat(1)).readingMinutes).toBe(1);
    expect(textStats(repeat(200)).readingMinutes).toBe(1);
    expect(textStats(repeat(201)).readingMinutes).toBe(2);
    expect(textStats(repeat(400)).readingMinutes).toBe(2);
    expect(textStats(repeat(401))).toEqual({ words: 401, characters: 401 * 5 - 1, readingMinutes: 3 });
  });

  it('splits words in the language it is given, and in the runtime’s for a tag it cannot read', () => {
    expect(textStats('Xin chào', 'vi').words).toBe(2);
    expect(textStats('Xin chào', 'en_US').words).toBe(2);
    expect(textStats('Xin chào', '').words).toBe(2);
  });

  describe('without Intl.Segmenter', () => {
    // Text written with spaces between words, as English and Vietnamese are.
    const SPACED = [
      'Xin chào thế giới',
      'Tiếng Việt có dấu, viết bằng dấu tổ hợp'.normalize('NFD'),
      "Don't stop: it's 3.14, not 1,000 or 3,5 triệu (1.000.000 đồng).",
      'H2O, mp3 and COVID-19 at 10:30 on 2026-12-21 or 15/12/2027',
      'e.g. example.com foo_bar end.Start',
      '#tag $5 50% 1st 2nd',
      'ping @Nguyễn Văn An',
      'Emoji 👍🏽 🇻🇳 👨‍👩‍👧 ❤️ count as no words, but a keycap 1️⃣ is a number',
      "l'homme O’Brien rock'n'roll — dash – dash",
      'end\nstart',
      '   ',
      '',
    ];

    it('counts the words the segmenter counts', () => {
      const withSegmenter = SPACED.map((text) => textStats(text).words);

      expect(withoutSegmenter(() => SPACED.map((text) => textStats(text).words))).toEqual(withSegmenter);
      expect(withSegmenter).toEqual([4, 9, 11, 16, 4, 5, 4, 12, 5, 2, 0, 0]);
    });

    it('counts code points as characters, a combining mark with the letter before it', () => {
      expect(withoutSegmenter(() => textStats('Vie\u0323\u0302t Nam'))).toEqual({
        words: 2,
        characters: 8,
        readingMinutes: 1,
      });
      expect(withoutSegmenter(() => textStats('\u0301a\u0301 b').characters)).toBe(4);
      // An emoji of several code points counts each of them.
      expect(withoutSegmenter(() => textStats('👍🏽').characters)).toBe(2);
    });

    it('works with no Intl at all', () => {
      vi.stubGlobal('Intl', undefined);
      const stats = textStats('Xin chào thế giới');
      vi.unstubAllGlobals();

      expect(stats).toEqual({ words: 4, characters: 17, readingMinutes: 1 });
    });
  });
});

describe('docStats', () => {
  it('never runs the last word of one block into the first of the next', () => {
    expect(docStats(doc(p(t('end')), p(t('start'))))).toEqual({ words: 2, characters: 9, readingMinutes: 1 });
  });

  it('reads every kind of block as a line of its own', () => {
    const blocks = doc(
      { type: 'heading', attrs: { level: 1 }, content: [t('alpha')] },
      p(t('bravo')),
      { type: 'blockquote', content: [p(t('charlie'))] },
      {
        type: 'bulletList',
        content: [
          { type: 'listItem', content: [p(t('delta'))] },
          { type: 'listItem', content: [p(t('echo'))] },
        ],
      },
      { type: 'orderedList', content: [{ type: 'listItem', content: [p(t('foxtrot'))] }] },
      { type: 'taskList', content: [{ type: 'taskItem', attrs: { checked: true }, content: [p(t('golf'))] }] },
      {
        type: 'table',
        content: [
          {
            type: 'tableRow',
            content: [
              { type: 'tableHeader', content: [p(t('hotel'))] },
              { type: 'tableCell', content: [p(t('india'))] },
            ],
          },
        ],
      },
      { type: 'callout', content: [p(t('juliet'))] },
      {
        type: 'details',
        content: [
          { type: 'detailsSummary', content: [t('kilo')] },
          { type: 'detailsContent', content: [p(t('lima'))] },
        ],
      },
      {
        type: 'tabs',
        content: [{ type: 'tab', content: [{ type: 'tabTitle', content: [t('mike')] }, p(t('november'))] }],
      },
      {
        type: 'steps',
        content: [{ type: 'step', content: [{ type: 'stepTitle', content: [t('oscar')] }, p(t('papa'))] }],
      },
      { type: 'codeBlock', content: [t('quebec')] },
    );
    const words =
      'alpha bravo charlie delta echo foxtrot golf hotel india juliet kilo lima mike november oscar papa quebec';

    // Each block as it is stored, not as a repair rebuilt it.
    expect(toValidDoc(blocks).repaired).toBe(false);
    expect(docToText(blocks)).toBe(words.replaceAll(' ', '\n'));
    expect(docStats(blocks)).toEqual({ words: 17, characters: words.length, readingMinutes: 1 });
  });

  it('reads a hard break as a line break', () => {
    expect(docStats(doc(p(t('end'), { type: 'hardBreak' }, t('start'))))).toEqual({
      words: 2,
      characters: 9,
      readingMinutes: 1,
    });
  });

  it('counts a mention as its chip reads: the label’s words, and the @ as a character', () => {
    const stats = docStats(doc(p(t('ping'), mention('Nguyễn Văn An'), t(' và '), mention('Bình'))));

    expect(stats.words).toBe(6);
    expect(stats.characters).toBe('ping@Nguyễn Văn An và @Bình'.length);
  });

  it('keeps words apart when a repair rebuilds the blocks', () => {
    expect(docStats(doc({ type: 'mystery', content: [p(t('end')), p(t('start'))] })).words).toBe(2);
    expect(docStats(doc(p(t('end'), { type: 'heading', attrs: { level: 2 }, content: [t('start')] }))).words).toBe(2);
  });

  it('counts nothing for media and empty blocks', () => {
    expect(docStats(doc(p(), { type: 'image', attrs: { src: 'https://cdn.example.com/a.png' } }, p()))).toEqual({
      words: 0,
      characters: 0,
      readingMinutes: 0,
    });
  });

  it('takes an envelope or a ProseMirror node as well as JSON', () => {
    const value = doc(p(t('Xin chào')), p(t('thế giới')));
    const expected = { words: 4, characters: 17, readingMinutes: 1 };

    expect(docStats(createEnvelope(value))).toEqual(expected);
    expect(docStats(getEditorSchema().nodeFromJSON(value))).toEqual(expected);
    expect(docStats(value, 'vi')).toEqual(expected);
  });
});
