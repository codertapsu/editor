import emojiMartData, { type EmojiMartData } from '@emoji-mart/data';

import { EMOJI_LIST_LIMIT, EmojiIndex } from './emoji-index.js';

// The data the app ships, as it comes: every category, nothing dropped.
const data = emojiMartData as EmojiMartData;
const index = EmojiIndex.fromData(data);
const ids = (query: string, recents?: string[]) => index.search(query, recents).map((item) => item.id);

describe('EmojiIndex', () => {
  it('finds an emoji by its name, an alias of it, or its code', () => {
    expect(index.search('fire')[0]).toEqual({ id: 'fire', name: ':fire:', glyph: '\u{1F525}' });
    expect(ids('thumbsup')[0]).toBe('+1');
    expect(ids('+1')[0]).toBe('+1');
    expect(ids('FIRE')[0]).toBe('fire');
  });

  it('puts the exact name first, then names that begin with the query', () => {
    const found = ids('fire');
    expect(found[0]).toBe('fire');
    // fireworks, fire_engine, fire_extinguisher… before any keyword match.
    const begun = found.slice(1).filter((id) => id.startsWith('fire'));
    expect(found.slice(1, 1 + begun.length)).toEqual(begun);
  });

  it('reads the Vietnamese words with or without tone marks', () => {
    expect(ids('tim')[0]).toBe('heart');
    expect(ids('cuoi').slice(0, 2)).toEqual(['smile', 'laughing']);
    expect(ids('cười')).toEqual(ids('cuoi'));
    expect(ids('thich')[0]).toBe('+1');
    expect(ids('thích')[0]).toBe('+1');
    expect(ids('khoc')[0]).toBe('cry');
    expect(ids('buon').length).toBeGreaterThan(0);
    expect(ids('lua')[0]).toBe('fire');
    expect(ids('sao')[0]).toBe('star');
    expect(ids('tiec').slice(0, 2)).toEqual(['tada', 'partying_face']);
    expect(ids('camon')[0]).toBe('pray');
    expect(ids('ok')[0]).toBe('ok');
  });

  it('offers a Vietnamese word from its first two letters, after the names that begin so', () => {
    // No emoji is named "kho…": "khoc" alone answers.
    expect(ids('kho')[0]).toBe('cry');
    // Names that begin "ti" (tiger, ticket…) come first, then "tim" and "tiec" begun.
    const found = ids('ti');
    const heart = found.indexOf('heart');
    expect(heart).toBeGreaterThan(0);
    expect(found.slice(0, heart).every((id) => id.startsWith('ti'))).toBe(true);
    expect(found).toContain('tada');
  });

  it('ranks what the user picked before up, but never above an exact name', () => {
    const plain = ids('he');
    const favourite = plain[plain.length - 1] as string;
    expect(plain[0]).not.toBe(favourite);
    expect(ids('he', [favourite])[0]).toBe(favourite);

    expect(ids('fire', ['fireworks']).slice(0, 2)).toEqual(['fire', 'fireworks']);
    // A Vietnamese word's exact emoji too: ❤️ for "tim", then the hearts picked before.
    expect(ids('tim', ['kissing_heart', 'heart_eyes']).slice(0, 3)).toEqual(['heart', 'kissing_heart', 'heart_eyes']);
  });

  it('lists nothing under two characters, for what no name has, or for an emoticon', () => {
    expect(index.search('f')).toEqual([]);
    expect(index.search('  ')).toEqual([]);
    expect(index.search('zzqq')).toEqual([]);
    expect(index.search('))')).toEqual([]);
    expect(index.search('-)')).toEqual([]);
    expect(index.search('D:')).toEqual([]);
  });

  it('lists at most eight, to fit above the keyboard', () => {
    expect(index.search('fa')).toHaveLength(EMOJI_LIST_LIMIT);
  });

  it('leaves out what is not in a category (what init() dropped), and the frequent one', () => {
    const small = EmojiIndex.fromData({
      ...data,
      categories: [
        { id: 'frequent', emojis: ['fire'] },
        { id: 'people', emojis: ['smile', 'smile', 'no_such_emoji'] },
      ],
    });

    expect(small.search('fire')).toEqual([]);
    expect(small.search('smile').map((item) => item.id)).toEqual(['smile']);
  });
});
