import {
  findPassage,
  keepPassage,
  type KeptPassage,
  liveMarkOf,
  PassageText,
  QUOTE_MOST,
  type TextRun,
} from './passages.js';

const NOTE = 'Họp thứ hai lúc 9 giờ. Mang hợp đồng cho khách. Họp thứ ba lúc 9 giờ. Gọi cho khách trước.';
/** The passage these words are, the `nth` of them. */
const keep = (words: string, text = NOTE, nth = 0): KeptPassage => {
  let start = text.indexOf(words);
  for (let at = 0; at < nth; at += 1) {
    start = text.indexOf(words, start + 1);
  }

  return keepPassage(text, start, start + words.length);
};
const found = (text: string, kept: KeptPassage) => {
  const range = findPassage(text, kept);

  return range && [range.start, text.slice(range.start, range.end)];
};

describe('a passage a comment belongs to', () => {
  it('is found where it is, by its words', () => {
    expect(found(NOTE, keep('hợp đồng'))).toEqual([NOTE.indexOf('hợp đồng'), 'hợp đồng']);
  });

  it('is, of the same words in several places, the one with what was around it', () => {
    const second = NOTE.lastIndexOf('lúc 9 giờ');
    const kept = keep('lúc 9 giờ', NOTE, 1);
    expect(found(NOTE, kept)?.[0]).toBe(second);

    // Another line came before both, and one of them is said once more at the end.
    const more = `Lịch lúc 9 giờ hôm nay. ${NOTE} Nhắc lại lúc 9 giờ.`;
    expect(found(more, kept)?.[0]).toBe(more.indexOf('lúc 9 giờ. Gọi'));
  });

  it('is, with nothing around to tell by, the nearest to where it was', () => {
    const text = 'a b a b a b a b a';
    const kept: KeptPassage = { anchor: JSON.stringify({ v: 1, b: '', a: '', n: 0.7, l: 1 }), quote: 'b' };

    expect(found(text, kept)?.[0]).toBe(10);
  });

  it('is what stands between the words that were around it, where its own have changed', () => {
    const kept = keep('Mang hợp đồng cho khách.');
    const changed = NOTE.replace('Mang hợp đồng cho khách.', 'Mang bản in cho chị Mai.');
    expect(found(changed, kept)?.[1]).toBe('Mang bản in cho chị Mai.');

    // Nothing stands there any more; or a page does.
    expect(found(NOTE.replace('Mang hợp đồng cho khách. ', ''), kept)).toBeNull();
    expect(found(NOTE.replace('Mang hợp đồng cho khách.', 'x '.repeat(400)), kept)).toBeNull();
  });

  it('is nowhere once neither its words nor what was around them is there', () => {
    expect(found('Một ghi chú khác hẳn.', keep('hợp đồng'))).toBeNull();
    // Too little was around it to go by.
    const short = 'Một hai ba';
    expect(found('Một bốn ba', keep('hai', short))).toBeNull();
  });

  it('is found whole though only the beginning of a long one is quoted', () => {
    const long = `Đầu. ${'chữ '.repeat(300)}Cuối đoạn này. Sau đó là hết bài.`;
    const start = long.indexOf('chữ');
    const end = long.indexOf('Cuối');
    const kept = keepPassage(long, start, end);
    expect(kept.quote.length).toBeLessThanOrEqual(QUOTE_MOST);
    expect(findPassage(long, kept)).toEqual({ start, end });

    // Its end is somewhere else by now: what is quoted, and no more.
    const cut = long.replace('Cuối đoạn này. Sau đó là hết bài.', 'Khác.');
    expect(findPassage(cut, kept)).toEqual({ start, end: start + kept.quote.length });
  });

  it('is never quoted to the middle of an emoji', () => {
    const words = `${'x'.repeat(QUOTE_MOST - 1)}🎉 và thêm nữa`;
    const note = `${words}. Hết phần này.`;
    const kept = keepPassage(note, 0, words.length);
    expect(kept.quote).toBe('x'.repeat(QUOTE_MOST - 1));
    // To its end all the same.
    expect(findPassage(`Trước ${note}`, kept)).toEqual({ start: 6, end: 6 + words.length });

    // One that ends the words themselves stays.
    expect(keepPassage('Vui 🎉', 0, 6).quote).toBe('Vui 🎉');
  });

  it('is kept as printable ASCII, as long as a server takes, with its place in a shared document', () => {
    const { anchor, quote } = keepPassage(NOTE, 23, 47, 'AbC=');
    expect(anchor).toMatch(/^[\x20-\x7e]+$/);
    expect(quote).toBe(NOTE.slice(23, 47).trim());
    expect(liveMarkOf(anchor)).toBe('AbC=');
    expect(liveMarkOf(keep('hợp đồng').anchor)).toBeNull();
    const widest = 'ế'.repeat(2000);
    expect(keepPassage(widest, 500, 1500, 'x'.repeat(400)).anchor.length).toBeLessThan(2048);
  });

  it('is found by its words alone where its mark is not one this wrote', () => {
    for (const anchor of ['', 'not JSON', '{"v":2}', '7']) {
      expect(found(NOTE, { anchor, quote: 'hợp  đồng\n' })?.[1]).toBe('hợp đồng');
      expect(liveMarkOf(anchor)).toBeNull();
    }
    expect(findPassage(NOTE, { anchor: '', quote: ' ' })).toBeNull();
  });
});

describe('the words of a document as one text', () => {
  /** Runs whose places are "run:offset". */
  const run = (name: string, text: string, whole = false): TextRun<string> => ({
    text,
    place: (offset) => `${name}:${offset}`,
    whole,
  });

  it('has a space between two lines, and one for any other run of them', () => {
    const passage = new PassageText<string>([[run('a', 'Một  hai\n'), run('b', ' ba')], [], [run('c', '\u00a0bốn')]]);

    expect(passage.text).toBe('Một hai ba bốn');
  });

  it('knows where each of its characters is, spaces between lines left out', () => {
    const passage = new PassageText<string>([[run('a', 'Một')], [run('b', 'hai ba')]]);

    expect(passage.range(0, 3)).toEqual({ from: 'a:0', to: 'a:3' });
    expect(passage.range(3, 7)).toEqual({ from: 'b:0', to: 'b:3' });
    expect(passage.range(1, 5)).toEqual({ from: 'a:1', to: 'b:1' });
    expect(passage.range(3, 4)).toBeNull();
    expect(passage.range(5, 5)).toBeNull();
  });

  it('finds the characters some places hold', () => {
    const passage = new PassageText<string>([[run('a', 'Một')], [run('b', 'hai ba')]]);

    expect(passage.within((place) => place.startsWith('b'))).toEqual({ start: 4, end: 10 });
    expect(passage.within(() => false)).toBeNull();
  });

  it('takes a chip whole or not at all', () => {
    const passage = new PassageText<string>([[run('a', 'Gọi '), run('chip', '@Mai', true), run('b', ' nhé')]]);

    // "@M" of it.
    expect(passage.range(0, 6)).toEqual({ from: 'a:0', to: 'chip:4' });
    expect(passage.range(6, 12)).toEqual({ from: 'chip:0', to: 'b:4' });
    expect(passage.within((place) => place === 'chip:0')).toEqual({ start: 4, end: 8 });
    expect(passage.within((place) => place === 'chip:2')).toBeNull();
  });
});
