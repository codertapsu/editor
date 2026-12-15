import { memoryStorage } from '@testing/memory-storage';

import { recentEmoji, rememberEmoji } from './emoji-recents.js';

const KEY = 'zre.recent-emoji';

describe('recent emoji', () => {
  it('keeps the picks most recent first, each once, at most 24', () => {
    const storage = memoryStorage();
    rememberEmoji(storage, 'fire');
    rememberEmoji(storage, 'heart');
    rememberEmoji(storage, 'fire');
    expect(recentEmoji(storage)).toEqual(['fire', 'heart']);

    for (let i = 0; i < 30; i += 1) {
      rememberEmoji(storage, `e${i}`);
    }
    expect(recentEmoji(storage)).toHaveLength(24);
    expect(recentEmoji(storage)[0]).toBe('e29');
  });

  it('reads anything else stored there as none', () => {
    expect(recentEmoji(memoryStorage({ [KEY]: '{"fire":2}' }))).toEqual([]);
    expect(recentEmoji(memoryStorage({ [KEY]: 'not json' }))).toEqual([]);
    expect(recentEmoji(memoryStorage({ [KEY]: '["fire",3,null,"heart"]' }))).toEqual(['fire', 'heart']);
  });

  it('ranks nothing up without a storage, or where it refuses, and never throws', () => {
    expect(recentEmoji(null)).toEqual([]);
    expect(() => rememberEmoji(null, 'joy')).not.toThrow();

    const refusing = memoryStorage({ [KEY]: '["fire"]' }, true);
    expect(recentEmoji(refusing)).toEqual([]);
    expect(() => rememberEmoji(refusing, 'joy')).not.toThrow();
  });

  it('touches no other storage than the one handed in', () => {
    const setItem = vi.spyOn(Storage.prototype, 'setItem');
    const getItem = vi.spyOn(Storage.prototype, 'getItem');
    try {
      const storage = memoryStorage();
      rememberEmoji(storage, 'fire');
      recentEmoji(storage);

      expect(setItem).not.toHaveBeenCalled();
      expect(getItem).not.toHaveBeenCalled();
      expect(storage.getItem(KEY)).toBe('["fire"]');
    } finally {
      setItem.mockRestore();
      getItem.mockRestore();
    }
  });
});
