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

  it('puts a name that starts with what is typed first, wherever the word stands, then those that have it inside', async () => {
    const people = [
      { id: 'tam', name: 'Trần Tâm' },
      { id: 'cam', name: 'Cẩm Ly' },
      { id: 'minh', name: 'Nguyễn Minh' },
      { id: 'mai', name: 'Mai Võ' },
      { id: 'an', name: 'An Lê' },
    ];
    const found = async (query: string) =>
      (await findMentionOptions(query, { initialData: people })).map(({ id }) => id);

    await expect(found('m')).resolves.toEqual(['minh', 'mai', 'tam', 'cam']);
    await expect(found('am')).resolves.toEqual(['tam', 'cam']);
    await expect(found('nguyen m')).resolves.toEqual(['minh']);
  });

  it('keeps a match at the start of a name in the list, however many have it inside', async () => {
    const crowd = Array.from({ length: 12 }, (_, i) => ({ id: `u${i}`, name: `Tâm ${i}` }));
    const found = await findMentionOptions('m', { initialData: [...crowd, { id: 'mai', name: 'Mai Võ' }] });

    expect(found).toHaveLength(MENTION_LIST_LIMIT);
    expect(found[0]?.id).toBe('mai');
  });

  it('finds somebody by another word for them, only once it is whole', async () => {
    const people = [{ id: 'me', name: 'Lan Vũ', aliases: ['tôi', 'me'] }];
    const found = async (query: string) => (await findMentionOptions(query, { initialData: people })).length;

    await expect(Promise.all(['toi', 'Tôi', 'me', 'm', 'to', 'toi a'].map(found))).resolves.toEqual([1, 1, 1, 0, 0, 0]);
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
