import { findMentionOptions, fold, MENTION_LIST_LIMIT } from './mention-options.js';

const members = [
  { id: 'u-an', name: 'Nguyễn Văn An' },
  { id: 'u-duc', name: 'Phạm Minh Đức' },
  { id: 'u-nhung', name: 'Võ Thị Hồng Nhung' },
];

describe('mention options', () => {
  it('folds Vietnamese for matching: tone marks off, đ → d', () => {
    expect(fold('Phạm Minh Đức')).toBe('pham minh duc');
    expect(fold('Đà Nẵng')).toBe('da nang');
  });

  it('matches names typed without diacritics, spaces included', () => {
    return Promise.all([
      expect(findMentionOptions('duc', { initialData: members })).resolves.toEqual([members[1]]),
      expect(findMentionOptions('hong nh', { initialData: members })).resolves.toEqual([members[2]]),
      expect(findMentionOptions('Nguyễn', { initialData: members })).resolves.toEqual([members[0]]),
    ]);
  });

  it('offers everyone for a bare @, up to the list limit', async () => {
    const many = Array.from({ length: 12 }, (_, i) => ({ id: `u${i}`, name: `Người ${i}` }));
    await expect(findMentionOptions('', { initialData: many })).resolves.toHaveLength(MENTION_LIST_LIMIT);
  });

  it('asks the fetcher when there is no list in memory', async () => {
    const fetcher = vi.fn().mockResolvedValue([members[0]]);
    await expect(findMentionOptions('an', { fetcher })).resolves.toEqual([members[0]]);
    expect(fetcher).toHaveBeenCalledWith('an');
  });

  it('offers nobody without a resource', async () => {
    await expect(findMentionOptions('an', undefined)).resolves.toEqual([]);
  });
});
