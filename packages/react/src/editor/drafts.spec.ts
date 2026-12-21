import type { JSONContent } from '@tiptap/core';

import type { EditorStorage } from '../models/editor-storage.model.js';

import {
  discardDraft,
  discardDrafts,
  draftDays,
  DRAFT_TTL_DAYS,
  MAX_DRAFT_LENGTH,
  MAX_DRAFTS,
  pruneDrafts,
  readDraft,
  removeDraft,
  writeDraft,
} from './drafts.js';

const DAY = 24 * 60 * 60 * 1000;

const doc = (text: string): JSONContent => ({
  type: 'doc',
  content: [{ type: 'paragraph', content: [{ type: 'text', text }] }],
});

/** A storage in memory, as the page's is, with or without removeItem. */
function memory(withRemove = true): { storage: EditorStorage; items: Map<string, string> } {
  const items = new Map<string, string>();
  const storage: EditorStorage = {
    getItem: (key) => items.get(key) ?? null,
    setItem: (key, value) => {
      items.set(key, String(value));
    },
    ...(withRemove
      ? {
          removeItem: (key: string) => {
            items.delete(key);
          },
        }
      : {}),
  };

  return { storage, items };
}

const indexOf = (items: Map<string, string>): Record<string, number> =>
  JSON.parse(items.get('zre.drafts') ?? '{}') as Record<string, number>;

describe('drafts', () => {
  it('keeps a draft under its key, and reads it back until it expires', () => {
    const { storage } = memory();

    expect(writeDraft(storage, 'reply-1', doc('Xin chào'), { now: 1000, ttlDays: 7 })).toBe(true);
    expect(readDraft(storage, 'reply-1', 2000)).toEqual({ at: 1000, doc: doc('Xin chào') });
    expect(readDraft(storage, 'reply-2', 2000)).toBeNull();
    expect(readDraft(storage, 'reply-1', 1000 + 7 * DAY)).toBeNull();
  });

  it('drops a draft that expired once it is read, from the index too', () => {
    const { storage, items } = memory();
    writeDraft(storage, 'a', doc('x'), { now: 0, ttlDays: 1 });

    expect(readDraft(storage, 'a', DAY)).toBeNull();
    expect(items.has('zre.draft.a')).toBe(false);
    expect(indexOf(items)).toEqual({});
  });

  it('reads no draft from what it did not write', () => {
    const { storage, items } = memory();
    const records = [
      '',
      'not json',
      '[]',
      '{"v":2,"at":0,"until":9e15,"doc":{"type":"doc"}}',
      '{"v":1,"at":0,"until":9e15,"doc":{"type":"paragraph"}}',
      '{"v":1,"at":"0","until":9e15,"doc":{"type":"doc"}}',
      '{"v":1,"at":0,"doc":{"type":"doc"}}',
    ];
    for (const record of records) {
      items.set('zre.draft.a', record);

      expect(readDraft(storage, 'a', 0)).toBeNull();
    }
  });

  it('keeps no draft too long to keep, and drops the older one it would leave behind', () => {
    const { storage, items } = memory();
    writeDraft(storage, 'a', doc('short'), { now: 0, ttlDays: 7 });

    expect(writeDraft(storage, 'a', doc('x'.repeat(MAX_DRAFT_LENGTH)), { now: 1, ttlDays: 7 })).toBe(false);
    expect(items.has('zre.draft.a')).toBe(false);
    expect(indexOf(items)).toEqual({});
  });

  it('gives up quietly when the storage refuses, keeping no older draft', () => {
    const { storage, items } = memory();
    writeDraft(storage, 'a', doc('older'), { now: 0, ttlDays: 7 });
    const full: EditorStorage = {
      ...storage,
      setItem: (key, value) => {
        if (key.startsWith('zre.draft.')) {
          throw new DOMException('The quota has been exceeded.', 'QuotaExceededError');
        }
        storage.setItem(key, value);
      },
    };

    expect(writeDraft(full, 'a', doc('newer'), { now: 1, ttlDays: 7 })).toBe(false);
    expect(items.has('zre.draft.a')).toBe(false);
    expect(readDraft(storage, 'a', 2)).toBeNull();
  });

  it('goes on without removeItem, leaving an empty entry', () => {
    const { storage, items } = memory(false);
    writeDraft(storage, 'a', doc('x'), { now: 0, ttlDays: 7 });
    removeDraft(storage, 'a');

    expect(items.get('zre.draft.a')).toBe('');
    expect(readDraft(storage, 'a', 1)).toBeNull();
    expect(indexOf(items)).toEqual({});
  });

  it('keeps MAX_DRAFTS at most: the ones closest to expiring go, never the one just written', () => {
    const { storage, items } = memory();
    for (let i = 0; i < MAX_DRAFTS; i++) {
      writeDraft(storage, `k${i}`, doc(String(i)), { now: i, ttlDays: 7 });
    }
    // The newest draft expires first of all, and stays all the same.
    writeDraft(storage, 'new', doc('new'), { now: MAX_DRAFTS, ttlDays: 1 });

    expect(items.has('zre.draft.new')).toBe(true);
    expect(items.has('zre.draft.k0')).toBe(false);
    expect(items.has('zre.draft.k1')).toBe(true);
    expect(Object.keys(indexOf(items))).toHaveLength(MAX_DRAFTS);
  });

  it('drops the drafts the index says expired', () => {
    const { storage, items } = memory();
    writeDraft(storage, 'old', doc('x'), { now: 0, ttlDays: 1 });
    writeDraft(storage, 'new', doc('y'), { now: 0, ttlDays: 3 });
    pruneDrafts(storage, 2 * DAY);

    expect(items.has('zre.draft.old')).toBe(false);
    expect(items.has('zre.draft.new')).toBe(true);
    expect(Object.keys(indexOf(items))).toEqual(['new']);
  });

  it('takes any text as a key, "__proto__" too', () => {
    const { storage } = memory();
    writeDraft(storage, '__proto__', doc('x'), { now: 0, ttlDays: 7 });
    pruneDrafts(storage, 1);

    expect(readDraft(storage, '__proto__', 1)?.doc).toEqual(doc('x'));
  });

  it('drops a draft with no editor, from the index too', () => {
    const { storage, items } = memory();
    writeDraft(storage, 'reply', doc('Đã gửi'), { now: 0, ttlDays: 7 });
    writeDraft(storage, 'other', doc('Giữ lại'), { now: 0, ttlDays: 7 });

    discardDraft(storage, 'reply');

    expect(readDraft(storage, 'reply', 1)).toBeNull();
    expect(items.has('zre.draft.reply')).toBe(false);
    expect(Object.keys(indexOf(items))).toEqual(['other']);
    expect(readDraft(storage, 'other', 1)?.doc).toEqual(doc('Giữ lại'));
  });

  it('drops the drafts whose keys start with a prefix, and only those', () => {
    const { storage, items } = memory();
    for (const key of ['user-1:reply', 'user-1:task-9', 'user-12:reply', 'user-2:reply']) {
      writeDraft(storage, key, doc(key), { now: 0, ttlDays: 7 });
    }

    discardDrafts(storage, { keyPrefix: 'user-1:' });

    expect(Object.keys(indexOf(items)).sort()).toEqual(['user-12:reply', 'user-2:reply']);
    expect(items.has('zre.draft.user-1:reply')).toBe(false);
    expect(items.has('zre.draft.user-1:task-9')).toBe(false);
    expect(readDraft(storage, 'user-12:reply', 1)).not.toBeNull();

    discardDrafts(storage, { keyPrefix: '' });

    expect(indexOf(items)).toEqual({});
    expect(readDraft(storage, 'user-2:reply', 1)).toBeNull();
  });

  it('drops drafts by prefix without removeItem, and with a storage that refuses', () => {
    const { storage, items } = memory(false);
    writeDraft(storage, 'a:1', doc('x'), { now: 0, ttlDays: 7 });

    discardDrafts(storage, { keyPrefix: 'a:' });

    expect(items.get('zre.draft.a:1')).toBe('');
    expect(indexOf(items)).toEqual({});

    const refusing: EditorStorage = {
      getItem: () => {
        throw new Error('off');
      },
      setItem: () => {
        throw new Error('off');
      },
    };
    expect(() => discardDrafts(refusing, { keyPrefix: '' })).not.toThrow();
    expect(() => discardDraft(refusing, 'a:1')).not.toThrow();
  });

  it('reads a lifetime the host gave, or the default', () => {
    expect(draftDays(undefined)).toBe(DRAFT_TTL_DAYS);
    expect(draftDays(0)).toBe(DRAFT_TTL_DAYS);
    expect(draftDays(-1)).toBe(DRAFT_TTL_DAYS);
    expect(draftDays(Number.NaN)).toBe(DRAFT_TTL_DAYS);
    expect(draftDays(2)).toBe(2);
    expect(draftDays(1000)).toBe(365);
  });
});
